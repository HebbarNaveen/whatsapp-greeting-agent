import { deleteMedia, putMedia, type MediaEnv } from '../media/store';
import { ensureCloneVoice } from './voice';
import { isSupportedLanguage, synthesize, type TtsEnv } from './tts';
import { renderMessageText } from '../whatsapp/variables';
import { sendPlanMessages, emptySendSummary, type SenderEnv } from '../whatsapp/sender';

export type RunnerEnv = MediaEnv & TtsEnv & SenderEnv;

const MAX_ATTEMPTS = 3;
const STALE_GENERATING_MINUTES = 10;

interface PlanRow {
  Id: string;
  OwnerUserId: string;
  ProjectId: string;
  PlanType: 'BIRTHDAY' | 'ANNIVERSARY' | 'BROADCAST';
  MessageText: string;
  SendTimeLocal: string;
  Timezone: string;
  BroadcastDate: string | null;
  StockVoice: string;
  VoiceMode?: string;
  SpeechLanguage?: string | null;
  VoiceSampleMediaId?: string | null;
  VoiceSampleLanguage?: string | null;
  SarvamVoiceId?: string | null;
  Name: string;
  TemplateName: string | null;
  TemplateLanguage: string | null;
  TemplateVariables: string | null;
}

export interface RunSummary {
  queued: number;
  generated: number;
  skipped: number;
  failed: number;
  skippedNoConsent: number;
  sent: number;
  sendFailed: number;
  /** Why nothing was sent, e.g. no WhatsApp connection. */
  sendNotice: string | null;
}

/** Local date (YYYY-MM-DD) and time (HH:MM) in an IANA timezone. */
export function localNow(timezone: string, at = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at);

  const get = (type: string) => parts.find(p => p.type === type)!.value;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  };
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Yearly dates falling on 29 Feb are celebrated on 28 Feb in non-leap years. */
function birthdayMonthDays(date: string): string[] {
  const monthDay = date.slice(5);
  if (monthDay === '02-28' && !isLeapYear(Number(date.slice(0, 4)))) {
    return ['02-28', '02-29'];
  }
  return [monthDay];
}

/** Recipient ids targeted by a plan (direct + via groups), owner-scoped. */
const TARGETED_RECIPIENTS = `
  SELECT r.Id, r.Name, r.Place, r.PreferredLanguage, r.DateOfBirth, r.AnniversaryDate,
         r.OptInConfirmedAtUtc, r.OptedOutAtUtc
  FROM Recipients r
  WHERE r.ProjectId = ?2 AND (
    r.Id IN (SELECT TargetId FROM SchedulePlanTargets
             WHERE PlanId = ?1 AND TargetType = 'RECIPIENT')
    OR r.Id IN (SELECT m.RecipientId FROM RecipientGroupMembers m
                INNER JOIN SchedulePlanTargets t
                  ON t.TargetId = m.GroupId AND t.TargetType = 'GROUP'
                WHERE t.PlanId = ?1)
  )`;

async function queueDueMessages(
  env: RunnerEnv,
  plan: PlanRow,
  ignoreSendTime: boolean,
  summary: RunSummary
): Promise<void> {
  const now = localNow(plan.Timezone);

  if (!ignoreSendTime && now.time < plan.SendTimeLocal) return;
  if (plan.PlanType === 'BROADCAST' && plan.BroadcastDate !== now.date) return;

  const db = env.whatsapp_greeting_agent_db;
  const rows = await db
    .prepare(TARGETED_RECIPIENTS)
    .bind(plan.Id, plan.ProjectId)
    .all<{
      Id: string; Name: string; Place: string | null; PreferredLanguage: string;
      DateOfBirth: string | null; AnniversaryDate: string | null;
      OptInConfirmedAtUtc: string | null;
      OptedOutAtUtc: string | null;
    }>();

  const birthdayKeys = birthdayMonthDays(now.date);
  const stamp = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];

  for (const r of rows.results) {
    if (plan.PlanType !== 'BROADCAST') {
      const yearly = plan.PlanType === 'BIRTHDAY' ? r.DateOfBirth : r.AnniversaryDate;
      if (!(yearly && birthdayKeys.includes(yearly.slice(5)))) continue;
    }

    if (!r.OptInConfirmedAtUtc || r.OptedOutAtUtc) {
      summary.skippedNoConsent++;
      continue;
    }

    // A recipient missing a value the text needs fails on its own, with a reason.
    const rendered = renderMessageText(plan.MessageText, {
      name: r.Name, place: r.Place, planName: plan.Name, forDate: now.date,
      dateOfBirth: r.DateOfBirth, anniversaryDate: r.AnniversaryDate,
    });
    const failed = 'error' in rendered;

    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO ScheduledMessages
             (Id, PlanId, OwnerUserId, RecipientId, ForDate, RenderedText,
              Status, Attempts, Error, CreatedAtUtc, UpdatedAtUtc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), plan.Id, plan.OwnerUserId, r.Id, now.date,
          failed ? plan.MessageText : rendered.text,
          failed ? 'Failed' : 'Pending', failed ? MAX_ATTEMPTS : 0,
          failed ? rendered.error : null, stamp, stamp)
    );
  }

  for (let i = 0; i < statements.length; i += 40) {
    const results = await db.batch(statements.slice(i, i + 40));
    summary.queued += results.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
  }
}

async function generatePending(
  env: RunnerEnv,
  plan: PlanRow,
  budget: { remaining: number },
  summary: RunSummary,
  onlyMessageId?: string
): Promise<void> {
  const db = env.whatsapp_greeting_agent_db;
  const staleBefore = new Date(
    Date.now() - STALE_GENERATING_MINUTES * 60_000
  ).toISOString();

  const pending = await db
    .prepare(
      `SELECT m.Id, m.RenderedText, r.PreferredLanguage
       FROM ScheduledMessages m INNER JOIN Recipients r ON r.Id = m.RecipientId
       WHERE m.PlanId = ?1 AND m.Attempts < ?2
         AND (m.Status IN ('Pending', 'Failed')
              OR (m.Status = 'Generating' AND m.UpdatedAtUtc < ?3))
         AND (?4 IS NULL OR m.Id = ?4)
       ORDER BY m.CreatedAtUtc LIMIT 100`
    )
    .bind(plan.Id, MAX_ATTEMPTS, staleBefore, onlyMessageId ?? null)
    .all<{ Id: string; RenderedText: string; PreferredLanguage: string }>();

  const cache = new Map<string, { id: string }>();
  let cloneVoiceId: string | null | undefined;

  for (const m of pending.results) {
    const now = new Date().toISOString();

    // Languages Sarvam does not cover fall back to English and the message
    // records that fact.
    const speechLanguage = plan.SpeechLanguage || m.PreferredLanguage;
    const note = plan.SpeechLanguage || isSupportedLanguage(m.PreferredLanguage)
      ? null
      : `Generated in English (voice not available for recipient language: ${m.PreferredLanguage}).`;

    if (budget.remaining <= 0) return;

    // Claim the row so concurrent runs do not generate it twice.
    const claim = await db
      .prepare(
        `UPDATE ScheduledMessages
         SET Status = 'Generating', Attempts = Attempts + 1, UpdatedAtUtc = ?
         WHERE Id = ? AND (Status IN ('Pending', 'Failed')
                           OR (Status = 'Generating' AND UpdatedAtUtc < ?))`
      )
      .bind(now, m.Id, staleBefore)
      .run();

    if (claim.meta.changes === 0) continue;

    try {
      const cacheKey = `${speechLanguage}\n${m.RenderedText}`;
      let mediaId = cache.get(cacheKey)?.id;

      if (!mediaId) {
        budget.remaining--;
        cloneVoiceId ??= plan.VoiceMode === 'custom' ? await ensureCloneVoice(env, plan) : null;
        const audio = await synthesize(
          env, m.RenderedText, plan.StockVoice, speechLanguage, cloneVoiceId
        );
        mediaId = await putMedia(
          env, plan.OwnerUserId, 'generated-audio', audio.contentType, audio.bytes
        );
        cache.set(cacheKey, { id: mediaId });
      }

      await db
        .prepare(
          `UPDATE ScheduledMessages
           SET Status = 'AudioReady', AudioMediaId = ?, Error = ?, UpdatedAtUtc = ?
           WHERE Id = ?`
        )
        .bind(mediaId, note, new Date().toISOString(), m.Id)
        .run();
      summary.generated++;
    } catch (error) {
      console.error('TTS failed', error instanceof Error ? error.message : 'unknown');
      await db
        .prepare(
          `UPDATE ScheduledMessages SET Status = 'Failed', Error = ?, UpdatedAtUtc = ?
           WHERE Id = ?`
        )
        .bind('Audio generation failed.', new Date().toISOString(), m.Id)
        .run();
      summary.failed++;
    }
  }
}

export type RerunResult =
  | { ok: true; status: string; error: string | null }
  | { ok: false; code: 404 | 409; message: string };

/**
 * Regenerates the audio for one message. The text is re-rendered from the
 * plan's current template and the recipient's current name, so edits to
 * either are picked up.
 */
export async function rerunMessage(
  env: RunnerEnv,
  plan: PlanRow,
  messageId: string
): Promise<RerunResult> {
  const db = env.whatsapp_greeting_agent_db;
  const staleBefore = new Date(Date.now() - STALE_GENERATING_MINUTES * 60_000).toISOString();

  const msg = await db
    .prepare(
      `SELECT m.Id, m.Status, m.UpdatedAtUtc, m.AudioMediaId, m.ForDate, r.Name, r.Place,
              r.DateOfBirth, r.AnniversaryDate, r.OptInConfirmedAtUtc, r.OptedOutAtUtc
       FROM ScheduledMessages m INNER JOIN Recipients r ON r.Id = m.RecipientId
       WHERE m.Id = ? AND m.PlanId = ?`
    )
    .bind(messageId, plan.Id)
    .first<{
      Id: string; Status: string; UpdatedAtUtc: string; AudioMediaId: string | null;
      ForDate: string; Place: string | null; DateOfBirth: string | null;
      AnniversaryDate: string | null;
      Name: string; OptInConfirmedAtUtc: string | null; OptedOutAtUtc: string | null;
    }>();

  if (!msg) return { ok: false, code: 404, message: 'Message not found.' };

  if (msg.Status === 'Generating' && msg.UpdatedAtUtc >= staleBefore) {
    return { ok: false, code: 409, message: 'This message is already being generated.' };
  }
  if (!msg.OptInConfirmedAtUtc || msg.OptedOutAtUtc) {
    return { ok: false, code: 409, message: 'This recipient has not opted in or has opted out.' };
  }

  const rendered = renderMessageText(plan.MessageText, {
    name: msg.Name, place: msg.Place, planName: plan.Name, forDate: msg.ForDate,
    dateOfBirth: msg.DateOfBirth, anniversaryDate: msg.AnniversaryDate,
  });
  if ('error' in rendered) {
    await db
      .prepare(
        `UPDATE ScheduledMessages SET Status = 'Failed', Attempts = ?, Error = ?, UpdatedAtUtc = ?
         WHERE Id = ?`
      )
      .bind(MAX_ATTEMPTS, rendered.error, new Date().toISOString(), msg.Id)
      .run();
    return { ok: true, status: 'Failed', error: rendered.error };
  }

  await db
    .prepare(
      `UPDATE ScheduledMessages
       SET Status = 'Pending', Attempts = 0, Error = NULL, RenderedText = ?, UpdatedAtUtc = ?
       WHERE Id = ?`
    )
    .bind(rendered.text, new Date().toISOString(), msg.Id)
    .run();

  await generatePending(env, plan, { remaining: 1 }, emptySummary(), msg.Id);

  const after = await db
    .prepare('SELECT Status, Error, AudioMediaId FROM ScheduledMessages WHERE Id = ?')
    .bind(msg.Id)
    .first<{ Status: string; Error: string | null; AudioMediaId: string | null }>();

  // Drop the superseded audio unless another message still points at it.
  if (msg.AudioMediaId && after?.AudioMediaId !== msg.AudioMediaId) {
    const shared = await db
      .prepare('SELECT COUNT(*) AS n FROM ScheduledMessages WHERE AudioMediaId = ?')
      .bind(msg.AudioMediaId)
      .first<{ n: number }>();
    if ((shared?.n ?? 0) === 0) {
      await deleteMedia(env, plan.OwnerUserId, 'generated-audio', msg.AudioMediaId);
    }
  }

  return { ok: true, status: after?.Status ?? 'Pending', error: after?.Error ?? null };
}

export function emptySummary(): RunSummary {
  return {
    queued: 0, generated: 0, skipped: 0, failed: 0, skippedNoConsent: 0,
    sent: 0, sendFailed: 0, sendNotice: null,
  };
}

/** Processes one plan: queue due messages, then generate their audio. */
export async function runPlan(
  env: RunnerEnv,
  plan: PlanRow,
  options: { ignoreSendTime?: boolean; budget?: { remaining: number } } = {}
): Promise<RunSummary> {
  const summary = emptySummary();
  await queueDueMessages(env, plan, options.ignoreSendTime ?? false, summary);
  await generatePending(env, plan, options.budget ?? { remaining: 50 }, summary);

  // Send today's messages when the plan has a WhatsApp template.
  const send = emptySendSummary();
  await sendPlanMessages(env, plan, localNow(plan.Timezone).date, send);
  summary.sent = send.sent;
  summary.sendFailed = send.sendFailed;
  summary.sendNotice = send.notice;
  return summary;
}

/** Cron entry point: all Active plans. */
export async function runDuePlans(env: RunnerEnv): Promise<void> {
  const plans = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT s.Id, s.OwnerUserId, s.ProjectId, s.PlanType, s.MessageText,
              s.SendTimeLocal, s.Timezone, s.BroadcastDate, s.StockVoice, s.VoiceMode, s.SpeechLanguage,
              s.VoiceSampleMediaId, s.VoiceSampleLanguage, s.SarvamVoiceId, s.Name, s.TemplateName, s.TemplateLanguage, s.TemplateVariables
       FROM SchedulePlans s INNER JOIN Projects p ON p.Id = s.ProjectId
       WHERE s.Status = 'Active' AND p.IsActive = 1`
    )
    .all<PlanRow>();

  const budget = { remaining: 100 };

  for (const plan of plans.results) {
    try {
      await runPlan(env, plan, { budget });
    } catch (error) {
      console.error('Plan run failed', plan.Id,
        error instanceof Error ? error.message : 'unknown');
    }
    if (budget.remaining <= 0) break;
  }
}

import { deleteMedia, putMedia, type MediaEnv } from '../media/store';
import { isEnglish, renderMessage, synthesize, type TtsEnv } from './tts';

export type RunnerEnv = MediaEnv & TtsEnv;

const MAX_ATTEMPTS = 3;
const STALE_GENERATING_MINUTES = 10;

interface PlanRow {
  Id: string;
  OwnerUserId: string;
  PlanType: 'BIRTHDAY' | 'ANNIVERSARY' | 'BROADCAST';
  MessageText: string;
  SendTimeLocal: string;
  Timezone: string;
  BroadcastDate: string | null;
  StockVoice: string;
}

export interface RunSummary {
  queued: number;
  generated: number;
  skipped: number;
  failed: number;
  skippedNoConsent: number;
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
  SELECT r.Id, r.Name, r.PreferredLanguage, r.DateOfBirth, r.AnniversaryDate,
         r.OptInConfirmedAtUtc, r.OptedOutAtUtc
  FROM Recipients r
  WHERE r.OwnerUserId = ?1 AND (
    r.Id IN (SELECT TargetId FROM SchedulePlanTargets
             WHERE PlanId = ?2 AND TargetType = 'RECIPIENT')
    OR r.Id IN (SELECT m.RecipientId FROM RecipientGroupMembers m
                INNER JOIN SchedulePlanTargets t
                  ON t.TargetId = m.GroupId AND t.TargetType = 'GROUP'
                WHERE t.PlanId = ?2)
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
    .bind(plan.OwnerUserId, plan.Id)
    .all<{
      Id: string; Name: string; PreferredLanguage: string;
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

    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO ScheduledMessages
             (Id, PlanId, OwnerUserId, RecipientId, ForDate, RenderedText,
              Status, CreatedAtUtc, UpdatedAtUtc)
           VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`
        )
        .bind(crypto.randomUUID(), plan.Id, plan.OwnerUserId, r.Id, now.date,
          renderMessage(plan.MessageText, r.Name), stamp, stamp)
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
       WHERE m.PlanId = ?1 AND m.OwnerUserId = ?2 AND m.Attempts < ?3
         AND (m.Status IN ('Pending', 'Failed')
              OR (m.Status = 'Generating' AND m.UpdatedAtUtc < ?4))
         AND (?5 IS NULL OR m.Id = ?5)
       ORDER BY m.CreatedAtUtc LIMIT 100`
    )
    .bind(plan.Id, plan.OwnerUserId, MAX_ATTEMPTS, staleBefore, onlyMessageId ?? null)
    .all<{ Id: string; RenderedText: string; PreferredLanguage: string }>();

  const cache = new Map<string, { id: string }>();

  for (const m of pending.results) {
    const now = new Date().toISOString();

    if (!isEnglish(m.PreferredLanguage)) {
      await db
        .prepare(
          `UPDATE ScheduledMessages SET Status = 'Skipped', Error = ?, UpdatedAtUtc = ?
           WHERE Id = ?`
        )
        .bind(
          `Voice generation currently supports English only (recipient language: ${m.PreferredLanguage}).`,
          now, m.Id
        )
        .run();
      summary.skipped++;
      continue;
    }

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
      let mediaId = cache.get(m.RenderedText)?.id;

      if (!mediaId) {
        budget.remaining--;
        const audio = await synthesize(env, m.RenderedText, plan.StockVoice);
        mediaId = await putMedia(
          env, plan.OwnerUserId, 'generated-audio', audio.contentType, audio.bytes
        );
        cache.set(m.RenderedText, { id: mediaId });
      }

      await db
        .prepare(
          `UPDATE ScheduledMessages
           SET Status = 'AudioReady', AudioMediaId = ?, Error = NULL, UpdatedAtUtc = ?
           WHERE Id = ?`
        )
        .bind(mediaId, new Date().toISOString(), m.Id)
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
      `SELECT m.Id, m.Status, m.UpdatedAtUtc, m.AudioMediaId, r.Name,
              r.OptInConfirmedAtUtc, r.OptedOutAtUtc
       FROM ScheduledMessages m INNER JOIN Recipients r ON r.Id = m.RecipientId
       WHERE m.Id = ? AND m.PlanId = ? AND m.OwnerUserId = ?`
    )
    .bind(messageId, plan.Id, plan.OwnerUserId)
    .first<{
      Id: string; Status: string; UpdatedAtUtc: string; AudioMediaId: string | null;
      Name: string; OptInConfirmedAtUtc: string | null; OptedOutAtUtc: string | null;
    }>();

  if (!msg) return { ok: false, code: 404, message: 'Message not found.' };

  if (msg.Status === 'Generating' && msg.UpdatedAtUtc >= staleBefore) {
    return { ok: false, code: 409, message: 'This message is already being generated.' };
  }
  if (!msg.OptInConfirmedAtUtc || msg.OptedOutAtUtc) {
    return { ok: false, code: 409, message: 'This recipient has not opted in or has opted out.' };
  }

  await db
    .prepare(
      `UPDATE ScheduledMessages
       SET Status = 'Pending', Attempts = 0, Error = NULL, RenderedText = ?, UpdatedAtUtc = ?
       WHERE Id = ?`
    )
    .bind(renderMessage(plan.MessageText, msg.Name), new Date().toISOString(), msg.Id)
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
  return { queued: 0, generated: 0, skipped: 0, failed: 0, skippedNoConsent: 0 };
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
  return summary;
}

/** Cron entry point: all Active plans. */
export async function runDuePlans(env: RunnerEnv): Promise<void> {
  const plans = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT Id, OwnerUserId, PlanType, MessageText, SendTimeLocal, Timezone,
              BroadcastDate, StockVoice
       FROM SchedulePlans WHERE Status = 'Active'`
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

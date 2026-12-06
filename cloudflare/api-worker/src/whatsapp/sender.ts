import { resolveSendingCredentials, type WhatsAppEnv } from './connections';
import { parseVariables, resolveVariables } from './variables';

const GRAPH = 'https://graph.facebook.com/v21.0';
const LINK_DAYS = 30;
const MAX_SEND_ATTEMPTS = 3;
const STALE_SENDING_MINUTES = 15;

export interface SenderEnv extends WhatsAppEnv {
  /** Public origin used in listen links, e.g. https://greetings.example.com */
  PUBLIC_BASE_URL?: string;
}

export interface SendPlan {
  Id: string;
  ProjectId: string;
  Name: string;
  TemplateName: string | null;
  TemplateLanguage: string | null;
  TemplateVariables: string | null;
}

export interface SendSummary {
  sent: number;
  sendFailed: number;
  /** Set when nothing could be sent because no WhatsApp connection is usable. */
  notice: string | null;
}

export const emptySendSummary = (): SendSummary => ({ sent: 0, sendFailed: 0, notice: null });

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const newListenToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] || name.trim();

/** WhatsApp wants digits only, with country code and no "+". */
export const toWhatsAppNumber = (mobile: string) => mobile.replace(/\D/g, '');

export function buildTemplatePayload(
  to: string, templateName: string, language: string, values: string[]
) {
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: templateName,
      language: { code: language },
      // A template without variables must not carry a body component.
      components: values.length === 0 ? [] : [{
        type: 'body',
        parameters: values.map(text => ({ type: 'text', text })),
      }],
    },
  };
}

type MetaResult =
  | { ok: true; messageId: string }
  | { ok: false; error: string; retryable: boolean };

async function postTemplate(
  phoneNumberId: string, accessToken: string, payload: unknown
): Promise<MetaResult> {
  try {
    const res = await fetch(`${GRAPH}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => null) as
      | { messages?: { id?: string }[]; error?: { message?: string; code?: number } }
      | null;

    const id = body?.messages?.[0]?.id;
    if (res.ok && id) return { ok: true, messageId: id };

    const code = body?.error?.code;
    const text = body?.error?.message ?? `HTTP ${res.status}`;
    return {
      ok: false,
      error: `WhatsApp: ${code ? `(#${code}) ` : ''}${text}`.slice(0, 300),
      // Server-side trouble and throttling may succeed later; rejections will not.
      retryable: res.status >= 500 || res.status === 429,
    };
  } catch {
    // The request may or may not have been accepted: never retry blindly.
    return { ok: false, error: 'Could not reach WhatsApp (timeout). Check before resending.', retryable: false };
  }
}

interface DueRow {
  Id: string; ForDate: string; Name: string; Mobile: string; ListenToken: string | null;
  Place: string | null; DateOfBirth: string | null; AnniversaryDate: string | null;
  OptInConfirmedAtUtc: string | null; OptedOutAtUtc: string | null;
}

export type SendOneResult =
  | { ok: true }
  | { ok: false; error: string };

/** Sends one message that is AudioReady. Claims it first so it is never sent twice. */
async function sendOne(
  env: SenderEnv,
  plan: SendPlan,
  creds: { phoneNumberId: string; accessToken: string },
  row: DueRow,
  baseUrl: string,
  force: boolean
): Promise<SendOneResult> {
  const db = env.whatsapp_greeting_agent_db;
  const now = new Date().toISOString();

  if (!row.OptInConfirmedAtUtc || row.OptedOutAtUtc) {
    return { ok: false, error: 'This recipient has not opted in or has opted out.' };
  }

  const token = row.ListenToken ?? newListenToken();

  // Work out every variable first; a missing value fails this message only.
  const link = `${baseUrl}/api/listen/${token}`;
  const resolved = resolveVariables(parseVariables(plan.TemplateVariables), {
    firstName: firstNameOf(row.Name), fullName: row.Name.trim(), link,
    place: row.Place, planName: plan.Name, forDate: row.ForDate,
    dateOfBirth: row.DateOfBirth, anniversaryDate: row.AnniversaryDate,
  });
  if ('error' in resolved) {
    await db
      .prepare(
        `UPDATE ScheduledMessages SET SendStatus = 'Failed', SendError = ?1,
           SendAttempts = ?2, UpdatedAtUtc = ?3 WHERE Id = ?4 AND Status = 'AudioReady'
           AND (SendStatus IS NULL OR SendStatus = 'Failed')`
      )
      .bind(resolved.error, MAX_SEND_ATTEMPTS, now, row.Id)
      .run();
    return { ok: false, error: resolved.error };
  }
  const expires = new Date(Date.now() + LINK_DAYS * 86_400_000).toISOString();
  const staleBefore = new Date(Date.now() - STALE_SENDING_MINUTES * 60_000).toISOString();

  const claim = await db
    .prepare(
      `UPDATE ScheduledMessages
       SET SendStatus = 'Sending', SendAttempts = SendAttempts + 1, SendError = NULL,
           ListenToken = ?1, ListenExpiresAtUtc = ?2, UpdatedAtUtc = ?3
       WHERE Id = ?4 AND Status = 'AudioReady'
         AND (SendStatus IS NULL OR SendStatus = 'Failed'
              OR (?5 = 1 AND SendStatus = 'Sending' AND UpdatedAtUtc < ?6))`
    )
    .bind(token, expires, now, row.Id, force ? 1 : 0, staleBefore)
    .run();
  if (claim.meta.changes === 0) return { ok: false, error: 'Already sent or being sent.' };

  const result = await postTemplate(
    creds.phoneNumberId, creds.accessToken,
    buildTemplatePayload(
      toWhatsAppNumber(row.Mobile), plan.TemplateName!, plan.TemplateLanguage || 'en',
      resolved.values)
  );

  if (result.ok) {
    await db
      .prepare(
        `UPDATE ScheduledMessages
         SET SendStatus = 'Sent', SentAtUtc = ?, WhatsAppMessageId = ?, SendError = NULL, UpdatedAtUtc = ?
         WHERE Id = ?`
      )
      .bind(now, result.messageId, now, row.Id)
      .run();
    return { ok: true };
  }

  await db
    .prepare(
      `UPDATE ScheduledMessages
       SET SendStatus = 'Failed', SendError = ?1, UpdatedAtUtc = ?2,
           SendAttempts = CASE WHEN ?3 = 1 THEN SendAttempts ELSE ?4 END
       WHERE Id = ?5`
    )
    .bind(result.error, now, result.retryable ? 1 : 0, MAX_SEND_ATTEMPTS, row.Id)
    .run();
  return { ok: false, error: result.error };
}

const baseUrlFor = (env: SenderEnv, fallbackOrigin?: string) =>
  (env.PUBLIC_BASE_URL ?? fallbackOrigin ?? '').replace(/\/+$/, '');

/** Sends today's generated messages for a plan that has a template configured. */
export async function sendPlanMessages(
  env: SenderEnv,
  plan: SendPlan,
  todayLocal: string,
  summary: SendSummary
): Promise<void> {
  if (!plan.TemplateName) return;

  const baseUrl = baseUrlFor(env);
  if (!baseUrl) {
    summary.notice = 'PUBLIC_BASE_URL is not configured, so messages were not sent.';
    return;
  }
  const creds = await resolveSendingCredentials(env, plan.ProjectId);
  if (!creds) {
    summary.notice = 'No WhatsApp connection is available for this project, so messages were not sent.';
    return;
  }

  const db = env.whatsapp_greeting_agent_db;
  const due = await db
    .prepare(
      `SELECT m.Id, m.ForDate, m.ListenToken, r.Name, r.MobileE164 AS Mobile,
              r.Place, r.DateOfBirth, r.AnniversaryDate,
              r.OptInConfirmedAtUtc, r.OptedOutAtUtc
       FROM ScheduledMessages m INNER JOIN Recipients r ON r.Id = m.RecipientId
       WHERE m.PlanId = ? AND m.Status = 'AudioReady' AND m.ForDate = ?
         AND (m.SendStatus IS NULL OR (m.SendStatus = 'Failed' AND m.SendAttempts < ?))
       ORDER BY m.CreatedAtUtc LIMIT 100`
    )
    .bind(plan.Id, todayLocal, MAX_SEND_ATTEMPTS)
    .all<DueRow>();

  for (const row of due.results) {
    const r = await sendOne(env, plan, creds, row, baseUrl, false);
    if (r.ok) summary.sent++; else summary.sendFailed++;
  }
}

/** Manual send or retry of one message (any day). */
export async function sendOneMessage(
  env: SenderEnv,
  plan: SendPlan,
  messageId: string,
  fallbackOrigin: string
): Promise<{ ok: true } | { ok: false; code: 404 | 409; message: string }> {
  if (!plan.TemplateName) {
    return { ok: false, code: 409, message: 'Set a WhatsApp template name on this plan first.' };
  }
  const baseUrl = baseUrlFor(env, fallbackOrigin);
  const creds = await resolveSendingCredentials(env, plan.ProjectId);
  if (!creds) {
    return { ok: false, code: 409, message: 'No WhatsApp connection is available for this project.' };
  }

  const row = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT m.Id, m.ForDate, m.ListenToken, m.Status, m.SendStatus, r.Name,
              r.MobileE164 AS Mobile, r.Place, r.DateOfBirth, r.AnniversaryDate,
              r.OptInConfirmedAtUtc, r.OptedOutAtUtc
       FROM ScheduledMessages m INNER JOIN Recipients r ON r.Id = m.RecipientId
       WHERE m.Id = ? AND m.PlanId = ?`
    )
    .bind(messageId, plan.Id)
    .first<DueRow & { Status: string; SendStatus: string | null }>();
  if (!row) return { ok: false, code: 404, message: 'Message not found.' };
  if (row.Status !== 'AudioReady') {
    return { ok: false, code: 409, message: 'The audio is not ready yet.' };
  }
  if (row.SendStatus === 'Sent') {
    return { ok: false, code: 409, message: 'This message was already sent.' };
  }

  const r = await sendOne(env, plan, creds, row, baseUrl, true);
  return r.ok ? { ok: true } : { ok: false, code: 409, message: r.error };
}

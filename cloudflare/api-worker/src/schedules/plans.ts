import type { ProjectUser } from '../projects/access';
import { audit, json, noContent, readJson } from '../lib/http';
import { deleteMedia, getMedia, putMedia } from '../media/store';
import { rerunMessage, runPlan, type RunnerEnv } from './runner';
import { sendOneMessage } from '../whatsapp/sender';
import {
  parseVariables, renderMessageText, unknownPlaceholders, validateVariables,
} from '../whatsapp/variables';
import { deleteCloneVoice, ensureCloneVoice } from './voice';
import { checkSample } from './sampleCheck';
import { sarvamLanguage, synthesize } from './tts';
import {
  DEFAULT_VOICE, findSpeechLanguage, isStockVoice, SPEECH_LANGUAGES, STOCK_VOICES,
} from './voices';

type Env = RunnerEnv;

const MAX_SAMPLE_BYTES = 1_000_000; // D1 row limit; raise when R2 is enabled
const SAMPLE_TYPES = [
  'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave',
  'audio/ogg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/webm',
];

interface PlanRow {
  Id: string; OwnerUserId: string; ProjectId: string; Name: string;
  PlanType: 'BIRTHDAY' | 'ANNIVERSARY' | 'BROADCAST'; MessageText: string;
  SendTimeLocal: string; Timezone: string; BroadcastDate: string | null;
  StockVoice: string; VoiceMode: string; SpeechLanguage: string | null; Status: string; VoiceSampleMediaId: string | null; SarvamVoiceId: string | null; VoiceSampleLanguage: string | null;
  TemplateName: string | null; TemplateLanguage: string | null;
  TemplateVariables: string | null;
  VoiceSampleFileName: string | null; VoiceConsentAtUtc: string | null;
  CreatedAtUtc: string; UpdatedAtUtc: string; CreatedByName?: string | null;
}

const toDto = (p: PlanRow) => ({
  id: p.Id,
  name: p.Name,
  planType: p.PlanType,
  messageText: p.MessageText,
  sendTime: p.SendTimeLocal,
  timezone: p.Timezone,
  broadcastDate: p.BroadcastDate,
  voiceMode: p.VoiceMode === 'custom' ? 'custom' : 'stock',
  stockVoice: isStockVoice(p.StockVoice) ? p.StockVoice : DEFAULT_VOICE,
  speechLanguage: p.SpeechLanguage,
  templateName: p.TemplateName,
  templateLanguage: p.TemplateLanguage,
  templateVariables: p.TemplateName ? parseVariables(p.TemplateVariables) : null,
  status: p.Status,
  voiceSample: p.VoiceSampleMediaId
    ? {
        fileName: p.VoiceSampleFileName, consentAtUtc: p.VoiceConsentAtUtc,
        language: p.VoiceSampleLanguage ?? 'en',
      }
    : null,
  createdAtUtc: p.CreatedAtUtc,
  createdBy: p.CreatedByName ?? null,
});

async function getPlan(env: Env, owner: ProjectUser, id: string) {
  return env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT p.*, u.DisplayName AS CreatedByName FROM SchedulePlans p
       LEFT JOIN Users u ON u.Id = p.OwnerUserId WHERE p.Id = ? AND p.ProjectId = ?`
    )
    .bind(id, owner.projectId)
    .first<PlanRow>();
}

function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

interface PlanInput {
  name?: unknown; planType?: unknown; messageText?: unknown; sendTime?: unknown;
  timezone?: unknown; broadcastDate?: unknown;
  templateName?: unknown; templateLanguage?: unknown; templateVariables?: unknown;
  targets?: unknown;
}

async function validatePlan(env: Env, owner: ProjectUser, b: PlanInput) {
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 100) return { error: 'Name is required (max 100 characters).' };

  if (b.planType !== 'BIRTHDAY' && b.planType !== 'ANNIVERSARY' && b.planType !== 'BROADCAST') {
    return { error: 'Plan type must be BIRTHDAY, ANNIVERSARY or BROADCAST.' };
  }

  const messageText = typeof b.messageText === 'string' ? b.messageText.trim() : '';
  if (!messageText || messageText.length > 500) {
    return { error: 'Message text is required (max 500 characters).' };
  }

  const unknown = unknownPlaceholders(messageText);
  if (unknown.length > 0) {
    return { error: `Unknown placeholder ${unknown.map(u => `{${u}}`).join(', ')}. Use {firstName}, {name}, {place}, {planName}, {date}, {age} or {yearsMarried}.` };
  }

  if (typeof b.sendTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.sendTime)) {
    return { error: 'Send time must be HH:MM (24-hour).' };
  }

  if (typeof b.timezone !== 'string' || !validTimezone(b.timezone)) {
    return { error: 'Timezone is not valid.' };
  }

  let broadcastDate: string | null = null;
  if (b.planType === 'BROADCAST') {
    if (typeof b.broadcastDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.broadcastDate)
      || Number.isNaN(Date.parse(b.broadcastDate))) {
      return { error: 'Broadcast date (YYYY-MM-DD) is required.' };
    }
    broadcastDate = b.broadcastDate;
  }


  const templateName = typeof b.templateName === 'string' ? b.templateName.trim() : '';
  if (templateName && !/^[a-z0-9_]{1,512}$/.test(templateName)) {
    return { error: 'Template name may only use lowercase letters, digits and underscores.' };
  }
  const templateLanguage = typeof b.templateLanguage === 'string' ? b.templateLanguage.trim() : '';
  if (templateLanguage && !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(templateLanguage)) {
    return { error: 'Template language must look like en, en_US or hi.' };
  }

  const vars = validateVariables(b.templateVariables);
  if ('error' in vars) return { error: vars.error };

  const rawTargets = Array.isArray(b.targets) ? b.targets : [];
  if (rawTargets.length > 200) return { error: 'Too many targets (max 200).' };

  const targets: { type: 'RECIPIENT' | 'GROUP'; id: string }[] = [];
  for (const t of rawTargets as { type?: unknown; id?: unknown }[]) {
    if ((t.type !== 'RECIPIENT' && t.type !== 'GROUP') || typeof t.id !== 'string') {
      return { error: 'Invalid target.' };
    }
    targets.push({ type: t.type, id: t.id });
  }

  // Every target must exist.
  const db = env.whatsapp_greeting_agent_db;
  for (const [type, table] of [['RECIPIENT', 'Recipients'], ['GROUP', 'RecipientGroups']] as const) {
    const ids = [...new Set(targets.filter(t => t.type === type).map(t => t.id))];
    if (ids.length === 0) continue;
    const found = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM ${table} WHERE ProjectId = ?
         AND Id IN (${ids.map(() => '?').join(',')})`
      )
      .bind(owner.projectId, ...ids)
      .first<{ n: number }>();
    if (found?.n !== ids.length) return { error: 'One or more targets were not found.' };
  }

  return {
    value: {
      name, planType: b.planType, messageText, sendTime: b.sendTime,
      timezone: b.timezone, broadcastDate,
      templateName: templateName || null,
      templateLanguage: templateName ? (templateLanguage || 'en') : null,
      templateVariables: templateName ? JSON.stringify(vars.value) : null,
      targets: [...new Map(targets.map(t => [`${t.type}:${t.id}`, t])).values()],
    },
  };
}

function targetStatements(db: D1Database, planId: string,
  targets: { type: string; id: string }[]) {
  return targets.map(t =>
    db
      .prepare('INSERT INTO SchedulePlanTargets (PlanId, TargetType, TargetId) VALUES (?, ?, ?)')
      .bind(planId, t.type, t.id)
  );
}

export async function handleListPlans(_r: Request, env: Env, owner: ProjectUser) {
  const result = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT p.*, u.DisplayName AS CreatedByName FROM SchedulePlans p
       LEFT JOIN Users u ON u.Id = p.OwnerUserId WHERE p.ProjectId = ?
       ORDER BY p.CreatedAtUtc DESC LIMIT 200`
    )
    .bind(owner.projectId)
    .all<PlanRow>();
  return json({ plans: result.results.map(toDto) });
}

export async function handleGetPlan(_r: Request, env: Env, owner: ProjectUser, id: string) {
  const plan = await getPlan(env, owner, id);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  const targets = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT t.TargetType, t.TargetId,
              COALESCE(r.Name, g.Name) AS Label
       FROM SchedulePlanTargets t
       LEFT JOIN Recipients r ON t.TargetType = 'RECIPIENT' AND r.Id = t.TargetId
       LEFT JOIN RecipientGroups g ON t.TargetType = 'GROUP' AND g.Id = t.TargetId
       WHERE t.PlanId = ?`
    )
    .bind(id)
    .all<{ TargetType: string; TargetId: string; Label: string | null }>();

  return json({
    ...toDto(plan),
    targets: targets.results.map(t => ({
      type: t.TargetType, id: t.TargetId, label: t.Label ?? '(deleted)',
    })),
  });
}

export async function handleCreatePlan(request: Request, env: Env, owner: ProjectUser) {
  const body = await readJson<PlanInput>(request);
  if (!body) return json({ message: 'Invalid request body.' }, 400);

  const { value, error } = await validatePlan(env, owner, body);
  if (!value) return json({ message: error }, 400);

  const db = env.whatsapp_greeting_agent_db;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.batch([
    db
      .prepare(
        `INSERT INTO SchedulePlans (Id, OwnerUserId, ProjectId, Name, PlanType, MessageText,
           SendTimeLocal, Timezone, BroadcastDate, StockVoice, TemplateName,
           TemplateLanguage, TemplateVariables, Status, CreatedAtUtc, UpdatedAtUtc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?)`
      )
      .bind(id, owner.id, owner.projectId, value.name, value.planType, value.messageText,
        value.sendTime, value.timezone, value.broadcastDate, DEFAULT_VOICE,
        value.templateName, value.templateLanguage, value.templateVariables, now, now),
    ...targetStatements(db, id, value.targets),
    audit(db, request, owner.id, 'PLAN_CREATED', 'SchedulePlan', id),
  ]);

  return json({ id }, 201);
}

export async function handleUpdatePlan(
  request: Request, env: Env, owner: ProjectUser, id: string
) {
  const plan = await getPlan(env, owner, id);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  const body = await readJson<PlanInput>(request);
  if (!body) return json({ message: 'Invalid request body.' }, 400);

  const { value, error } = await validatePlan(env, owner, body);
  if (!value) return json({ message: error }, 400);

  const db = env.whatsapp_greeting_agent_db;

  await db.batch([
    db
      .prepare(
        `UPDATE SchedulePlans SET Name = ?, PlanType = ?, MessageText = ?,
           SendTimeLocal = ?, Timezone = ?, BroadcastDate = ?,
           TemplateName = ?, TemplateLanguage = ?, TemplateVariables = ?, UpdatedAtUtc = ?
         WHERE Id = ?`
      )
      .bind(value.name, value.planType, value.messageText, value.sendTime,
        value.timezone, value.broadcastDate,
        value.templateName, value.templateLanguage, value.templateVariables,
        new Date().toISOString(), id),
    db.prepare('DELETE FROM SchedulePlanTargets WHERE PlanId = ?').bind(id),
    ...targetStatements(db, id, value.targets),
    audit(db, request, owner.id, 'PLAN_UPDATED', 'SchedulePlan', id),
  ]);

  return noContent();
}

export async function handleDeletePlan(
  request: Request, env: Env, owner: ProjectUser, id: string
) {
  const plan = await getPlan(env, owner, id);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  const db = env.whatsapp_greeting_agent_db;

  const audio = await db
    .prepare(
      `SELECT DISTINCT AudioMediaId FROM ScheduledMessages
       WHERE PlanId = ? AND AudioMediaId IS NOT NULL`
    )
    .bind(id)
    .all<{ AudioMediaId: string }>();

  for (const a of audio.results) {
    await deleteMedia(env, plan.OwnerUserId, 'generated-audio', a.AudioMediaId);
  }
  if (plan.VoiceSampleMediaId) {
    await deleteMedia(env, plan.OwnerUserId, 'voice-sample', plan.VoiceSampleMediaId);
  }
  await deleteCloneVoice(env, plan.SarvamVoiceId);

  await db.batch([
    db.prepare('DELETE FROM SchedulePlans WHERE Id = ?').bind(id),
    audit(db, request, owner.id, 'PLAN_DELETED', 'SchedulePlan', id),
  ]);

  return noContent();
}

export async function handleSetPlanStatus(
  request: Request, env: Env, owner: ProjectUser, id: string
) {
  const body = await readJson<{ status?: unknown }>(request);
  if (body?.status !== 'Active' && body?.status !== 'Paused') {
    return json({ message: 'Status must be Active or Paused.' }, 400);
  }

  const plan = await getPlan(env, owner, id);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  const db = env.whatsapp_greeting_agent_db;

  if (body.status === 'Active') {
    const count = await db
      .prepare('SELECT COUNT(*) AS n FROM SchedulePlanTargets WHERE PlanId = ?')
      .bind(id)
      .first<{ n: number }>();
    if (!count?.n) {
      return json({ message: 'Add at least one recipient or group before activating.' }, 400);
    }
  }

  await db.batch([
    db
      .prepare('UPDATE SchedulePlans SET Status = ?, UpdatedAtUtc = ? WHERE Id = ?')
      .bind(body.status, new Date().toISOString(), id),
    audit(db, request, owner.id, `PLAN_${body.status.toUpperCase()}`, 'SchedulePlan', id),
  ]);

  return json({ status: body.status });
}

// ---- Voice sample ---------------------------------------------------------

export async function handleUploadVoiceSample(
  request: Request, env: Env, owner: ProjectUser, id: string
) {
  const plan = await getPlan(env, owner, id);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  if (request.headers.get('X-Voice-Consent') !== 'true') {
    return json(
      { message: 'You must confirm you have the right and the speaker\'s consent to use this voice.' },
      400
    );
  }

  const sampleLanguage = (request.headers.get('X-Voice-Language') ?? '').trim().toLowerCase();
  if (!sampleLanguage || !sarvamLanguage(sampleLanguage)) {
    return json({ message: 'Choose the language spoken in the voice sample.' }, 400);
  }

  const contentType = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  if (!SAMPLE_TYPES.includes(contentType)) {
    return json({ message: 'Unsupported audio type. Use MP3, WAV, OGG, M4A or WebM.' }, 415);
  }

  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > MAX_SAMPLE_BYTES) {
    return json({ message: 'Voice sample is too large (max 1 MB).' }, 413);
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_SAMPLE_BYTES) {
    return json({ message: 'Voice sample must be between 1 byte and 1 MB.' }, 413);
  }

  const verdict = checkSample(bytes, contentType);
  if (verdict.error) return json({ message: verdict.error }, 400);

  let fileName = 'voice-sample';
  try {
    fileName = decodeURIComponent(request.headers.get('X-File-Name') ?? fileName)
      .replace(/[^\w.\- ]/g, '_').slice(0, 100);
  } catch { /* keep default */ }

  const db = env.whatsapp_greeting_agent_db;
  const mediaId = await putMedia(env, plan.OwnerUserId, 'voice-sample', contentType, bytes);
  const now = new Date().toISOString();

  await db.batch([
    db
      .prepare(
        `UPDATE SchedulePlans SET VoiceSampleMediaId = ?, VoiceSampleFileName = ?,
           VoiceConsentAtUtc = ?, VoiceSampleLanguage = ?, SarvamVoiceId = NULL,
           UpdatedAtUtc = ? WHERE Id = ?`
      )
      .bind(mediaId, fileName, now, sampleLanguage, now, id),
    audit(db, request, owner.id, 'VOICE_SAMPLE_UPLOADED', 'SchedulePlan', id,
      { sizeBytes: bytes.length }),
  ]);

  if (plan.VoiceSampleMediaId) {
    await deleteMedia(env, plan.OwnerUserId, 'voice-sample', plan.VoiceSampleMediaId);
  }
  await deleteCloneVoice(env, plan.SarvamVoiceId);

  return json({ fileName, consentAtUtc: now, language: sampleLanguage, warning: verdict.warning }, 201);
}

export async function handleGetVoiceSample(
  _r: Request, env: Env, owner: ProjectUser, id: string
) {
  const plan = await getPlan(env, owner, id);
  if (!plan?.VoiceSampleMediaId) return json({ message: 'No voice sample.' }, 404);

  const media = await getMedia(env, plan.OwnerUserId, 'voice-sample', plan.VoiceSampleMediaId);
  if (!media) return json({ message: 'No voice sample.' }, 404);

  return new Response(media.bytes, {
    headers: { 'Content-Type': media.contentType, 'Cache-Control': 'private, no-store' },
  });
}

export async function handleDeleteVoiceSample(
  request: Request, env: Env, owner: ProjectUser, id: string
) {
  const plan = await getPlan(env, owner, id);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  const db = env.whatsapp_greeting_agent_db;

  if (plan.VoiceSampleMediaId) {
    await deleteMedia(env, plan.OwnerUserId, 'voice-sample', plan.VoiceSampleMediaId);
  }
  await deleteCloneVoice(env, plan.SarvamVoiceId);

  await db.batch([
    db
      .prepare(
        `UPDATE SchedulePlans SET VoiceSampleMediaId = NULL, VoiceSampleFileName = NULL,
           VoiceConsentAtUtc = NULL, VoiceSampleLanguage = NULL, SarvamVoiceId = NULL,
           UpdatedAtUtc = ? WHERE Id = ?`
      )
      .bind(new Date().toISOString(), id),
    audit(db, request, owner.id, 'VOICE_SAMPLE_DELETED', 'SchedulePlan', id),
  ]);

  return noContent();
}

// ---- Voice settings ---------------------------------------------------------

export function handleVoiceOptions() {
  return json({
    languages: SPEECH_LANGUAGES.map(l => ({
      code: l.code, name: l.name, hasStockVoices: l.voiceTag !== null,
    })),
    voices: STOCK_VOICES.map(v => {
      const lang = SPEECH_LANGUAGES.find(l => l.voiceTag === v.tag);
      return { id: v.id, name: v.name, style: v.style, language: lang?.code ?? v.tag };
    }),
  });
}

function parseVoiceSettings(
  b: { mode?: unknown; voice?: unknown; language?: unknown },
  plan: PlanRow
): { mode: 'stock' | 'custom'; voice: string; language: string } | { error: string } {
  const mode = b.mode === 'custom' ? 'custom' : 'stock';
  const language = typeof b.language === 'string' ? b.language : '';
  if (!findSpeechLanguage(language)) return { error: 'Choose a language.' };

  if (mode === 'custom') {
    if (!plan.VoiceSampleMediaId) return { error: 'Upload a voice sample first.' };
    return { mode, voice: plan.StockVoice, language };
  }

  const voice = typeof b.voice === 'string' ? b.voice : '';
  const entry = STOCK_VOICES.find(v => v.id === voice);
  const lang = findSpeechLanguage(language)!;
  if (!entry || entry.tag !== lang.voiceTag) {
    return { error: 'Choose a voice offered for the selected language.' };
  }
  return { mode, voice, language };
}

export async function handleSaveVoiceSettings(
  request: Request, env: Env, owner: ProjectUser, id: string
) {
  const plan = await getPlan(env, owner, id);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  const body = await readJson<{ mode?: unknown; voice?: unknown; language?: unknown }>(request);
  const parsed = parseVoiceSettings(body ?? {}, plan);
  if ('error' in parsed) return json({ message: parsed.error }, 400);

  const db = env.whatsapp_greeting_agent_db;
  await db.batch([
    db
      .prepare(
        `UPDATE SchedulePlans SET VoiceMode = ?, StockVoice = ?, SpeechLanguage = ?,
           UpdatedAtUtc = ? WHERE Id = ?`
      )
      .bind(parsed.mode, parsed.voice, parsed.language, new Date().toISOString(), id),
    audit(db, request, owner.id, 'PLAN_VOICE_UPDATED', 'SchedulePlan', id,
      { mode: parsed.mode, language: parsed.language }),
  ]);

  return json({ voiceMode: parsed.mode, stockVoice: parsed.voice, speechLanguage: parsed.language });
}

// ---- Preview, run, messages ----------------------------------------------

export async function handlePreview(
  request: Request, env: Env, owner: ProjectUser, id: string
) {
  const plan = await getPlan(env, owner, id);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  const body = await readJson<{
    sampleName?: unknown; mode?: unknown; voice?: unknown; language?: unknown;
  }>(request);
  const name = typeof body?.sampleName === 'string' && body.sampleName.trim()
    ? body.sampleName.trim().slice(0, 50) : 'Asha';

  // Sample values for anything the preview recipient does not have.
  const rendered = renderMessageText(plan.MessageText, {
    name, place: 'Mumbai', planName: plan.Name, dateOfBirth: '1990-01-01',
    anniversaryDate: '2010-01-01',
    forDate: new Date().toLocaleDateString('en-CA', { timeZone: plan.Timezone }),
  });
  const spoken = 'text' in rendered ? rendered.text : plan.MessageText;

  try {
    // Preview what is selected in the dialog, which may not be saved yet.
    const selection = parseVoiceSettings(body ?? {}, plan);
    if ('error' in selection) return json({ message: selection.error }, 400);

    const cloneVoiceId = selection.mode === 'custom'
      ? await ensureCloneVoice(env, plan) : null;
    const audio = await synthesize(
      env, spoken, selection.voice, selection.language, cloneVoiceId
    );
    return new Response(audio.bytes, {
      headers: { 'Content-Type': audio.contentType, 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('Preview failed', error instanceof Error ? error.message : 'unknown');
    return json({ message: 'Unable to generate the voice preview.' }, 502);
  }
}

export async function handleRunNow(
  request: Request, env: Env, owner: ProjectUser, id: string
) {
  const plan = await getPlan(env, owner, id);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  if (plan.Status !== 'Active') {
    return json({ message: 'Activate the plan before running it.' }, 409);
  }

  const summary = await runPlan(env, plan, { ignoreSendTime: true });
  await audit(env.whatsapp_greeting_agent_db, request, owner.id, 'PLAN_RUN_NOW',
    'SchedulePlan', id, summary).run();

  return json(summary);
}

export async function handleListMessages(
  _r: Request, env: Env, owner: ProjectUser, id: string
) {
  const plan = await getPlan(env, owner, id);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  const result = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT m.Id, m.ForDate, m.RenderedText, m.Status, m.Error,
              m.SendStatus, m.SentAtUtc, m.SendError,
              m.AudioMediaId IS NOT NULL AS HasAudio, r.Name
       FROM ScheduledMessages m INNER JOIN Recipients r ON r.Id = m.RecipientId
       WHERE m.PlanId = ?
       ORDER BY m.CreatedAtUtc DESC LIMIT 100`
    )
    .bind(id)
    .all<{
      Id: string; ForDate: string; RenderedText: string; Status: string;
      Error: string | null; HasAudio: number; Name: string;
      SendStatus: string | null; SentAtUtc: string | null; SendError: string | null;
    }>();

  return json({
    messages: result.results.map(m => ({
      id: m.Id, recipient: m.Name, forDate: m.ForDate, text: m.RenderedText,
      status: m.Status, error: m.Error, hasAudio: m.HasAudio === 1,
      sendStatus: m.SendStatus, sentAtUtc: m.SentAtUtc, sendError: m.SendError,
    })),
  });
}

export async function handleMessageAudio(
  _r: Request, env: Env, owner: ProjectUser, planId: string, messageId: string
) {
  const row = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT m.AudioMediaId, p.OwnerUserId
       FROM ScheduledMessages m INNER JOIN SchedulePlans p ON p.Id = m.PlanId
       WHERE m.Id = ? AND m.PlanId = ? AND p.ProjectId = ?`
    )
    .bind(messageId, planId, owner.projectId)
    .first<{ AudioMediaId: string | null; OwnerUserId: string }>();

  if (!row?.AudioMediaId) return json({ message: 'Audio not found.' }, 404);

  const media = await getMedia(env, row.OwnerUserId, 'generated-audio', row.AudioMediaId);
  if (!media) return json({ message: 'Audio not found.' }, 404);

  return new Response(media.bytes, {
    headers: { 'Content-Type': media.contentType, 'Cache-Control': 'private, no-store' },
  });
}

export async function handleRerunMessage(
  request: Request, env: Env, owner: ProjectUser, planId: string, messageId: string
) {
  const plan = await getPlan(env, owner, planId);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  const result = await rerunMessage(env, plan, messageId);
  if (!result.ok) return json({ message: result.message }, result.code);

  await audit(env.whatsapp_greeting_agent_db, request, owner.id, 'MESSAGE_RERUN',
    'ScheduledMessage', messageId, { status: result.status }).run();

  return json({ status: result.status, error: result.error });
}

export async function handleSendMessage(
  request: Request, env: Env, owner: ProjectUser, planId: string, messageId: string
) {
  const plan = await getPlan(env, owner, planId);
  if (!plan) return json({ message: 'Plan not found.' }, 404);

  const result = await sendOneMessage(env, plan, messageId, new URL(request.url).origin);
  if (!result.ok) return json({ message: result.message }, result.code);

  await audit(env.whatsapp_greeting_agent_db, request, owner.id, 'MESSAGE_SENT',
    'ScheduledMessage', messageId).run();
  return json({ status: 'Sent' });
}

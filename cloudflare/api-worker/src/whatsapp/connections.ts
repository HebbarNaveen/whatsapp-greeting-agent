import { isSuperAdmin, type CurrentUser } from '../auth/me';
import { audit, json, readJson } from '../lib/http';
import { decryptSecret, encryptSecret } from '../lib/secrets';
import type { ProjectUser } from '../projects/access';

export interface WhatsAppEnv {
  whatsapp_greeting_agent_db: D1Database;
  WHATSAPP_ENCRYPTION_KEY?: string;
}

const GRAPH = 'https://graph.facebook.com/v21.0';
const GLOBAL_ENABLED_KEY = 'whatsapp.global.enabledForAdmins';

interface ConnRow {
  Id: string; Scope: 'GLOBAL' | 'PROJECT'; ProjectId: string | null;
  PhoneNumberId: string; BusinessAccountId: string | null;
  DisplayPhoneNumber: string | null; VerifiedName: string | null;
  EncryptedToken: string; TokenLast4: string; LastVerifiedAtUtc: string | null;
  UpdatedAtUtc: string;
}

type Source = 'GLOBAL' | 'OWN';

const detail = (c: ConnRow) => ({
  phoneNumberId: c.PhoneNumberId,
  businessAccountId: c.BusinessAccountId,
  displayPhoneNumber: c.DisplayPhoneNumber,
  verifiedName: c.VerifiedName,
  tokenLast4: c.TokenLast4,
  lastVerifiedAtUtc: c.LastVerifiedAtUtc,
});

/** What a read-only member may see: no identifiers or token hints. */
const publicDetail = (c: ConnRow) => ({
  displayPhoneNumber: c.DisplayPhoneNumber,
  verifiedName: c.VerifiedName,
  lastVerifiedAtUtc: c.LastVerifiedAtUtc,
});

async function getGlobal(env: WhatsAppEnv) {
  return env.whatsapp_greeting_agent_db
    .prepare("SELECT * FROM WhatsAppConnections WHERE Scope = 'GLOBAL'")
    .first<ConnRow>();
}

async function getProjectConn(env: WhatsAppEnv, projectId: string) {
  return env.whatsapp_greeting_agent_db
    .prepare("SELECT * FROM WhatsAppConnections WHERE Scope = 'PROJECT' AND ProjectId = ?")
    .bind(projectId)
    .first<ConnRow>();
}

async function globalEnabled(env: WhatsAppEnv): Promise<boolean> {
  const row = await env.whatsapp_greeting_agent_db
    .prepare('SELECT Value FROM AppSettings WHERE Key = ?')
    .bind(GLOBAL_ENABLED_KEY)
    .first<{ Value: string }>();
  return row?.Value === '1';
}

/** Which connection (if any) a project's messages go out on. */
async function resolve(env: WhatsAppEnv, projectId: string) {
  const [global, own, enabled, pref] = await Promise.all([
    getGlobal(env),
    getProjectConn(env, projectId),
    globalEnabled(env),
    env.whatsapp_greeting_agent_db
      .prepare('SELECT Mode FROM ProjectWhatsAppSettings WHERE ProjectId = ?')
      .bind(projectId)
      .first<{ Mode: Source }>(),
  ]);

  const globalUsable = !!global && enabled;
  const mode: Source = pref?.Mode ?? (globalUsable ? 'GLOBAL' : 'OWN');
  const effective: Source | null =
    mode === 'GLOBAL' ? (globalUsable ? 'GLOBAL' : null) : own ? 'OWN' : null;

  return { global, own, enabled, globalUsable, mode, effective };
}

/**
 * For the message sender: credentials of the connection a project should send
 * with, or null if none is usable. (Sending itself is not wired up yet.)
 */
export async function resolveSendingCredentials(env: WhatsAppEnv, projectId: string) {
  const r = await resolve(env, projectId);
  const conn = r.effective === 'GLOBAL' ? r.global : r.effective === 'OWN' ? r.own : null;
  if (!conn) return null;
  return {
    source: r.effective!,
    phoneNumberId: conn.PhoneNumberId,
    accessToken: await decryptSecret(env.WHATSAPP_ENCRYPTION_KEY, conn.EncryptedToken),
  };
}

type Verified =
  | { ok: true; displayPhoneNumber: string | null; verifiedName: string | null }
  | { ok: false; message: string };

/** Confirms the phone number id + token against the WhatsApp Cloud API. */
async function verifyWithMeta(phoneNumberId: string, token: string): Promise<Verified> {
  try {
    const res = await fetch(
      `${GRAPH}/${phoneNumberId}?fields=display_phone_number,verified_name`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) }
    );
    const body = await res.json().catch(() => null) as
      | { display_phone_number?: string; verified_name?: string; error?: { message?: string } }
      | null;
    if (!res.ok) {
      return {
        ok: false,
        message: `WhatsApp rejected these credentials: ${body?.error?.message ?? `HTTP ${res.status}`}`,
      };
    }
    return {
      ok: true,
      displayPhoneNumber: body?.display_phone_number ?? null,
      verifiedName: body?.verified_name ?? null,
    };
  } catch {
    return { ok: false, message: 'Could not reach WhatsApp to verify the credentials. Try again.' };
  }
}

// ---- Project handlers (project Admin edits; any member may read) -----------

export async function handleGetProjectSettings(_r: Request, env: WhatsAppEnv, pu: ProjectUser) {
  const r = await resolve(env, pu.projectId);
  const view = pu.canEdit ? detail : publicDetail;

  return json({
    mode: r.mode,
    effective: r.effective,
    canEdit: pu.canEdit,
    global: {
      configured: !!r.global,
      available: r.globalUsable,
      ...(r.global && r.globalUsable ? publicDetail(r.global) : {}),
    },
    own: r.own ? view(r.own) : null,
  });
}

export async function handleSetMode(request: Request, env: WhatsAppEnv, pu: ProjectUser) {
  const body = await readJson<{ mode?: unknown }>(request);
  if (body?.mode !== 'GLOBAL' && body?.mode !== 'OWN') {
    return json({ message: 'Mode must be GLOBAL or OWN.' }, 400);
  }
  if (body.mode === 'GLOBAL') {
    const r = await resolve(env, pu.projectId);
    if (!r.globalUsable) {
      return json({ message: 'The global WhatsApp connection is not available to projects.' }, 409);
    }
  }
  await env.whatsapp_greeting_agent_db
    .prepare(
      `INSERT INTO ProjectWhatsAppSettings (ProjectId, Mode, UpdatedAtUtc) VALUES (?, ?, ?)
       ON CONFLICT(ProjectId) DO UPDATE SET Mode = excluded.Mode, UpdatedAtUtc = excluded.UpdatedAtUtc`
    )
    .bind(pu.projectId, body.mode, new Date().toISOString())
    .run();
  await audit(env.whatsapp_greeting_agent_db, request, pu.id, 'WHATSAPP_MODE_SET',
    'Project', pu.projectId, { mode: body.mode }).run();
  return json({ mode: body.mode });
}

async function saveConnection(
  request: Request, env: WhatsAppEnv, actorId: string,
  scope: 'GLOBAL' | 'PROJECT', projectId: string | null
) {
  const body = await readJson<{
    phoneNumberId?: unknown; businessAccountId?: unknown; accessToken?: unknown;
  }>(request);
  if (!body) return json({ message: 'Invalid request body.' }, 400);

  const phoneNumberId = typeof body.phoneNumberId === 'string' ? body.phoneNumberId.trim() : '';
  if (!/^\d{5,20}$/.test(phoneNumberId)) {
    return json({ message: 'Phone number ID must be 5-20 digits.' }, 400);
  }

  const wabaRaw = typeof body.businessAccountId === 'string' ? body.businessAccountId.trim() : '';
  if (wabaRaw && !/^\d{5,20}$/.test(wabaRaw)) {
    return json({ message: 'Business account ID must be 5-20 digits.' }, 400);
  }

  const existing = scope === 'GLOBAL' ? await getGlobal(env) : await getProjectConn(env, projectId!);

  let token = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
  if (!token) {
    // Keep the stored token only if the phone number is unchanged.
    if (existing && existing.PhoneNumberId === phoneNumberId) {
      token = await decryptSecret(env.WHATSAPP_ENCRYPTION_KEY, existing.EncryptedToken)
        .catch(() => '');
    }
    if (!token) return json({ message: 'Access token is required.' }, 400);
  }
  if (token.length > 1000 || /\s/.test(token)) {
    return json({ message: 'Access token looks invalid.' }, 400);
  }

  if (!env.WHATSAPP_ENCRYPTION_KEY) {
    return json({ message: 'Server is not configured to store WhatsApp credentials.' }, 500);
  }

  const verified = await verifyWithMeta(phoneNumberId, token);
  if (!verified.ok) return json({ message: verified.message }, 400);

  const encrypted = await encryptSecret(env.WHATSAPP_ENCRYPTION_KEY, token);
  const now = new Date().toISOString();
  const db = env.whatsapp_greeting_agent_db;

  if (existing) {
    await db
      .prepare(
        `UPDATE WhatsAppConnections
         SET PhoneNumberId = ?, BusinessAccountId = ?, DisplayPhoneNumber = ?, VerifiedName = ?,
             EncryptedToken = ?, TokenLast4 = ?, LastVerifiedAtUtc = ?, UpdatedAtUtc = ?
         WHERE Id = ?`
      )
      .bind(phoneNumberId, wabaRaw || null, verified.displayPhoneNumber, verified.verifiedName,
        encrypted, token.slice(-4), now, now, existing.Id)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO WhatsAppConnections
           (Id, Scope, ProjectId, PhoneNumberId, BusinessAccountId, DisplayPhoneNumber,
            VerifiedName, EncryptedToken, TokenLast4, LastVerifiedAtUtc, CreatedAtUtc, UpdatedAtUtc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), scope, projectId, phoneNumberId,
        wabaRaw || null, verified.displayPhoneNumber, verified.verifiedName, encrypted,
        token.slice(-4), now, now, now)
      .run();
  }

  await audit(db, request, actorId,
    scope === 'GLOBAL' ? 'WHATSAPP_GLOBAL_SAVED' : 'WHATSAPP_PROJECT_SAVED',
    'WhatsAppConnection', projectId ?? 'global', { phoneNumberId }).run();

  return json({ displayPhoneNumber: verified.displayPhoneNumber, verifiedName: verified.verifiedName });
}

async function removeConnection(
  request: Request, env: WhatsAppEnv, actorId: string,
  scope: 'GLOBAL' | 'PROJECT', projectId: string | null
) {
  const db = env.whatsapp_greeting_agent_db;
  const stmts = [
    scope === 'GLOBAL'
      ? db.prepare("DELETE FROM WhatsAppConnections WHERE Scope = 'GLOBAL'")
      : db.prepare("DELETE FROM WhatsAppConnections WHERE Scope = 'PROJECT' AND ProjectId = ?")
          .bind(projectId),
  ];
  if (scope === 'GLOBAL') {
    stmts.push(db.prepare('DELETE FROM AppSettings WHERE Key = ?').bind(GLOBAL_ENABLED_KEY));
  }
  await db.batch(stmts);
  await audit(db, request, actorId,
    scope === 'GLOBAL' ? 'WHATSAPP_GLOBAL_REMOVED' : 'WHATSAPP_PROJECT_REMOVED',
    'WhatsAppConnection', projectId ?? 'global', null).run();
  return new Response(null, { status: 204 });
}

async function testConnection(
  env: WhatsAppEnv, scope: 'GLOBAL' | 'PROJECT', projectId: string | null
) {
  const conn = scope === 'GLOBAL' ? await getGlobal(env) : await getProjectConn(env, projectId!);
  if (!conn) return json({ message: 'No connection is configured.' }, 404);

  let token: string;
  try {
    token = await decryptSecret(env.WHATSAPP_ENCRYPTION_KEY, conn.EncryptedToken);
  } catch {
    return json({ message: 'Stored credentials could not be read. Please re-enter them.' }, 500);
  }

  const verified = await verifyWithMeta(conn.PhoneNumberId, token);
  if (!verified.ok) return json({ message: verified.message }, 400);

  const now = new Date().toISOString();
  await env.whatsapp_greeting_agent_db
    .prepare(
      `UPDATE WhatsAppConnections
       SET DisplayPhoneNumber = ?, VerifiedName = ?, LastVerifiedAtUtc = ?, UpdatedAtUtc = ?
       WHERE Id = ?`
    )
    .bind(verified.displayPhoneNumber, verified.verifiedName, now, now, conn.Id)
    .run();
  return json({ displayPhoneNumber: verified.displayPhoneNumber, verifiedName: verified.verifiedName });
}

export const handleSaveOwn = (r: Request, e: WhatsAppEnv, pu: ProjectUser) =>
  saveConnection(r, e, pu.id, 'PROJECT', pu.projectId);
export const handleRemoveOwn = (r: Request, e: WhatsAppEnv, pu: ProjectUser) =>
  removeConnection(r, e, pu.id, 'PROJECT', pu.projectId);
export const handleTestOwn = (_r: Request, e: WhatsAppEnv, pu: ProjectUser) =>
  testConnection(e, 'PROJECT', pu.projectId);

// ---- Global connection (SuperAdmin) ----------------------------------------

const superOnly = (user: CurrentUser) =>
  isSuperAdmin(user) ? null : json({ message: 'Forbidden: SuperAdmin role required.' }, 403);

export async function handleGetGlobal(_r: Request, env: WhatsAppEnv, user: CurrentUser) {
  const denied = superOnly(user);
  if (denied) return denied;
  const [global, enabled] = await Promise.all([getGlobal(env), globalEnabled(env)]);
  return json({
    configured: !!global,
    availableToProjects: enabled,
    ...(global ? detail(global) : {}),
  });
}

export const handleSaveGlobal = (r: Request, e: WhatsAppEnv, u: CurrentUser) =>
  superOnly(u) ?? saveConnection(r, e, u.id, 'GLOBAL', null);
export const handleRemoveGlobal = (r: Request, e: WhatsAppEnv, u: CurrentUser) =>
  superOnly(u) ?? removeConnection(r, e, u.id, 'GLOBAL', null);
export const handleTestGlobal = (_r: Request, e: WhatsAppEnv, u: CurrentUser) =>
  superOnly(u) ?? testConnection(e, 'GLOBAL', null);

export async function handleSetGlobalAvailability(
  request: Request, env: WhatsAppEnv, user: CurrentUser
) {
  const denied = superOnly(user);
  if (denied) return denied;

  const body = await readJson<{ availableToProjects?: unknown }>(request);
  if (typeof body?.availableToProjects !== 'boolean') {
    return json({ message: 'availableToProjects must be true or false.' }, 400);
  }
  if (body.availableToProjects && !(await getGlobal(env))) {
    return json({ message: 'Configure the global connection first.' }, 409);
  }
  await env.whatsapp_greeting_agent_db
    .prepare(
      `INSERT INTO AppSettings (Key, Value, UpdatedAtUtc) VALUES (?, ?, ?)
       ON CONFLICT(Key) DO UPDATE SET Value = excluded.Value, UpdatedAtUtc = excluded.UpdatedAtUtc`
    )
    .bind(GLOBAL_ENABLED_KEY, body.availableToProjects ? '1' : '0', new Date().toISOString())
    .run();
  await audit(env.whatsapp_greeting_agent_db, request, user.id, 'WHATSAPP_GLOBAL_AVAILABILITY',
    'AppSettings', GLOBAL_ENABLED_KEY, { availableToProjects: body.availableToProjects }).run();
  return json({ availableToProjects: body.availableToProjects });
}

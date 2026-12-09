import type { ProjectUser } from '../projects/access';
import { audit, json, noContent, pagination, readJson } from '../lib/http';
import { mapHeaders, parseCsv, validateRecipient, type RecipientInput } from './csv';

interface Env {
  whatsapp_greeting_agent_db: D1Database;
}

const MAX_CSV_BYTES = 1_000_000;
const MAX_ROWS = 2000;
const BATCH = 40;

interface RecipientRow {
  Id: string; Name: string; Email: string | null; MobileE164: string;
  DateOfBirth: string | null; PreferredLanguage: string;
  OptInConfirmedAtUtc: string | null; OptedOutAtUtc: string | null;
  CreatedAtUtc: string; Gender: string | null; Place: string | null;
  AnniversaryDate: string | null;
}

/** Whole years between a YYYY-MM-DD date of birth and today (UTC). */
export function ageFrom(dob: string | null): number | null {
  if (!dob) return null;
  const [y, m, d] = dob.split('-').map(Number);
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age--;
  return age >= 0 ? age : null;
}

function toDto(r: RecipientRow) {
  return {
    id: r.Id,
    name: r.Name,
    email: r.Email,
    mobile: r.MobileE164,
    dateOfBirth: r.DateOfBirth,
    age: ageFrom(r.DateOfBirth),
    gender: r.Gender,
    place: r.Place,
    anniversaryDate: r.AnniversaryDate,
    preferredLanguage: r.PreferredLanguage,
    optedIn: r.OptInConfirmedAtUtc !== null && r.OptedOutAtUtc === null,
    optedOut: r.OptedOutAtUtc !== null,
    createdAtUtc: r.CreatedAtUtc,
  };
}

/** Filters shared by the recipients list and "add all matching to group". */
export interface RecipientFilters {
  q?: unknown; groupId?: unknown; gender?: unknown; language?: unknown;
  consent?: unknown; ageMin?: unknown; ageMax?: unknown;
}

/** Date (YYYY-MM-DD, UTC) that falls `years` years before today. */
function yearsAgo(years: number): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

function str(v: unknown, max = 100): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function ageBound(v: unknown): number | null {
  const s = typeof v === 'number' ? String(v) : str(v, 4);
  if (s === '') return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 && n <= 150 ? n : null;
}

export function buildRecipientWhere(projectId: string, f: RecipientFilters) {
  const where = ['r.ProjectId = ?'];
  const params: unknown[] = [projectId];

  const q = str(f.q).toLowerCase();
  if (q) {
    where.push(
      `(LOWER(r.Name) LIKE ? ESCAPE '\\' OR r.MobileE164 LIKE ? ESCAPE '\\'
        OR LOWER(COALESCE(r.Place, '')) LIKE ? ESCAPE '\\')`
    );
    const like = `%${q.replace(/[\\%_]/g, m => '\\' + m)}%`;
    params.push(like, like, like);
  }

  const groupId = str(f.groupId);
  if (groupId) {
    where.push(
      `r.Id IN (SELECT m.RecipientId FROM RecipientGroupMembers m
                INNER JOIN RecipientGroups g ON g.Id = m.GroupId
                WHERE m.GroupId = ? AND g.ProjectId = ?)`
    );
    params.push(groupId, projectId);
  }

  const gender = str(f.gender).toLowerCase();
  if (gender === 'unspecified') where.push("(r.Gender IS NULL OR r.Gender = '')");
  else if (gender) { where.push('LOWER(r.Gender) = ?'); params.push(gender); }

  const language = str(f.language);
  if (language) { where.push('r.PreferredLanguage = ?'); params.push(language); }

  const consent = str(f.consent);
  if (consent === 'opted_in') {
    where.push('r.OptInConfirmedAtUtc IS NOT NULL AND r.OptedOutAtUtc IS NULL');
  } else if (consent === 'unconfirmed') {
    where.push('r.OptInConfirmedAtUtc IS NULL AND r.OptedOutAtUtc IS NULL');
  } else if (consent === 'opted_out') {
    where.push('r.OptedOutAtUtc IS NOT NULL');
  }

  // Age is derived from DateOfBirth: age >= n  <=>  DOB <= today - n years.
  const ageMin = ageBound(f.ageMin);
  const ageMax = ageBound(f.ageMax);
  if (ageMin !== null) {
    where.push('r.DateOfBirth IS NOT NULL AND r.DateOfBirth <= ?');
    params.push(yearsAgo(ageMin));
  }
  if (ageMax !== null) {
    where.push('r.DateOfBirth IS NOT NULL AND r.DateOfBirth > ?');
    params.push(yearsAgo(ageMax + 1));
  }

  return { where, params };
}

export async function handleListRecipients(
  request: Request, env: Env, owner: ProjectUser
): Promise<Response> {
  const url = new URL(request.url);
  const { page, pageSize, offset } = pagination(url);
  const { where, params } = buildRecipientWhere(owner.projectId, {
    q: url.searchParams.get('q'),
    groupId: url.searchParams.get('groupId'),
    gender: url.searchParams.get('gender'),
    language: url.searchParams.get('language'),
    consent: url.searchParams.get('consent'),
    ageMin: url.searchParams.get('ageMin'),
    ageMax: url.searchParams.get('ageMax'),
  });

  const result = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT r.* FROM Recipients r WHERE ${where.join(' AND ')}
       ORDER BY r.Name COLLATE NOCASE, r.Id LIMIT ? OFFSET ?`
    )
    .bind(...params, pageSize + 1, offset)
    .all<RecipientRow>();

  return json({
    recipients: result.results.slice(0, pageSize).map(toDto),
    pagination: { page, pageSize, hasMore: result.results.length > pageSize },
  });
}

export async function handleCreateRecipient(
  request: Request, env: Env, owner: ProjectUser
): Promise<Response> {
  const body = await readJson<{
    name?: string; email?: string; mobile?: string; dob?: string;
    language?: string; gender?: string; place?: string; anniversary?: string;
    consentConfirmed?: boolean;
  }>(request);

  if (!body) return json({ message: 'Invalid request body.' }, 400);

  const { value, error } = validateRecipient(body);
  if (!value) return json({ message: error }, 400);

  const db = env.whatsapp_greeting_agent_db;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO Recipients (Id, OwnerUserId, ProjectId, Name, Email, MobileE164,
             DateOfBirth, PreferredLanguage, OptInConfirmedAtUtc,
             Gender, Place, AnniversaryDate, CreatedAtUtc, UpdatedAtUtc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, owner.id, owner.projectId, value.name, value.email, value.mobileE164,
          value.dateOfBirth, value.preferredLanguage,
          body.consentConfirmed === true ? now : null,
          value.gender, value.place, value.anniversaryDate, now, now),
      audit(db, request, owner.id, 'RECIPIENT_CREATED', 'Recipient', id),
    ]);
  } catch {
    return json({ message: 'A recipient with this mobile number already exists.' }, 409);
  }

  return json({ id }, 201);
}

export async function handleUpdateRecipient(
  request: Request, env: Env, owner: ProjectUser, id: string
): Promise<Response> {
  const body = await readJson<{
    name?: string; email?: string; mobile?: string; dob?: string;
    language?: string; gender?: string; place?: string; anniversary?: string;
    consentConfirmed?: boolean;
  }>(request);

  if (!body) return json({ message: 'Invalid request body.' }, 400);

  const { value, error } = validateRecipient(body);
  if (!value) return json({ message: error }, 400);

  const db = env.whatsapp_greeting_agent_db;
  const now = new Date().toISOString();

  try {
    const res = await db
      .prepare(
        `UPDATE Recipients SET Name = ?, Email = ?, MobileE164 = ?, DateOfBirth = ?,
           PreferredLanguage = ?, Gender = ?, Place = ?, AnniversaryDate = ?,
           OptInConfirmedAtUtc = CASE WHEN ? = 1
             THEN COALESCE(OptInConfirmedAtUtc, ?) ELSE OptInConfirmedAtUtc END,
           UpdatedAtUtc = ?
         WHERE Id = ? AND ProjectId = ?`
      )
      .bind(value.name, value.email, value.mobileE164, value.dateOfBirth,
        value.preferredLanguage, value.gender, value.place, value.anniversaryDate,
        body.consentConfirmed === true ? 1 : 0, now, now, id, owner.projectId)
      .run();

    if (res.meta.changes === 0) return json({ message: 'Recipient not found.' }, 404);
  } catch {
    return json({ message: 'Another recipient already has this mobile number.' }, 409);
  }

  await audit(db, request, owner.id, 'RECIPIENT_UPDATED', 'Recipient', id).run();
  return noContent();
}

export async function handleDeleteRecipient(
  request: Request, env: Env, owner: ProjectUser, id: string
): Promise<Response> {
  const db = env.whatsapp_greeting_agent_db;
  const res = await db
    .prepare('DELETE FROM Recipients WHERE Id = ? AND ProjectId = ?')
    .bind(id, owner.projectId)
    .run();

  if (res.meta.changes === 0) return json({ message: 'Recipient not found.' }, 404);

  await audit(db, request, owner.id, 'RECIPIENT_DELETED', 'Recipient', id).run();
  return noContent();
}

export async function handleImportRecipients(
  request: Request, env: Env, owner: ProjectUser
): Promise<Response> {
  const body = await readJson<{
    csv?: unknown; consentConfirmed?: unknown; groupId?: unknown;
  }>(request);

  if (!body || typeof body.csv !== 'string') {
    return json({ message: 'A spreadsheet is required.' }, 400);
  }
  if (body.consentConfirmed !== true) {
    return json(
      { message: 'You must confirm that these recipients have opted in to WhatsApp messages.' },
      400
    );
  }
  if (new TextEncoder().encode(body.csv).length > MAX_CSV_BYTES) {
    return json({ message: 'Spreadsheet is too large.' }, 413);
  }

  const db = env.whatsapp_greeting_agent_db;

  let groupId: string | null = null;
  if (typeof body.groupId === 'string' && body.groupId) {
    const group = await db
      .prepare('SELECT Id FROM RecipientGroups WHERE Id = ? AND ProjectId = ?')
      .bind(body.groupId, owner.projectId)
      .first();
    if (!group) return json({ message: 'Group not found.' }, 404);
    groupId = body.groupId;
  }

  const rows = parseCsv(body.csv);
  const columns = rows.length > 0 ? mapHeaders(rows[0]) : null;

  if (!columns) {
    return json(
      { message: 'The spreadsheet needs a header row with at least name and mobile columns.' },
      400
    );
  }
  if (rows.length - 1 > MAX_ROWS) {
    return json({ message: `Too many rows (max ${MAX_ROWS}).` }, 400);
  }

  const hasLanguage = 'language' in columns;

  const cell = (row: string[], key: string) =>
    key in columns ? row[columns[key]] ?? '' : '';

  const valid: { line: number; value: RecipientInput }[] = [];
  const errors: { row: number; message: string }[] = [];
  const seen = new Set<string>();

  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const { value, error } = validateRecipient({
      name: cell(row, 'name'), email: cell(row, 'email'),
      mobile: cell(row, 'mobile'), dob: cell(row, 'dob'),
      language: cell(row, 'language'), gender: cell(row, 'gender'),
      place: cell(row, 'place'), anniversary: cell(row, 'anniversary'),
    });

    if (!value) errors.push({ row: line, message: error! });
    else if (seen.has(value.mobileE164)) {
      errors.push({ row: line, message: 'Duplicate mobile number in file.' });
    } else {
      seen.add(value.mobileE164);
      valid.push({ line, value });
    }
  });

  // Find which numbers already exist so we can report created vs updated.
  const existing = new Map<string, string>();
  const mobiles = valid.map(v => v.value.mobileE164);
  for (let i = 0; i < mobiles.length; i += 50) {
    const chunk = mobiles.slice(i, i + 50);
    const res = await db
      .prepare(
        `SELECT Id, MobileE164 FROM Recipients WHERE ProjectId = ?
         AND MobileE164 IN (${chunk.map(() => '?').join(',')})`
      )
      .bind(owner.projectId, ...chunk)
      .all<{ Id: string; MobileE164: string }>();
    res.results.forEach(r => existing.set(r.MobileE164, r.Id));
  }

  const now = new Date().toISOString();
  let created = 0;
  let updated = 0;

  for (let i = 0; i < valid.length; i += BATCH) {
    const statements: D1PreparedStatement[] = [];

    for (const { value } of valid.slice(i, i + BATCH)) {
      const existingId = existing.get(value.mobileE164);
      const id = existingId ?? crypto.randomUUID();

      if (existingId) {
        updated++;
        statements.push(
          db
            .prepare(
              `UPDATE Recipients SET Name = ?,
                 Email = COALESCE(?, Email),
                 DateOfBirth = COALESCE(?, DateOfBirth),
                 PreferredLanguage = COALESCE(?, PreferredLanguage),
                 Gender = COALESCE(?, Gender),
                 Place = COALESCE(?, Place),
                 AnniversaryDate = COALESCE(?, AnniversaryDate),
                 OptInConfirmedAtUtc = COALESCE(OptInConfirmedAtUtc, ?),
                 UpdatedAtUtc = ?
               WHERE Id = ? AND ProjectId = ?`
            )
            .bind(value.name, value.email, value.dateOfBirth,
              hasLanguage ? value.preferredLanguage : null,
              value.gender, value.place, value.anniversaryDate,
              now, now, id, owner.projectId)
        );
      } else {
        created++;
        statements.push(
          db
            .prepare(
              `INSERT INTO Recipients (Id, OwnerUserId, ProjectId, Name, Email, MobileE164,
                 DateOfBirth, PreferredLanguage, OptInConfirmedAtUtc,
                 Gender, Place, AnniversaryDate, CreatedAtUtc, UpdatedAtUtc)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(id, owner.id, owner.projectId, value.name, value.email, value.mobileE164,
              value.dateOfBirth, value.preferredLanguage, now,
              value.gender, value.place, value.anniversaryDate, now, now)
        );
      }

      if (groupId) {
        statements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO RecipientGroupMembers
                 (GroupId, RecipientId, AddedAtUtc) VALUES (?, ?, ?)`
            )
            .bind(groupId, id, now)
        );
      }
    }

    await db.batch(statements);
  }

  await audit(db, request, owner.id, 'RECIPIENTS_IMPORTED', 'Recipient',
    owner.id, { created, updated, rejected: errors.length, groupId }).run();

  return json({
    created, updated, rejected: errors.length,
    errors: errors.slice(0, 100),
  });
}

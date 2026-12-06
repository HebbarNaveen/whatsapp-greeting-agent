import type { CurrentUser } from '../auth/me';
import { audit, json, noContent, readJson } from '../lib/http';

interface Env {
  whatsapp_greeting_agent_db: D1Database;
}

async function ownsGroup(db: D1Database, owner: CurrentUser, groupId: string) {
  return (await db
    .prepare('SELECT 1 AS x FROM RecipientGroups WHERE Id = ? AND OwnerUserId = ?')
    .bind(groupId, owner.id)
    .first()) !== null;
}

export async function handleListGroups(
  _request: Request, env: Env, owner: CurrentUser
): Promise<Response> {
  const result = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT g.Id, g.Name, g.CreatedAtUtc,
              (SELECT COUNT(*) FROM RecipientGroupMembers m
               WHERE m.GroupId = g.Id) AS MemberCount
       FROM RecipientGroups g WHERE g.OwnerUserId = ?
       ORDER BY g.Name COLLATE NOCASE LIMIT 200`
    )
    .bind(owner.id)
    .all<{ Id: string; Name: string; CreatedAtUtc: string; MemberCount: number }>();

  return json({
    groups: result.results.map(g => ({
      id: g.Id, name: g.Name, memberCount: g.MemberCount,
      createdAtUtc: g.CreatedAtUtc,
    })),
  });
}

export async function handleCreateGroup(
  request: Request, env: Env, owner: CurrentUser
): Promise<Response> {
  const body = await readJson<{ name?: unknown }>(request);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';

  if (!name || name.length > 80) {
    return json({ message: 'Group name is required (max 80 characters).' }, 400);
  }

  const db = env.whatsapp_greeting_agent_db;
  const id = crypto.randomUUID();

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO RecipientGroups (Id, OwnerUserId, Name, NameNormalized,
             CreatedAtUtc) VALUES (?, ?, ?, ?, ?)`
        )
        .bind(id, owner.id, name, name.toLowerCase(), new Date().toISOString()),
      audit(db, request, owner.id, 'GROUP_CREATED', 'RecipientGroup', id),
    ]);
  } catch {
    return json({ message: 'A group with this name already exists.' }, 409);
  }

  return json({ id, name, memberCount: 0 }, 201);
}

export async function handleDeleteGroup(
  request: Request, env: Env, owner: CurrentUser, groupId: string
): Promise<Response> {
  const db = env.whatsapp_greeting_agent_db;
  const res = await db
    .prepare('DELETE FROM RecipientGroups WHERE Id = ? AND OwnerUserId = ?')
    .bind(groupId, owner.id)
    .run();

  if (res.meta.changes === 0) return json({ message: 'Group not found.' }, 404);

  await audit(db, request, owner.id, 'GROUP_DELETED', 'RecipientGroup', groupId).run();
  return noContent();
}

export async function handleAddMembers(
  request: Request, env: Env, owner: CurrentUser, groupId: string
): Promise<Response> {
  const body = await readJson<{ recipientIds?: unknown }>(request);

  if (
    !body || !Array.isArray(body.recipientIds) ||
    body.recipientIds.length === 0 || body.recipientIds.length > 500 ||
    !body.recipientIds.every(v => typeof v === 'string')
  ) {
    return json({ message: 'recipientIds (1-500 ids) is required.' }, 400);
  }

  const db = env.whatsapp_greeting_agent_db;
  if (!(await ownsGroup(db, owner, groupId))) {
    return json({ message: 'Group not found.' }, 404);
  }

  const now = new Date().toISOString();
  const ids = body.recipientIds as string[];
  let added = 0;

  // INSERT ... SELECT only adds recipients that belong to the same owner.
  for (let i = 0; i < ids.length; i += 40) {
    const results = await db.batch(
      ids.slice(i, i + 40).map(rid =>
        db
          .prepare(
            `INSERT OR IGNORE INTO RecipientGroupMembers (GroupId, RecipientId, AddedAtUtc)
             SELECT ?, Id, ? FROM Recipients WHERE Id = ? AND OwnerUserId = ?`
          )
          .bind(groupId, now, rid, owner.id)
      )
    );
    added += results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  }

  return json({ added });
}

export async function handleRemoveMember(
  request: Request, env: Env, owner: CurrentUser, groupId: string, recipientId: string
): Promise<Response> {
  const db = env.whatsapp_greeting_agent_db;
  if (!(await ownsGroup(db, owner, groupId))) {
    return json({ message: 'Group not found.' }, 404);
  }

  await db
    .prepare('DELETE FROM RecipientGroupMembers WHERE GroupId = ? AND RecipientId = ?')
    .bind(groupId, recipientId)
    .run();

  return noContent();
}

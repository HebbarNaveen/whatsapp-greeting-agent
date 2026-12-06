import type { ProjectUser } from '../projects/access';
import { audit, json, noContent, readJson } from '../lib/http';

interface Env {
  whatsapp_greeting_agent_db: D1Database;
}

async function groupExists(db: D1Database, projectId: string, groupId: string) {
  return (await db
    .prepare('SELECT 1 AS x FROM RecipientGroups WHERE Id = ? AND ProjectId = ?')
    .bind(groupId, projectId)
    .first()) !== null;
}

export async function handleListGroups(
  _request: Request, env: Env, owner: ProjectUser
): Promise<Response> {
  const result = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT g.Id, g.Name, g.CreatedAtUtc,
              (SELECT COUNT(*) FROM RecipientGroupMembers m
               WHERE m.GroupId = g.Id) AS MemberCount
       FROM RecipientGroups g WHERE g.ProjectId = ?
       ORDER BY g.Name COLLATE NOCASE LIMIT 200`
    )
    .bind(owner.projectId)
    .all<{ Id: string; Name: string; CreatedAtUtc: string; MemberCount: number }>();

  return json({
    groups: result.results.map(g => ({
      id: g.Id, name: g.Name, memberCount: g.MemberCount,
      createdAtUtc: g.CreatedAtUtc,
    })),
  });
}

export async function handleCreateGroup(
  request: Request, env: Env, owner: ProjectUser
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
          `INSERT INTO RecipientGroups (Id, OwnerUserId, ProjectId, Name, NameNormalized,
             CreatedAtUtc) VALUES (?, ?, ?, ?, ?, ?)`
        )
        .bind(id, owner.id, owner.projectId, name, name.toLowerCase(), new Date().toISOString()),
      audit(db, request, owner.id, 'GROUP_CREATED', 'RecipientGroup', id),
    ]);
  } catch {
    return json({ message: 'A group with this name already exists.' }, 409);
  }

  return json({ id, name, memberCount: 0 }, 201);
}

export async function handleRenameGroup(
  request: Request, env: Env, owner: ProjectUser, groupId: string
): Promise<Response> {
  const body = await readJson<{ name?: unknown }>(request);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';

  if (!name || name.length > 80) {
    return json({ message: 'Group name is required (max 80 characters).' }, 400);
  }

  const db = env.whatsapp_greeting_agent_db;
  let changes = 0;
  try {
    const res = await db
      .prepare('UPDATE RecipientGroups SET Name = ?, NameNormalized = ? WHERE Id = ? AND ProjectId = ?')
      .bind(name, name.toLowerCase(), groupId, owner.projectId)
      .run();
    changes = res.meta.changes ?? 0;
  } catch {
    return json({ message: 'A group with this name already exists.' }, 409);
  }

  if (changes === 0) return json({ message: 'Group not found.' }, 404);
  await audit(db, request, owner.id, 'GROUP_RENAMED', 'RecipientGroup', groupId).run();
  return json({ id: groupId, name });
}

export async function handleDeleteGroup(
  request: Request, env: Env, owner: ProjectUser, groupId: string
): Promise<Response> {
  const db = env.whatsapp_greeting_agent_db;
  if (!(await groupExists(db, owner.projectId, groupId))) {
    return json({ message: 'Group not found.' }, 404);
  }

  // Remove every reference to the group: plan targets (no FK, polymorphic),
  // memberships, then the group itself.
  await db.batch([
    db.prepare("DELETE FROM SchedulePlanTargets WHERE TargetType = 'GROUP' AND TargetId = ?")
      .bind(groupId),
    db.prepare('DELETE FROM RecipientGroupMembers WHERE GroupId = ?').bind(groupId),
    db.prepare('DELETE FROM RecipientGroups WHERE Id = ? AND ProjectId = ?')
      .bind(groupId, owner.projectId),
  ]);

  await audit(db, request, owner.id, 'GROUP_DELETED', 'RecipientGroup', groupId).run();
  return noContent();
}

export async function handleAddMembers(
  request: Request, env: Env, owner: ProjectUser, groupId: string
): Promise<Response> {
  const body = await readJson<{
    recipientIds?: unknown; all?: unknown; q?: unknown; sourceGroupId?: unknown;
  }>(request);

  if (body?.all === true) {
    // Add every recipient matching the current search / group filter.
    const db = env.whatsapp_greeting_agent_db;
    if (!(await groupExists(db, owner.projectId, groupId))) {
      return json({ message: 'Group not found.' }, 404);
    }
    const q = (typeof body.q === 'string' ? body.q : '').trim().toLowerCase().slice(0, 100);
    const where = ['r.ProjectId = ?'];
    const params: unknown[] = [owner.projectId];
    if (q) {
      where.push(
        `(LOWER(r.Name) LIKE ? ESCAPE '\\' OR r.MobileE164 LIKE ? ESCAPE '\\'
          OR LOWER(COALESCE(r.Place, '')) LIKE ? ESCAPE '\\')`
      );
      const like = `%${q.replace(/[\\%_]/g, m => '\\' + m)}%`;
      params.push(like, like, like);
    }
    if (typeof body.sourceGroupId === 'string' && body.sourceGroupId) {
      where.push(
        `r.Id IN (SELECT m.RecipientId FROM RecipientGroupMembers m
                  INNER JOIN RecipientGroups g ON g.Id = m.GroupId
                  WHERE m.GroupId = ? AND g.ProjectId = ?)`
      );
      params.push(body.sourceGroupId, owner.projectId);
    }
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO RecipientGroupMembers (GroupId, RecipientId, AddedAtUtc)
         SELECT ?, r.Id, ? FROM Recipients r WHERE ${where.join(' AND ')}`
      )
      .bind(groupId, new Date().toISOString(), ...params)
      .run();
    return json({ added: res.meta.changes ?? 0 });
  }

  if (
    !body || !Array.isArray(body.recipientIds) ||
    body.recipientIds.length === 0 || body.recipientIds.length > 500 ||
    !body.recipientIds.every(v => typeof v === 'string')
  ) {
    return json({ message: 'recipientIds (1-500 ids) is required.' }, 400);
  }

  const db = env.whatsapp_greeting_agent_db;
  if (!(await groupExists(db, owner.projectId, groupId))) {
    return json({ message: 'Group not found.' }, 404);
  }

  const now = new Date().toISOString();
  const ids = body.recipientIds as string[];
  let added = 0;

  // INSERT ... SELECT only adds recipients that exist.
  for (let i = 0; i < ids.length; i += 40) {
    const results = await db.batch(
      ids.slice(i, i + 40).map(rid =>
        db
          .prepare(
            `INSERT OR IGNORE INTO RecipientGroupMembers (GroupId, RecipientId, AddedAtUtc)
             SELECT ?, Id, ? FROM Recipients WHERE Id = ? AND ProjectId = ?`
          )
          .bind(groupId, now, rid, owner.projectId)
      )
    );
    added += results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  }

  return json({ added });
}

export async function handleRemoveMember(
  request: Request, env: Env, owner: ProjectUser, groupId: string, recipientId: string
): Promise<Response> {
  const db = env.whatsapp_greeting_agent_db;
  if (!(await groupExists(db, owner.projectId, groupId))) {
    return json({ message: 'Group not found.' }, 404);
  }

  await db
    .prepare('DELETE FROM RecipientGroupMembers WHERE GroupId = ? AND RecipientId = ?')
    .bind(groupId, recipientId)
    .run();

  return noContent();
}

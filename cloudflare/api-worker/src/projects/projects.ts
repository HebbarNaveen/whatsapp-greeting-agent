import { isSuperAdmin, type CurrentUser } from '../auth/me';
import { audit, json, noContent, readJson } from '../lib/http';

interface Env {
  whatsapp_greeting_agent_db: D1Database;
}

interface ProjectRow {
  Id: string; Name: string; Description: string | null; IsActive: number;
  CreatedAtUtc: string; MemberCount?: number; Role?: string;
}

const toDto = (p: ProjectRow, role: string) => ({
  id: p.Id,
  name: p.Name,
  description: p.Description,
  isActive: p.IsActive === 1,
  role,
  memberCount: p.MemberCount ?? null,
  createdAtUtc: p.CreatedAtUtc,
});

const superOnly = (user: CurrentUser) =>
  isSuperAdmin(user) ? null : json({ message: 'Forbidden: SuperAdmin role required.' }, 403);

/** Projects the caller can open: everything for a SuperAdmin, else memberships. */
export async function handleListProjects(_r: Request, env: Env, user: CurrentUser) {
  const db = env.whatsapp_greeting_agent_db;

  if (isSuperAdmin(user)) {
    const all = await db
      .prepare(
        `SELECT p.*, (SELECT COUNT(*) FROM ProjectMembers m WHERE m.ProjectId = p.Id) AS MemberCount
         FROM Projects p ORDER BY p.Name COLLATE NOCASE`
      )
      .all<ProjectRow>();
    return json({ projects: all.results.map(p => toDto(p, 'SUPERADMIN')) });
  }

  const mine = await db
    .prepare(
      `SELECT p.*, m.Role FROM ProjectMembers m INNER JOIN Projects p ON p.Id = m.ProjectId
       WHERE m.UserId = ? AND p.IsActive = 1 ORDER BY p.Name COLLATE NOCASE`
    )
    .bind(user.id)
    .all<ProjectRow>();
  return json({ projects: mine.results.map(p => toDto(p, p.Role!)) });
}

function validateProject(body: { name?: unknown; description?: unknown } | null) {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 100) return { error: 'Name is required (max 100 characters).' };
  const description = typeof body?.description === 'string' ? body.description.trim() : '';
  if (description.length > 500) return { error: 'Description is too long (max 500).' };
  return { value: { name, description: description || null } };
}

export async function handleCreateProject(request: Request, env: Env, user: CurrentUser) {
  const denied = superOnly(user);
  if (denied) return denied;

  const { value, error } = validateProject(await readJson(request));
  if (!value) return json({ message: error }, 400);

  const db = env.whatsapp_greeting_agent_db;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO Projects (Id, Name, NameNormalized, Description, IsActive,
             CreatedByUserId, CreatedAtUtc, UpdatedAtUtc) VALUES (?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .bind(id, value.name, value.name.toLowerCase(), value.description, user.id, now, now),
      audit(db, request, user.id, 'PROJECT_CREATED', 'Project', id, { name: value.name }),
    ]);
  } catch {
    return json({ message: 'A project with this name already exists.' }, 409);
  }
  return json({ id }, 201);
}

export async function handleUpdateProject(
  request: Request, env: Env, user: CurrentUser, id: string
) {
  const denied = superOnly(user);
  if (denied) return denied;

  const { value, error } = validateProject(await readJson(request));
  if (!value) return json({ message: error }, 400);

  const db = env.whatsapp_greeting_agent_db;
  try {
    const res = await db
      .prepare(
        `UPDATE Projects SET Name = ?, NameNormalized = ?, Description = ?, UpdatedAtUtc = ?
         WHERE Id = ?`
      )
      .bind(value.name, value.name.toLowerCase(), value.description, new Date().toISOString(), id)
      .run();
    if (res.meta.changes === 0) return json({ message: 'Project not found.' }, 404);
  } catch {
    return json({ message: 'A project with this name already exists.' }, 409);
  }
  await audit(db, request, user.id, 'PROJECT_UPDATED', 'Project', id).run();
  return noContent();
}

export async function handleSetProjectActive(
  request: Request, env: Env, user: CurrentUser, id: string
) {
  const denied = superOnly(user);
  if (denied) return denied;

  const body = await readJson<{ isActive?: unknown }>(request);
  if (typeof body?.isActive !== 'boolean') {
    return json({ message: 'isActive (boolean) is required.' }, 400);
  }
  const db = env.whatsapp_greeting_agent_db;
  const res = await db
    .prepare('UPDATE Projects SET IsActive = ?, UpdatedAtUtc = ? WHERE Id = ?')
    .bind(body.isActive ? 1 : 0, new Date().toISOString(), id)
    .run();
  if (res.meta.changes === 0) return json({ message: 'Project not found.' }, 404);
  await audit(db, request, user.id, body.isActive ? 'PROJECT_ACTIVATED' : 'PROJECT_DEACTIVATED',
    'Project', id).run();
  return json({ id, isActive: body.isActive });
}

// ---- Members (SuperAdmin) ---------------------------------------------------

async function projectExists(db: D1Database, id: string) {
  return (await db.prepare('SELECT 1 AS x FROM Projects WHERE Id = ?').bind(id).first()) !== null;
}

const validRole = (r: unknown): r is 'ADMIN' | 'USER' => r === 'ADMIN' || r === 'USER';

export async function handleListMembers(
  _r: Request, env: Env, user: CurrentUser, projectId: string
) {
  const denied = superOnly(user);
  if (denied) return denied;
  const db = env.whatsapp_greeting_agent_db;
  if (!(await projectExists(db, projectId))) return json({ message: 'Project not found.' }, 404);

  const rows = await db
    .prepare(
      `SELECT u.Id, u.Email, u.DisplayName, u.IsActive, m.Role, m.AddedAtUtc
       FROM ProjectMembers m INNER JOIN Users u ON u.Id = m.UserId
       WHERE m.ProjectId = ? ORDER BY m.Role, u.DisplayName COLLATE NOCASE`
    )
    .bind(projectId)
    .all<{ Id: string; Email: string; DisplayName: string; IsActive: number; Role: string; AddedAtUtc: string }>();

  return json({
    members: rows.results.map(r => ({
      userId: r.Id, email: r.Email, displayName: r.DisplayName,
      isActive: r.IsActive === 1, role: r.Role, addedAtUtc: r.AddedAtUtc,
    })),
  });
}

export async function handleAddMember(
  request: Request, env: Env, user: CurrentUser, projectId: string
) {
  const denied = superOnly(user);
  if (denied) return denied;
  const db = env.whatsapp_greeting_agent_db;
  if (!(await projectExists(db, projectId))) return json({ message: 'Project not found.' }, 404);

  const body = await readJson<{ userId?: unknown; role?: unknown }>(request);
  if (typeof body?.userId !== 'string' || !validRole(body.role)) {
    return json({ message: 'userId and role (ADMIN or USER) are required.' }, 400);
  }

  const target = await db
    .prepare(
      `SELECT u.Id, EXISTS (SELECT 1 FROM UserRoles ur WHERE ur.UserId = u.Id
                            AND ur.RoleId = 'role-super-admin') AS IsSuper
       FROM Users u WHERE u.Id = ?`
    )
    .bind(body.userId)
    .first<{ Id: string; IsSuper: number }>();
  if (!target) return json({ message: 'User not found.' }, 404);
  if (target.IsSuper === 1) {
    return json({ message: 'Super Admins already have access to every project.' }, 400);
  }

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO ProjectMembers (ProjectId, UserId, Role, AddedByUserId, AddedAtUtc)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(projectId, body.userId, body.role, user.id, new Date().toISOString()),
      audit(db, request, user.id, 'PROJECT_MEMBER_ADDED', 'Project', projectId,
        { userId: body.userId, role: body.role }),
    ]);
  } catch {
    return json({ message: 'This user is already a member of the project.' }, 409);
  }
  return json({ userId: body.userId, role: body.role }, 201);
}

export async function handleUpdateMember(
  request: Request, env: Env, user: CurrentUser, projectId: string, userId: string
) {
  const denied = superOnly(user);
  if (denied) return denied;
  const body = await readJson<{ role?: unknown }>(request);
  if (!validRole(body?.role)) return json({ message: 'role must be ADMIN or USER.' }, 400);

  const db = env.whatsapp_greeting_agent_db;
  const res = await db
    .prepare('UPDATE ProjectMembers SET Role = ? WHERE ProjectId = ? AND UserId = ?')
    .bind(body.role, projectId, userId)
    .run();
  if (res.meta.changes === 0) return json({ message: 'Member not found.' }, 404);
  await audit(db, request, user.id, 'PROJECT_MEMBER_ROLE_CHANGED', 'Project', projectId,
    { userId, role: body.role }).run();
  return json({ userId, role: body.role });
}

export async function handleRemoveMember(
  request: Request, env: Env, user: CurrentUser, projectId: string, userId: string
) {
  const denied = superOnly(user);
  if (denied) return denied;
  const db = env.whatsapp_greeting_agent_db;
  const res = await db
    .prepare('DELETE FROM ProjectMembers WHERE ProjectId = ? AND UserId = ?')
    .bind(projectId, userId)
    .run();
  if (res.meta.changes === 0) return json({ message: 'Member not found.' }, 404);
  await audit(db, request, user.id, 'PROJECT_MEMBER_REMOVED', 'Project', projectId, { userId }).run();
  return noContent();
}

import { isSuperAdmin, type CurrentUser } from '../auth/me';
import { passwordService } from '../auth/password';
import { generatePassword } from '../users/password-generator';
import type { ProjectUser } from './access';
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

// ---- Members (project Admins and SuperAdmins) -------------------------------
// Routed through project access, so the caller is already a member (or
// SuperAdmin) of this project; `canEdit` limits these to Admins.

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validRole = (r: unknown): r is 'ADMIN' | 'USER' => r === 'ADMIN' || r === 'USER';
const adminOnly = (user: ProjectUser) =>
  user.canEdit ? null : json({ message: 'Only project admins can manage members.' }, 403);
const isSelfMember = (user: ProjectUser, userId: string) =>
  user.projectRole !== 'SUPERADMIN' && user.id === userId;

export async function handleListMembers(_r: Request, env: Env, user: ProjectUser) {
  const denied = adminOnly(user);
  if (denied) return denied;
  const db = env.whatsapp_greeting_agent_db;

  const rows = await db
    .prepare(
      `SELECT u.Id, u.Email, u.DisplayName, u.IsActive, m.Role, m.AddedAtUtc
       FROM ProjectMembers m INNER JOIN Users u ON u.Id = m.UserId
       WHERE m.ProjectId = ? ORDER BY m.Role, u.DisplayName COLLATE NOCASE`
    )
    .bind(user.projectId)
    .all<{ Id: string; Email: string; DisplayName: string; IsActive: number; Role: string; AddedAtUtc: string }>();

  return json({
    members: rows.results.map(r => ({
      userId: r.Id, email: r.Email, displayName: r.DisplayName,
      isActive: r.IsActive === 1, role: r.Role, addedAtUtc: r.AddedAtUtc,
    })),
  });
}

/**
 * Adds a person to the project. Identify them by `email` (project Admins and
 * SuperAdmins): an existing account is added, otherwise a new account is
 * created when `displayName` is given and a temporary password is returned
 * once. SuperAdmins may alternatively pass `userId`.
 */
export async function handleAddMember(request: Request, env: Env, user: ProjectUser) {
  const denied = adminOnly(user);
  if (denied) return denied;
  const db = env.whatsapp_greeting_agent_db;
  const projectId = user.projectId;

  const body = await readJson<{
    userId?: unknown; email?: unknown; displayName?: unknown; role?: unknown;
  }>(request);
  if (!validRole(body?.role)) {
    return json({ message: 'role (ADMIN or USER) is required.' }, 400);
  }
  const role = body.role;
  const now = new Date().toISOString();
  const superCaller = user.projectRole === 'SUPERADMIN';

  let userId: string;
  let temporaryPassword: string | null = null;
  const statements: D1PreparedStatement[] = [];

  if (typeof body.userId === 'string' && superCaller) {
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
    userId = target.Id;
  } else {
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    if (!EMAIL_PATTERN.test(email) || email.length > 320) {
      return json({ message: 'A valid email address is required.' }, 400);
    }
    const existing = await db
      .prepare(
        `SELECT u.Id, u.IsActive, EXISTS (SELECT 1 FROM UserRoles ur WHERE ur.UserId = u.Id
                              AND ur.RoleId = 'role-super-admin') AS IsSuper
         FROM Users u WHERE u.EmailNormalized = ?`
      )
      .bind(email.toLowerCase())
      .first<{ Id: string; IsActive: number; IsSuper: number }>();

    if (existing) {
      if (existing.IsSuper === 1) {
        return json({ message: 'Super Admins already have access to every project.' }, 400);
      }
      if (existing.IsActive !== 1) {
        return json({ message: 'This account is deactivated. Ask a Super Admin to reactivate it.' }, 400);
      }
      userId = existing.Id;
    } else {
      const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
      if (!displayName || displayName.length > 100) {
        return json({
          code: 'DISPLAY_NAME_REQUIRED',
          message: 'No account exists for this email. Enter a display name (1-100 characters) to create one.',
        }, 400);
      }
      userId = crypto.randomUUID();
      temporaryPassword = generatePassword();
      const passwordHash = await passwordService.hash(temporaryPassword);
      statements.push(
        db.prepare(
          `INSERT INTO Users (Id, Email, EmailNormalized, DisplayName, PasswordHash, IsActive,
             EmailVerified, MustChangePassword, CreatedByUserId, CreatedAtUtc, UpdatedAtUtc)
           VALUES (?, ?, ?, ?, ?, 1, 0, 1, ?, ?, ?)`
        ).bind(userId, email, email.toLowerCase(), displayName, passwordHash, user.id, now, now),
        db.prepare(
          `INSERT INTO UserRoles (UserId, RoleId, AssignedAtUtc) VALUES (?, 'role-user', ?)`
        ).bind(userId, now),
        audit(db, request, user.id, 'USER_CREATED', 'User', userId,
          { email: email.toLowerCase(), role: 'User', project: { projectId, role } })
      );
    }
  }

  statements.push(
    db.prepare(
      `INSERT INTO ProjectMembers (ProjectId, UserId, Role, AddedByUserId, AddedAtUtc)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(projectId, userId, role, user.id, now),
    audit(db, request, user.id, 'PROJECT_MEMBER_ADDED', 'Project', projectId, { userId, role })
  );

  try {
    await db.batch(statements);
  } catch {
    return json({ message: 'This person is already a member of the project.' }, 409);
  }
  return json({ userId, role, temporaryPassword }, 201);
}

export async function handleUpdateMember(
  request: Request, env: Env, user: ProjectUser, userId: string
) {
  const denied = adminOnly(user);
  if (denied) return denied;
  if (isSelfMember(user, userId)) {
    return json({ message: 'You cannot change your own role. Ask another admin.' }, 400);
  }
  const body = await readJson<{ role?: unknown }>(request);
  if (!validRole(body?.role)) return json({ message: 'role must be ADMIN or USER.' }, 400);

  const db = env.whatsapp_greeting_agent_db;
  const res = await db
    .prepare('UPDATE ProjectMembers SET Role = ? WHERE ProjectId = ? AND UserId = ?')
    .bind(body.role, user.projectId, userId)
    .run();
  if (res.meta.changes === 0) return json({ message: 'Member not found.' }, 404);
  await audit(db, request, user.id, 'PROJECT_MEMBER_ROLE_CHANGED', 'Project', user.projectId,
    { userId, role: body.role }).run();
  return json({ userId, role: body.role });
}

export async function handleRemoveMember(
  request: Request, env: Env, user: ProjectUser, userId: string
) {
  const denied = adminOnly(user);
  if (denied) return denied;
  if (isSelfMember(user, userId)) {
    return json({ message: 'You cannot remove yourself. Ask another admin.' }, 400);
  }
  const db = env.whatsapp_greeting_agent_db;
  const res = await db
    .prepare('DELETE FROM ProjectMembers WHERE ProjectId = ? AND UserId = ?')
    .bind(user.projectId, userId)
    .run();
  if (res.meta.changes === 0) return json({ message: 'Member not found.' }, 404);
  await audit(db, request, user.id, 'PROJECT_MEMBER_REMOVED', 'Project', user.projectId, { userId }).run();
  return noContent();
}

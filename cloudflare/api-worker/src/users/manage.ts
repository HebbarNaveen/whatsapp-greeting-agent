import type { CurrentUser } from '../auth/me';
import { passwordService } from '../auth/password';
import { audit, json, pagination, readJson } from '../lib/http';
import { generatePassword } from './password-generator';

interface Env {
  whatsapp_greeting_agent_db: D1Database;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Only Super Admins manage accounts; project access is granted per project. */
export function isManager(user: CurrentUser): boolean {
  return user.roles.some(r => r.toUpperCase() === 'SUPERADMIN');
}

/** Account-wide roles. Admin/User standing lives on project membership. */
const ASSIGNABLE_ROLES = ['SUPERADMIN', 'USER'];

async function findManagedUser(db: D1Database, userId: string) {
  return db
    .prepare('SELECT Id, Email, CreatedByUserId FROM Users WHERE Id = ?')
    .bind(userId)
    .first<{ Id: string; Email: string; CreatedByUserId: string | null }>();
}

export async function handleListUsers(
  request: Request,
  env: Env,
  actor: CurrentUser
): Promise<Response> {
  const { page, pageSize, offset } = pagination(new URL(request.url));

  const result = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT u.Id, u.Email, u.DisplayName, u.IsActive, u.MustChangePassword,
              u.LastLoginAtUtc, u.CreatedAtUtc, u.CreatedByUserId,
              c.DisplayName AS CreatedByName
       FROM Users u LEFT JOIN Users c ON c.Id = u.CreatedByUserId
       ORDER BY u.CreatedAtUtc DESC, u.Id
       LIMIT ? OFFSET ?`
    )
    .bind(pageSize + 1, offset)
    .all<{
      Id: string; Email: string; DisplayName: string; IsActive: number;
      MustChangePassword: number; LastLoginAtUtc: string | null;
      CreatedAtUtc: string; CreatedByUserId: string | null;
      CreatedByName: string | null;
    }>();

  const rows = result.results.slice(0, pageSize);
  const roleMap = new Map<string, string[]>();
  const projectMap = new Map<string, { projectId: string; name: string; role: string }[]>();

  if (rows.length > 0) {
    const roleRows = await env.whatsapp_greeting_agent_db
      .prepare(
        `SELECT ur.UserId, r.Name FROM UserRoles ur
         INNER JOIN Roles r ON r.Id = ur.RoleId
         WHERE ur.UserId IN (${rows.map(() => '?').join(',')})
         ORDER BY r.Name`
      )
      .bind(...rows.map(r => r.Id))
      .all<{ UserId: string; Name: string }>();

    for (const r of roleRows.results) {
      roleMap.set(r.UserId, [...(roleMap.get(r.UserId) ?? []), r.Name]);
    }

    const memberships = await env.whatsapp_greeting_agent_db
      .prepare(
        `SELECT m.UserId, m.ProjectId, m.Role, p.Name FROM ProjectMembers m
         INNER JOIN Projects p ON p.Id = m.ProjectId
         WHERE m.UserId IN (${rows.map(() => '?').join(',')}) ORDER BY p.Name`
      )
      .bind(...rows.map(r => r.Id))
      .all<{ UserId: string; ProjectId: string; Role: string; Name: string }>();

    for (const m of memberships.results) {
      projectMap.set(m.UserId, [
        ...(projectMap.get(m.UserId) ?? []),
        { projectId: m.ProjectId, name: m.Name, role: m.Role },
      ]);
    }
  }

  return json({
    users: rows.map(r => ({
      id: r.Id,
      email: r.Email,
      displayName: r.DisplayName,
      isActive: r.IsActive === 1,
      mustChangePassword: r.MustChangePassword === 1,
      lastLoginAtUtc: r.LastLoginAtUtc,
      createdAtUtc: r.CreatedAtUtc,
      createdBy: r.CreatedByName,
      roles: roleMap.get(r.Id) ?? [],
      projects: projectMap.get(r.Id) ?? [],
    })),
    pagination: { page, pageSize, hasMore: result.results.length > pageSize },
  });
}

export async function handleCreateUser(
  request: Request,
  env: Env,
  actor: CurrentUser
): Promise<Response> {
  const body = await readJson<{
    email?: unknown; displayName?: unknown; role?: unknown;
    projectId?: unknown; projectRole?: unknown;
  }>(request);

  if (
    !body ||
    typeof body.email !== 'string' ||
    typeof body.displayName !== 'string' ||
    !EMAIL_PATTERN.test(body.email.trim()) ||
    body.email.length > 320
  ) {
    return json({ message: 'A valid email and display name are required.' }, 400);
  }

  const displayName = body.displayName.trim();
  if (displayName.length === 0 || displayName.length > 100) {
    return json({ message: 'Display name must be 1-100 characters.' }, 400);
  }

  const roleName = (typeof body.role === 'string' ? body.role : 'User')
    .trim().toUpperCase();

  if (!ASSIGNABLE_ROLES.includes(roleName)) {
    return json({ message: 'Role must be SuperAdmin or User.' }, 400);
  }

  const db = env.whatsapp_greeting_agent_db;

  // Optionally place the new user straight into a project.
  let membership: { projectId: string; role: 'ADMIN' | 'USER' } | null = null;
  if (body.projectId !== undefined && body.projectId !== null && body.projectId !== '') {
    if (roleName === 'SUPERADMIN') {
      return json({ message: 'Super Admins already have access to every project.' }, 400);
    }
    if (typeof body.projectId !== 'string' ||
        (body.projectRole !== 'ADMIN' && body.projectRole !== 'USER')) {
      return json({ message: 'projectRole (ADMIN or USER) is required with a project.' }, 400);
    }
    const project = await db.prepare('SELECT 1 AS x FROM Projects WHERE Id = ?')
      .bind(body.projectId).first();
    if (!project) return json({ message: 'Project not found.' }, 404);
    membership = { projectId: body.projectId, role: body.projectRole };
  }
  const role = await db
    .prepare('SELECT Id, Name FROM Roles WHERE NameNormalized = ?')
    .bind(roleName)
    .first<{ Id: string; Name: string }>();

  if (!role) return json({ message: 'Unknown role.' }, 400);

  const email = body.email.trim();
  const emailNormalized = email.toLowerCase();

  const existing = await db
    .prepare('SELECT 1 AS x FROM Users WHERE EmailNormalized = ?')
    .bind(emailNormalized)
    .first();

  if (existing) {
    return json({ message: 'A user with this email already exists.' }, 409);
  }

  const password = generatePassword();
  const passwordHash = await passwordService.hash(password);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO Users (Id, Email, EmailNormalized, DisplayName,
             PasswordHash, IsActive, EmailVerified, MustChangePassword,
             CreatedByUserId, CreatedAtUtc, UpdatedAtUtc)
           VALUES (?, ?, ?, ?, ?, 1, 0, 1, ?, ?, ?)`
        )
        .bind(id, email, emailNormalized, displayName, passwordHash,
          actor.id, now, now),
      db
        .prepare(
          'INSERT INTO UserRoles (UserId, RoleId, AssignedAtUtc) VALUES (?, ?, ?)'
        )
        .bind(id, role.Id, now),
      ...(membership
        ? [db
            .prepare(
              `INSERT INTO ProjectMembers (ProjectId, UserId, Role, AddedByUserId, AddedAtUtc)
               VALUES (?, ?, ?, ?, ?)`
            )
            .bind(membership.projectId, id, membership.role, actor.id, now)]
        : []),
      audit(db, request, actor.id, 'USER_CREATED', 'User', id,
        { email: emailNormalized, role: role.Name, project: membership }),
    ]);
  } catch {
    return json({ message: 'A user with this email already exists.' }, 409);
  }

  // The generated password is returned exactly once and is never stored
  // or logged in plain text. The creating admin must share it securely.
  return json(
    { id, email, displayName, role: role.Name, temporaryPassword: password },
    201
  );
}

export async function handleResetPassword(
  request: Request,
  env: Env,
  actor: CurrentUser,
  userId: string
): Promise<Response> {
  const db = env.whatsapp_greeting_agent_db;

  if (userId === actor.id) {
    return json({ message: 'Use change password for your own account.' }, 400);
  }

  const target = await findManagedUser(db, userId);
  if (!target) return json({ message: 'User not found.' }, 404);

  const password = generatePassword();
  const passwordHash = await passwordService.hash(password);
  const now = new Date().toISOString();

  await db.batch([
    db
      .prepare(
        `UPDATE Users SET PasswordHash = ?, MustChangePassword = 1,
           FailedLoginAttempts = 0, LockoutEndUtc = NULL, UpdatedAtUtc = ?
         WHERE Id = ?`
      )
      .bind(passwordHash, now, userId),
    audit(db, request, actor.id, 'USER_PASSWORD_RESET', 'User', userId),
  ]);

  return json({ id: userId, email: target.Email, temporaryPassword: password });
}

export async function handleSetActive(
  request: Request,
  env: Env,
  actor: CurrentUser,
  userId: string
): Promise<Response> {
  const body = await readJson<{ isActive?: unknown }>(request);

  if (!body || typeof body.isActive !== 'boolean') {
    return json({ message: 'isActive (boolean) is required.' }, 400);
  }

  if (userId === actor.id) {
    return json({ message: 'You cannot change your own active state.' }, 400);
  }

  const db = env.whatsapp_greeting_agent_db;
  const target = await findManagedUser(db, userId);
  if (!target) return json({ message: 'User not found.' }, 404);

  const now = new Date().toISOString();

  await db.batch([
    db
      .prepare('UPDATE Users SET IsActive = ?, UpdatedAtUtc = ? WHERE Id = ?')
      .bind(body.isActive ? 1 : 0, now, userId),
    audit(db, request, actor.id,
      body.isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED', 'User', userId),
  ]);

  return json({ id: userId, isActive: body.isActive });
}

export async function handleUpdateUser(
  request: Request,
  env: Env,
  actor: CurrentUser,
  userId: string
): Promise<Response> {
  const body = await readJson<{
    displayName?: unknown; email?: unknown; role?: unknown;
  }>(request);

  if (!body) return json({ message: 'Invalid request body.' }, 400);

  const db = env.whatsapp_greeting_agent_db;
  const isSelf = userId === actor.id;

  const target = await findManagedUser(db, userId);

  if (!target) return json({ message: 'User not found.' }, 404);

  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  if (!displayName || displayName.length > 100) {
    return json({ message: 'Display name must be 1-100 characters.' }, 400);
  }

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (!EMAIL_PATTERN.test(email) || email.length > 320) {
    return json({ message: 'A valid email is required.' }, 400);
  }
  const emailNormalized = email.toLowerCase();

  const clash = await db
    .prepare('SELECT 1 AS x FROM Users WHERE EmailNormalized = ? AND Id <> ?')
    .bind(emailNormalized, userId)
    .first();
  if (clash) return json({ message: 'A user with this email already exists.' }, 409);

  const statements: D1PreparedStatement[] = [];
  const now = new Date().toISOString();

  // Role changes: Super Admin only, never on yourself.
  let newRoleName: string | null = null;
  if (body.role !== undefined) {
    if (typeof body.role !== 'string') return json({ message: 'Invalid role.' }, 400);
    if (isSelf) return json({ message: 'You cannot change your own role.' }, 400);

    const role = await db
      .prepare('SELECT Id, Name FROM Roles WHERE NameNormalized = ?')
      .bind(body.role.trim().toUpperCase())
      .first<{ Id: string; Name: string }>();
    if (!role || !ASSIGNABLE_ROLES.includes(body.role.trim().toUpperCase())) {
      return json({ message: 'Role must be SuperAdmin or User.' }, 400);
    }

    newRoleName = role.Name;
    statements.push(
      db.prepare('DELETE FROM UserRoles WHERE UserId = ?').bind(userId),
      db.prepare('INSERT INTO UserRoles (UserId, RoleId, AssignedAtUtc) VALUES (?, ?, ?)')
        .bind(userId, role.Id, now)
    );
  }

  statements.unshift(
    db
      .prepare(
        'UPDATE Users SET DisplayName = ?, Email = ?, EmailNormalized = ?, UpdatedAtUtc = ? WHERE Id = ?'
      )
      .bind(displayName, email, emailNormalized, now, userId)
  );
  statements.push(
    audit(db, request, actor.id, 'USER_UPDATED', 'User', userId, {
      emailChanged: emailNormalized !== target.Email.toLowerCase(),
      role: newRoleName,
    })
  );

  try {
    await db.batch(statements);
  } catch {
    return json({ message: 'A user with this email already exists.' }, 409);
  }

  return json({ id: userId, displayName, email, role: newRoleName });
}

/**
 * Permanently deletes an account. Data the user created (recipients, groups,
 * plans, media, projects) belongs to its project, so ownership moves to the
 * Super Admin doing the delete instead of being cascaded away.
 */
export async function handleDeleteUser(
  request: Request,
  env: Env,
  actor: CurrentUser,
  userId: string
): Promise<Response> {
  const db = env.whatsapp_greeting_agent_db;

  if (userId === actor.id) {
    return json({ message: 'You cannot delete your own account.' }, 400);
  }

  const target = await findManagedUser(db, userId);
  if (!target) return json({ message: 'User not found.' }, 404);

  const superCount = await db
    .prepare(
      `SELECT COUNT(*) AS n,
              SUM(CASE WHEN ur.UserId = ? THEN 1 ELSE 0 END) AS targetIsSuper
       FROM UserRoles ur WHERE ur.RoleId = 'role-super-admin'`
    )
    .bind(userId)
    .first<{ n: number; targetIsSuper: number | null }>();
  if ((superCount?.targetIsSuper ?? 0) > 0 && (superCount?.n ?? 0) <= 1) {
    return json({ message: 'You cannot delete the last Super Admin.' }, 400);
  }

  const reassign = (table: string, column: string) =>
    db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`).bind(actor.id, userId);

  await db.batch([
    reassign('Recipients', 'OwnerUserId'),
    reassign('RecipientGroups', 'OwnerUserId'),
    reassign('SchedulePlans', 'OwnerUserId'),
    reassign('ScheduledMessages', 'OwnerUserId'),
    reassign('MediaObjects', 'OwnerUserId'),
    reassign('Projects', 'CreatedByUserId'),
    db.prepare('UPDATE Users SET CreatedByUserId = NULL WHERE CreatedByUserId = ?').bind(userId),
    db.prepare('UPDATE ProjectMembers SET AddedByUserId = NULL WHERE AddedByUserId = ?').bind(userId),
    db.prepare('DELETE FROM Users WHERE Id = ?').bind(userId),
    audit(db, request, actor.id, 'USER_DELETED', 'User', userId,
      { email: target.Email.toLowerCase() }),
  ]);

  return new Response(null, { status: 204 });
}

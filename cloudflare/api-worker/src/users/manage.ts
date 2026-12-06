import type { CurrentUser } from '../auth/me';
import { passwordService } from '../auth/password';
import { audit, json, pagination, readJson } from '../lib/http';
import { generatePassword } from './password-generator';

interface Env {
  whatsapp_greeting_agent_db: D1Database;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isManager(user: CurrentUser): boolean {
  return user.roles.some(r => ['SUPERADMIN', 'ADMIN'].includes(r.toUpperCase()));
}

function isSuper(user: CurrentUser): boolean {
  return user.roles.some(r => r.toUpperCase() === 'SUPERADMIN');
}

/** Roles the actor may assign to a newly added user. */
function assignableRoles(actor: CurrentUser): string[] {
  return isSuper(actor) ? ['SUPERADMIN', 'ADMIN', 'USER'] : ['USER'];
}

/** Returns the target user row if the actor may manage it. */
async function findManagedUser(
  db: D1Database,
  actor: CurrentUser,
  userId: string
) {
  const target = await db
    .prepare('SELECT Id, Email, CreatedByUserId FROM Users WHERE Id = ?')
    .bind(userId)
    .first<{ Id: string; Email: string; CreatedByUserId: string | null }>();

  if (!target) return null;
  if (isSuper(actor)) return target;

  // An Admin may only manage plain Users they added themselves. A user who
  // was later promoted to Admin/SuperAdmin is out of reach (prevents account
  // takeover through password reset).
  if (target.CreatedByUserId !== actor.id) return null;

  const roles = await db
    .prepare(
      `SELECT r.NameNormalized FROM UserRoles ur
       INNER JOIN Roles r ON r.Id = ur.RoleId WHERE ur.UserId = ?`
    )
    .bind(userId)
    .all<{ NameNormalized: string }>();

  return roles.results.every(r => r.NameNormalized === 'USER') ? target : null;
}

export async function handleListUsers(
  request: Request,
  env: Env,
  actor: CurrentUser
): Promise<Response> {
  const { page, pageSize, offset } = pagination(new URL(request.url));
  const scoped = !isSuper(actor);

  const result = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT u.Id, u.Email, u.DisplayName, u.IsActive, u.MustChangePassword,
              u.LastLoginAtUtc, u.CreatedAtUtc, u.CreatedByUserId,
              c.DisplayName AS CreatedByName
       FROM Users u LEFT JOIN Users c ON c.Id = u.CreatedByUserId
       ${scoped ? 'WHERE u.CreatedByUserId = ?' : ''}
       ORDER BY u.CreatedAtUtc DESC, u.Id
       LIMIT ? OFFSET ?`
    )
    .bind(...(scoped ? [actor.id] : []), pageSize + 1, offset)
    .all<{
      Id: string; Email: string; DisplayName: string; IsActive: number;
      MustChangePassword: number; LastLoginAtUtc: string | null;
      CreatedAtUtc: string; CreatedByUserId: string | null;
      CreatedByName: string | null;
    }>();

  const rows = result.results.slice(0, pageSize);
  const roleMap = new Map<string, string[]>();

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

  if (!assignableRoles(actor).includes(roleName)) {
    return json({ message: 'You cannot assign that role.' }, 403);
  }

  const db = env.whatsapp_greeting_agent_db;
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
      audit(db, request, actor.id, 'USER_CREATED', 'User', id,
        { email: emailNormalized, role: role.Name }),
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

  const target = await findManagedUser(db, actor, userId);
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
  const target = await findManagedUser(db, actor, userId);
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

  const target = isSelf
    ? await db.prepare('SELECT Id, Email, CreatedByUserId FROM Users WHERE Id = ?')
        .bind(userId).first<{ Id: string; Email: string; CreatedByUserId: string | null }>()
    : await findManagedUser(db, actor, userId);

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
    if (!isSuper(actor)) return json({ message: 'Only a Super Admin can change roles.' }, 403);
    if (isSelf) return json({ message: 'You cannot change your own role.' }, 400);

    const role = await db
      .prepare('SELECT Id, Name FROM Roles WHERE NameNormalized = ?')
      .bind(body.role.trim().toUpperCase())
      .first<{ Id: string; Name: string }>();
    if (!role) return json({ message: 'Unknown role.' }, 400);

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

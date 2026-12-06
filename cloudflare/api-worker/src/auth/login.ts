
import { passwordService } from './password';
import { jwtService } from './jwt';

interface LoginEnv {
  whatsapp_greeting_agent_db: D1Database;
  JWT_PRIVATE_KEY_BASE64: string;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
}

interface UserRow {
  Id: string;
  Email: string;
  DisplayName: string;
  PasswordHash: string;
  IsActive: number;
  FailedLoginAttempts: number;
  LockoutEndUtc: string | null;
  MustChangePassword: number;
}

interface RoleRow {
  Name: string;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

function unauthorized(): Response {
  return Response.json(
    { message: 'Invalid email or password.' },
    {
      status: 401,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

export async function handleLogin(
  request: Request,
  env: LoginEnv
): Promise<Response> {
  let body: { email?: unknown; password?: unknown };

  try {
    body = await request.json() as {
      email?: unknown;
      password?: unknown;
    };
  } catch {
    return Response.json(
      { message: 'Invalid request body.' },
      { status: 400 }
    );
  }

  if (
    typeof body.email !== 'string' ||
    typeof body.password !== 'string' ||
    body.email.trim().length === 0 ||
    body.password.length === 0 ||
    body.password.length > 1024
  ) {
    return Response.json(
      { message: 'Email and password are required.' },
      { status: 400 }
    );
  }

  const emailNormalized = body.email.trim().toLowerCase();
  const db = env.whatsapp_greeting_agent_db;

  const user = await db
    .prepare(`
      SELECT
        Id,
        Email,
        DisplayName,
        PasswordHash,
        IsActive,
        FailedLoginAttempts,
        LockoutEndUtc,
        MustChangePassword
      FROM Users
      WHERE EmailNormalized = ?
      LIMIT 1
    `)
    .bind(emailNormalized)
    .first<UserRow>();

  if (!user || user.IsActive !== 1) {
    return unauthorized();
  }

  if (
    user.LockoutEndUtc &&
    Date.parse(user.LockoutEndUtc) > Date.now()
  ) {
    return unauthorized();
  }

  const passwordIsValid = await passwordService.verify(
    body.password,
    user.PasswordHash
  );

  if (!passwordIsValid) {
    const failedAttempts = user.FailedLoginAttempts + 1;

    const lockoutEndUtc =
      failedAttempts >= MAX_FAILED_ATTEMPTS
        ? new Date(
            Date.now() + LOCKOUT_MINUTES * 60 * 1000
          ).toISOString()
        : user.LockoutEndUtc;

    await db
      .prepare(`
        UPDATE Users
        SET
          FailedLoginAttempts = ?,
          LockoutEndUtc = ?,
          UpdatedAtUtc = ?
        WHERE Id = ?
      `)
      .bind(
        failedAttempts,
        lockoutEndUtc,
        new Date().toISOString(),
        user.Id
      )
      .run();

    return unauthorized();
  }

  const roleResult = await db
    .prepare(`
      SELECT r.Name
      FROM Roles r
      INNER JOIN UserRoles ur ON ur.RoleId = r.Id
      WHERE ur.UserId = ?
    `)
    .bind(user.Id)
    .all<RoleRow>();

  const roles = roleResult.results.map(role => role.Name);

  if (roles.length === 0) {
    return unauthorized();
  }

  const now = new Date().toISOString();

  await db
    .prepare(`
      UPDATE Users
      SET
        FailedLoginAttempts = 0,
        LockoutEndUtc = NULL,
        LastLoginAtUtc = ?,
        UpdatedAtUtc = ?
      WHERE Id = ?
    `)
    .bind(now, now, user.Id)
    .run();

  const token = await jwtService.generateAccessToken(
    user.Id,
    roles,
    env.JWT_PRIVATE_KEY_BASE64,
    env.JWT_ISSUER,
    env.JWT_AUDIENCE
  );

  // Record successful login without storing credentials or tokens.
  await db
    .prepare(`
      INSERT INTO AuditLogs (
        Id,
        ActorUserId,
        Action,
        EntityType,
        EntityId,
        DetailsJson,
        IpAddress,
        UserAgent,
        CreatedAtUtc
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      crypto.randomUUID(),
      user.Id,
      'LOGIN_SUCCESS',
      'User',
      user.Id,
      null,
      request.headers.get('CF-Connecting-IP'),
      request.headers.get('User-Agent'),
      now
    )
    .run();

  return Response.json(
    {
      accessToken: token.accessToken,
      tokenType: 'Bearer',
      expiresIn: token.expiresIn,
      user: {
        id: user.Id,
        email: user.Email,
        displayName: user.DisplayName,
        roles,
        mustChangePassword: user.MustChangePassword === 1,
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

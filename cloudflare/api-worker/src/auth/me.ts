import { authenticateRequest } from './verify-token';

interface MeEnv {
  JWT_PUBLIC_KEY_BASE64: string;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
  whatsapp_greeting_agent_db: D1Database;
}

function unauthorized(): Response {
  return Response.json(
    { message: 'Unauthorized' },
    { status: 401, headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * Validates the bearer token and re-reads the user from D1 so that
 * deactivation and role changes are reflected immediately, rather than
 * only when the 15-minute JWT expires.
 */
export interface CurrentUser {
  id: string;
  email: string;
  displayName: string;
  roles: string[];
  mustChangePassword: boolean;
}

export function isSuperAdmin(user: CurrentUser): boolean {
  return user.roles.some(r => r.toUpperCase() === 'SUPERADMIN');
}

export async function resolveCurrentUser(
  request: Request,
  env: MeEnv
): Promise<CurrentUser | null> {
  const identity = await authenticateRequest(request, env);

  if (!identity) {
    return null;
  }

  const db = env.whatsapp_greeting_agent_db;

  const user = await db
    .prepare(
      `SELECT Id, Email, DisplayName, IsActive, MustChangePassword
       FROM Users WHERE Id = ? LIMIT 1`
    )
    .bind(identity.userId)
    .first<{
      Id: string;
      Email: string;
      DisplayName: string;
      IsActive: number;
      MustChangePassword: number;
    }>();

  if (!user || user.IsActive !== 1) {
    return null;
  }

  const roleResult = await db
    .prepare(
      `SELECT r.Name FROM Roles r
       INNER JOIN UserRoles ur ON ur.RoleId = r.Id
       WHERE ur.UserId = ? ORDER BY r.Name`
    )
    .bind(user.Id)
    .all<{ Name: string }>();

  const roles = roleResult.results.map(r => r.Name);

  if (roles.length === 0) {
    return null;
  }

  return {
    id: user.Id,
    email: user.Email,
    displayName: user.DisplayName,
    roles,
    mustChangePassword: user.MustChangePassword === 1,
  };
}

export async function handleMe(
  request: Request,
  env: MeEnv
): Promise<Response> {
  const user = await resolveCurrentUser(request, env);

  if (!user) {
    return unauthorized();
  }

  return Response.json(
    { ...user, isAuthenticated: true },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

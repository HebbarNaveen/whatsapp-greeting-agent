import type { CurrentUser } from './me';
import { passwordService } from './password';
import { audit, json, noContent, readJson } from '../lib/http';

const MIN_LENGTH = 12;

export async function handleChangePassword(
  request: Request,
  env: { whatsapp_greeting_agent_db: D1Database },
  user: CurrentUser
): Promise<Response> {
  const body = await readJson<{
    currentPassword?: unknown; newPassword?: unknown;
  }>(request);

  if (
    !body ||
    typeof body.currentPassword !== 'string' ||
    typeof body.newPassword !== 'string' ||
    body.currentPassword.length > 1024
  ) {
    return json({ message: 'Current and new password are required.' }, 400);
  }

  const complexity =
    /[a-z]/.test(body.newPassword) && /[A-Z]/.test(body.newPassword) &&
    /\d/.test(body.newPassword) && /[^A-Za-z0-9]/.test(body.newPassword);

  if (
    body.newPassword.length < MIN_LENGTH ||
    body.newPassword.length > 1024 ||
    !complexity
  ) {
    return json(
      {
        message:
          `Password must be at least ${MIN_LENGTH} characters and include ` +
          'upper-case, lower-case, a number and a symbol.',
      },
      400
    );
  }

  if (body.newPassword === body.currentPassword) {
    return json({ message: 'New password must differ from the current one.' }, 400);
  }

  const db = env.whatsapp_greeting_agent_db;
  const row = await db
    .prepare('SELECT PasswordHash FROM Users WHERE Id = ?')
    .bind(user.id)
    .first<{ PasswordHash: string }>();

  if (!row || !(await passwordService.verify(body.currentPassword, row.PasswordHash))) {
    return json({ message: 'Current password is incorrect.' }, 400);
  }

  const now = new Date().toISOString();

  await db.batch([
    db
      .prepare(
        `UPDATE Users SET PasswordHash = ?, MustChangePassword = 0,
           UpdatedAtUtc = ? WHERE Id = ?`
      )
      .bind(await passwordService.hash(body.newPassword), now, user.id),
    audit(db, request, user.id, 'PASSWORD_CHANGED', 'User', user.id),
  ]);

  return noContent();
}

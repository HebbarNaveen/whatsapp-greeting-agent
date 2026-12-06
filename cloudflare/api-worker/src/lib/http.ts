export const noStore = { 'Cache-Control': 'no-store' };

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: noStore });
}

export function noContent(): Response {
  return new Response(null, { status: 204, headers: noStore });
}

export async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

export function pagination(url: URL) {
  const page = Math.max(1, Math.floor(Number(url.searchParams.get('page'))) || 1);
  const pageSize = Math.min(
    100,
    Math.max(1, Math.floor(Number(url.searchParams.get('pageSize'))) || 20)
  );
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function audit(
  db: D1Database,
  request: Request,
  actorUserId: string,
  action: string,
  entityType: string,
  entityId: string,
  details: unknown = null
) {
  return db
    .prepare(
      `INSERT INTO AuditLogs (Id, ActorUserId, Action, EntityType, EntityId,
         DetailsJson, IpAddress, UserAgent, CreatedAtUtc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      crypto.randomUUID(),
      actorUserId,
      action,
      entityType,
      entityId,
      details === null ? null : JSON.stringify(details),
      request.headers.get('CF-Connecting-IP'),
      request.headers.get('User-Agent'),
      new Date().toISOString()
    );
}

/**
 * Media storage abstraction. Uses R2 when a `MEDIA` bucket is bound,
 * otherwise falls back to D1 (base64 in MediaObjects) so the app works
 * before R2 is enabled on the Cloudflare account.
 */
export interface MediaEnv {
  whatsapp_greeting_agent_db: D1Database;
  MEDIA?: R2Bucket;
}

export type MediaKind = 'voice-sample' | 'generated-audio';

export interface StoredMedia {
  contentType: string;
  bytes: Uint8Array;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}

export async function putMedia(
  env: MediaEnv,
  ownerUserId: string,
  kind: MediaKind,
  contentType: string,
  bytes: Uint8Array
): Promise<string> {
  const id = crypto.randomUUID();

  if (env.MEDIA) {
    await env.MEDIA.put(`${ownerUserId}/${kind}/${id}`, bytes, {
      httpMetadata: { contentType },
    });
  } else {
    await env.whatsapp_greeting_agent_db
      .prepare(
        `INSERT INTO MediaObjects (Id, OwnerUserId, Kind, ContentType,
           SizeBytes, DataBase64, CreatedAtUtc) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, ownerUserId, kind, contentType, bytes.length,
        toBase64(bytes), new Date().toISOString())
      .run();
  }

  return id;
}

/** Always scoped to the owner: another user's id returns null. */
export async function getMedia(
  env: MediaEnv,
  ownerUserId: string,
  kind: MediaKind,
  id: string
): Promise<StoredMedia | null> {
  if (env.MEDIA) {
    const object = await env.MEDIA.get(`${ownerUserId}/${kind}/${id}`);
    if (!object) return null;
    return {
      contentType: object.httpMetadata?.contentType ?? 'application/octet-stream',
      bytes: new Uint8Array(await object.arrayBuffer()),
    };
  }

  const row = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT ContentType, DataBase64 FROM MediaObjects
       WHERE Id = ? AND OwnerUserId = ? AND Kind = ?`
    )
    .bind(id, ownerUserId, kind)
    .first<{ ContentType: string; DataBase64: string }>();

  return row
    ? { contentType: row.ContentType, bytes: fromBase64(row.DataBase64) }
    : null;
}

export async function deleteMedia(
  env: MediaEnv,
  ownerUserId: string,
  kind: MediaKind,
  id: string
): Promise<void> {
  if (env.MEDIA) {
    await env.MEDIA.delete(`${ownerUserId}/${kind}/${id}`);
  } else {
    await env.whatsapp_greeting_agent_db
      .prepare('DELETE FROM MediaObjects WHERE Id = ? AND OwnerUserId = ? AND Kind = ?')
      .bind(id, ownerUserId, kind)
      .run();
  }
}

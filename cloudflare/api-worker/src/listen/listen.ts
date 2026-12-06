import { getMedia, type MediaEnv } from '../media/store';

/**
 * Public, token-protected pages that recipients open from their WhatsApp
 * message. The 256-bit token is the only credential, links expire, and
 * unknown or expired tokens look identical (404).
 */

interface Row {
  RenderedText: string; AudioMediaId: string | null; OwnerUserId: string;
  Name: string; ListenExpiresAtUtc: string | null;
}

async function find(env: MediaEnv, token: string): Promise<Row | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const row = await env.whatsapp_greeting_agent_db
    .prepare(
      `SELECT m.RenderedText, m.AudioMediaId, p.OwnerUserId, r.Name, m.ListenExpiresAtUtc
       FROM ScheduledMessages m
       INNER JOIN SchedulePlans p ON p.Id = m.PlanId
       INNER JOIN Recipients r ON r.Id = m.RecipientId
       WHERE m.ListenToken = ? AND m.Status = 'AudioReady'`
    )
    .bind(token)
    .first<Row>();
  if (!row?.AudioMediaId) return null;
  if (!row.ListenExpiresAtUtc || row.ListenExpiresAtUtc < new Date().toISOString()) return null;
  return row;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const NOT_FOUND = () => new Response('This link is not valid or has expired.', {
  status: 404,
  headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' },
});

export async function handleListenPage(env: MediaEnv, token: string): Promise<Response> {
  const row = await find(env, token);
  if (!row) return NOT_FOUND();

  const first = row.Name.trim().split(/\s+/)[0] || row.Name;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>A greeting for ${escapeHtml(first)}</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b6b3a;color:#102a1c}
main{background:#fff;border-radius:16px;padding:28px 24px;max-width:420px;width:calc(100% - 32px);
box-shadow:0 10px 30px rgba(0,0,0,.25);text-align:center}
h1{font-size:1.25rem;margin:0 0 8px}p{margin:0 0 20px;line-height:1.5;color:#3b4a42}
audio{width:100%}
</style></head><body><main>
<h1>A greeting for ${escapeHtml(first)}</h1>
<p>${escapeHtml(row.RenderedText)}</p>
<audio controls preload="auto" src="/api/listen/${escapeHtml(token)}/audio"></audio>
</main></body></html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; base-uri 'none'; form-action 'none'",
    },
  });
}

export async function handleListenAudio(env: MediaEnv, token: string): Promise<Response> {
  const row = await find(env, token);
  if (!row) return NOT_FOUND();

  const media = await getMedia(env, row.OwnerUserId, 'generated-audio', row.AudioMediaId!);
  if (!media) return NOT_FOUND();

  return new Response(media.bytes, {
    headers: {
      'Content-Type': media.contentType,
      'Content-Length': String(media.bytes.length),
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

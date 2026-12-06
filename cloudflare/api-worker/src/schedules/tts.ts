export const TTS_MODEL = '@cf/deepgram/aura-2-en';

export const STOCK_VOICES = [
  'luna', 'asteria', 'athena', 'hera', 'orion', 'arcas', 'apollo', 'zeus',
] as const;

export interface TtsEnv {
  AI: Ai;
}

export interface SynthesizedAudio {
  contentType: string;
  bytes: Uint8Array;
}

async function toBytes(result: unknown): Promise<Uint8Array> {
  if (result instanceof ReadableStream) {
    return new Uint8Array(await new Response(result).arrayBuffer());
  }
  if (result instanceof ArrayBuffer) return new Uint8Array(result);
  if (result instanceof Uint8Array) return result;

  const audio = (result as { audio?: unknown } | null)?.audio;
  if (typeof audio === 'string') {
    return Uint8Array.from(atob(audio), c => c.charCodeAt(0));
  }
  throw new Error('Unexpected text-to-speech response.');
}

/**
 * English-only (aura-2-en). Requests Ogg/Opus, the format WhatsApp voice
 * notes use; falls back to the model default (MP3) if that is rejected.
 */
export async function synthesize(
  env: TtsEnv,
  text: string,
  speaker: string
): Promise<SynthesizedAudio> {
  const ai = env.AI as unknown as {
    run(model: string, input: Record<string, unknown>): Promise<unknown>;
  };

  try {
    const result = await ai.run(TTS_MODEL, {
      text, speaker, encoding: 'opus', container: 'ogg',
    });
    const bytes = await toBytes(result);
    if (bytes.length > 0) return { contentType: 'audio/ogg', bytes };
  } catch {
    // fall through to default encoding
  }

  const result = await ai.run(TTS_MODEL, { text, speaker });
  const bytes = await toBytes(result);
  if (bytes.length === 0) throw new Error('Text-to-speech returned no audio.');
  return { contentType: 'audio/mpeg', bytes };
}

export function isEnglish(language: string): boolean {
  return language === 'en' || language.startsWith('en-');
}

export function renderMessage(template: string, name: string): string {
  const firstName = name.trim().split(/\s+/)[0] ?? name;
  return template
    .replace(/\{firstName\}/gi, firstName)
    .replace(/\{name\}/gi, name.trim());
}

import { DEFAULT_VOICE, findSpeechLanguage, isStockVoice } from './voices';

/**
 * Text-to-speech via Sarvam AI (Bulbul) REST API.
 * https://docs.sarvam.ai/api-reference-docs/text-to-speech/convert
 *
 * Secret:  SARVAM_API_KEY   (wrangler secret put SARVAM_API_KEY)
 * Var:     SARVAM_TTS_MODEL (optional, defaults to DEFAULT_TTS_MODEL)
 */
export const DEFAULT_TTS_MODEL = 'bulbul:v4-flash';
const SARVAM_URL = 'https://api.sarvam.ai/text-to-speech';
const SARVAM_CLONE_URL = 'https://api.sarvam.ai/voices/clone';
const MAX_CLONE_CHARS = 1000;

export interface TtsEnv {
  SARVAM_API_KEY?: string;
  SARVAM_TTS_MODEL?: string;
}

export interface SynthesizedAudio {
  contentType: string;
  bytes: Uint8Array;
}

/** Sarvam language_code for one of our language codes, or null if unsupported. */
export function sarvamLanguage(language: string): string | null {
  const l = language.toLowerCase();
  return (findSpeechLanguage(l) ?? findSpeechLanguage(l.split('-')[0]))?.sarvam ?? null;
}

export function isSupportedLanguage(language: string): boolean {
  return sarvamLanguage(language) !== null;
}

export function isEnglish(language: string): boolean {
  return language === 'en' || language.startsWith('en-');
}

/**
 * Synthesizes `text` as WAV (plays in every browser; the recipient opens it
 * from a link), loudness-boosted. Unsupported languages fall back to English (en-IN); voices
 * saved from the old Aura model fall back to the default voice.
 */
export async function synthesize(
  env: TtsEnv,
  text: string,
  speaker: string,
  language = 'en',
  cloneVoiceId?: string | null
): Promise<SynthesizedAudio> {
  if (!env.SARVAM_API_KEY) throw new Error('SARVAM_API_KEY is not configured.');

  const voice = isStockVoice(speaker) ? speaker : DEFAULT_VOICE;
  const target = sarvamLanguage(language) ?? 'en-IN';

  // Cloned voice (from the plan's voice sample). The clone endpoint takes at
  // most 1000 characters; longer text uses the stock voice instead.
  if (cloneVoiceId && text.length <= MAX_CLONE_CHARS) {
    const form = new FormData();
    form.append('voice_id', cloneVoiceId);
    form.append('text', text);
    form.append('language_code', target);
    form.append('output_audio_codec', 'wav');
    // Verify the output against the text (ASR check) and speak numbers/dates properly.
    form.append('enable_qc', 'true');
    form.append('enable_text_normalization', 'true');
    const cloned = await fetchWithRetry(SARVAM_CLONE_URL, {
      method: 'POST',
      headers: { 'api-subscription-key': env.SARVAM_API_KEY },
      body: form,
    });
    if (!cloned.ok) throw new Error(`Sarvam voice clone failed (${cloned.status}).`);
    const c = (await cloned.json()) as { audio_b64?: string; audio?: string };
    return toAudio(c.audio_b64 ?? c.audio);
  }

  const response = await fetchWithRetry(SARVAM_URL, {
    method: 'POST',
    headers: {
      'api-subscription-key': env.SARVAM_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text,
      language_code: target,
      speaker: voice,
      model: env.SARVAM_TTS_MODEL || DEFAULT_TTS_MODEL,
      output_audio_codec: 'wav',
    }),
  });

  if (!response.ok) {
    throw new Error(`Sarvam TTS failed (${response.status}).`);
  }

  const data = (await response.json()) as { audios?: string[] };
  return toAudio(data.audios?.[0]);
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/** fetch that retries transient Sarvam errors (429/5xx, network) with backoff. */
async function fetchWithRetry(url: string, init: RequestInit, attempts = 3): Promise<Response> {
  for (let i = 1; ; i++) {
    try {
      const response = await fetch(url, init);
      if (!RETRYABLE.has(response.status) || i >= attempts) return response;
    } catch (error) {
      if (i >= attempts) throw error;
    }
    await new Promise(r => setTimeout(r, 500 * 2 ** (i - 1)));
  }
}

function toAudio(b64: string | undefined): SynthesizedAudio {
  if (!b64) throw new Error('Text-to-speech returned no audio.');
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  if (bytes.length === 0) throw new Error('Text-to-speech returned no audio.');
  return { contentType: 'audio/wav', bytes: boostLoudness(bytes) };
}

/** Target speech level (RMS, fraction of full scale) ≈ -14 dBFS. */
const TARGET_RMS = 0.2;
const MAX_GAIN = 8;
/** Samples above this (fraction of full scale) are soft-limited, never hard-clipped. */
const KNEE = 0.6;
const CEILING = 0.98;

/**
 * Raises a 16-bit PCM WAV to a consistent, loud level: gain towards TARGET_RMS
 * followed by a soft limiter so peaks don't clip. Returns the input unchanged
 * if it isn't 16-bit PCM WAV.
 */
export function boostLoudness(wav: Uint8Array): Uint8Array {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const tag = (o: number) => String.fromCharCode(...wav.subarray(o, o + 4));
  if (wav.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return wav;

  let bits = 0;
  let format = 0;
  let dataStart = -1;
  let dataEnd = wav.length;
  for (let o = 12; o + 8 <= wav.length;) {
    const id = tag(o);
    const size = view.getUint32(o + 4, true);
    if (id === 'fmt ') {
      format = view.getUint16(o + 8, true);
      bits = view.getUint16(o + 22, true);
    } else if (id === 'data') {
      dataStart = o + 8;
      dataEnd = Math.min(wav.length, dataStart + size);
      break;
    }
    o += 8 + size + (size & 1);
  }
  if (dataStart < 0 || bits !== 16 || (format !== 1 && format !== 0xfffe)) return wav;

  const n = (dataEnd - dataStart) >> 1;
  if (n === 0) return wav;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const x = view.getInt16(dataStart + 2 * i, true) / 32768;
    sum += x * x;
  }
  const rms = Math.sqrt(sum / n);
  if (rms < 1e-4) return wav; // silence
  const gain = Math.min(MAX_GAIN, TARGET_RMS / rms);
  if (gain <= 1.05) return wav;

  const out = wav.slice();
  const ov = new DataView(out.buffer);
  const range = CEILING - KNEE;
  for (let i = 0; i < n; i++) {
    const y = (view.getInt16(dataStart + 2 * i, true) / 32768) * gain;
    const a = Math.abs(y);
    const limited = a <= KNEE ? a : KNEE + range * Math.tanh((a - KNEE) / range);
    ov.setInt16(dataStart + 2 * i, Math.round(Math.sign(y) * limited * 32767), true);
  }
  return out;
}

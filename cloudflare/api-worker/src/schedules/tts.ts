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

// bulbul:v4-flash speakers (<name>_<lang>_<style>); speakers are not shared across models.
export const STOCK_VOICES = [
  'shubh_enhi_ads', 'shubh_hi_devotional', 'simran_en_customer',
] as const;
export const DEFAULT_VOICE = 'shubh_enhi_ads';

/** Recipient language code -> Sarvam language_code. */
const SARVAM_LANGUAGES: Record<string, string> = {
  en: 'en-IN', hi: 'hi-IN', bn: 'bn-IN', gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN',
  mr: 'mr-IN', or: 'od-IN', pa: 'pa-IN', ta: 'ta-IN', te: 'te-IN',
};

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
  return SARVAM_LANGUAGES[language.split('-')[0].toLowerCase()] ?? null;
}

export function isSupportedLanguage(language: string): boolean {
  return (language.split('-')[0].toLowerCase()) in SARVAM_LANGUAGES;
}

export function isEnglish(language: string): boolean {
  return language === 'en' || language.startsWith('en-');
}

/**
 * Synthesizes `text` as MP3 (plays in every browser; the recipient opens it
 * from a link). Unsupported languages fall back to English (en-IN); voices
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

  const voice = (STOCK_VOICES as readonly string[]).includes(speaker) ? speaker : DEFAULT_VOICE;
  const target = SARVAM_LANGUAGES[language.split('-')[0].toLowerCase()] ?? 'en-IN';

  // Cloned voice (from the plan's voice sample). The clone endpoint takes at
  // most 1000 characters; longer text uses the stock voice instead.
  if (cloneVoiceId && text.length <= MAX_CLONE_CHARS) {
    const form = new FormData();
    form.append('voice_id', cloneVoiceId);
    form.append('text', text);
    form.append('language_code', target);
    form.append('output_audio_codec', 'mp3');
    const cloned = await fetch(SARVAM_CLONE_URL, {
      method: 'POST',
      headers: { 'api-subscription-key': env.SARVAM_API_KEY },
      body: form,
    });
    if (!cloned.ok) throw new Error(`Sarvam voice clone failed (${cloned.status}).`);
    const c = (await cloned.json()) as { audio_b64?: string; audio?: string };
    return toAudio(c.audio_b64 ?? c.audio);
  }

  const response = await fetch(SARVAM_URL, {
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
      output_audio_codec: 'mp3',
    }),
  });

  if (!response.ok) {
    throw new Error(`Sarvam TTS failed (${response.status}).`);
  }

  const data = (await response.json()) as { audios?: string[] };
  return toAudio(data.audios?.[0]);
}

function toAudio(b64: string | undefined): SynthesizedAudio {
  if (!b64) throw new Error('Text-to-speech returned no audio.');
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  if (bytes.length === 0) throw new Error('Text-to-speech returned no audio.');
  return { contentType: 'audio/mpeg', bytes };
}

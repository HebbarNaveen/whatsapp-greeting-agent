import { getMedia, type MediaEnv } from '../media/store';
import { sarvamLanguage, type TtsEnv } from './tts';

/**
 * Sarvam instant voice cloning. The plan's stored voice sample is registered
 * with Sarvam once (lazily, on first synthesis) and the resulting voice id is
 * kept on the plan. https://docs.sarvam.ai/api-reference/voice-cloning
 */
const SARVAM_BASE = 'https://api.sarvam.ai';

export type VoiceEnv = MediaEnv & TtsEnv;

export interface ClonePlan {
  Id: string;
  OwnerUserId: string;
  VoiceSampleMediaId?: string | null;
  VoiceSampleLanguage?: string | null;
  SarvamVoiceId?: string | null;
}

/** Returns the Sarvam voice id for the plan's sample, creating it if needed; null if no sample. */
export async function ensureCloneVoice(env: VoiceEnv, plan: ClonePlan): Promise<string | null> {
  if (!plan.VoiceSampleMediaId) return null;
  if (plan.SarvamVoiceId) return plan.SarvamVoiceId;
  if (!env.SARVAM_API_KEY) throw new Error('SARVAM_API_KEY is not configured.');

  const media = await getMedia(env, plan.OwnerUserId, 'voice-sample', plan.VoiceSampleMediaId);
  if (!media) return null;

  const form = new FormData();
  form.append('file', new Blob([media.bytes], { type: media.contentType }), 'sample');
  form.append('name', `plan-${plan.Id}`.slice(0, 100));
  form.append('language', sarvamLanguage(plan.VoiceSampleLanguage ?? 'en') ?? 'en-IN');

  const response = await fetch(`${SARVAM_BASE}/voices/create`, {
    method: 'POST',
    headers: { 'api-subscription-key': env.SARVAM_API_KEY },
    body: form,
  });
  if (!response.ok) throw new Error(`Sarvam voice create failed (${response.status}).`);

  const data = (await response.json()) as { data?: { voice_id?: string } };
  const voiceId = data.data?.voice_id;
  if (!voiceId) throw new Error('Sarvam voice create returned no voice id.');

  // Another run may have created one meanwhile: keep the first, drop ours.
  const claim = await env.whatsapp_greeting_agent_db
    .prepare(
      `UPDATE SchedulePlans SET SarvamVoiceId = ?
       WHERE Id = ? AND VoiceSampleMediaId = ? AND SarvamVoiceId IS NULL`
    )
    .bind(voiceId, plan.Id, plan.VoiceSampleMediaId)
    .run();
  if (claim.meta.changes === 0) {
    await deleteCloneVoice(env, voiceId);
    const row = await env.whatsapp_greeting_agent_db
      .prepare('SELECT SarvamVoiceId FROM SchedulePlans WHERE Id = ?')
      .bind(plan.Id)
      .first<{ SarvamVoiceId: string | null }>();
    return row?.SarvamVoiceId ?? null;
  }
  return voiceId;
}

/** Best-effort removal of a cloned voice at Sarvam (frees a voice slot). */
export async function deleteCloneVoice(env: TtsEnv, voiceId: string | null | undefined) {
  if (!voiceId || !env.SARVAM_API_KEY) return;
  try {
    await fetch(`${SARVAM_BASE}/voices/delete/${encodeURIComponent(voiceId)}`, {
      method: 'DELETE',
      headers: { 'api-subscription-key': env.SARVAM_API_KEY },
    });
  } catch (error) {
    console.error('Sarvam voice delete failed', error instanceof Error ? error.message : 'unknown');
  }
}

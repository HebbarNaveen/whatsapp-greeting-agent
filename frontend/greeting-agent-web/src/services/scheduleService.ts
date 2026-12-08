import { projectApi as api } from './projectApi';
import type {
  PlanInput,
  VoiceOptions,
  VoiceSelection,
  RunSummary,
  ScheduledMessage,
  SchedulePlan,
  SchedulePlanDetail,
} from '../models/schedules';

export const scheduleService = {
  list: () => api.get<{ plans: SchedulePlan[] }>('/schedules'),

  get: (id: string) => api.get<SchedulePlanDetail>(`/schedules/${id}`),

  create: (input: PlanInput) =>
    api.post<{ id: string }, PlanInput>('/schedules', input),

  update: (id: string, input: PlanInput) =>
    api.put<void, PlanInput>(`/schedules/${id}`, input),

  remove: (id: string) => api.delete<void>(`/schedules/${id}`),

  setStatus: (id: string, status: 'Active' | 'Paused') =>
    api.post<{ status: string }, { status: string }>(
      `/schedules/${id}/status`,
      { status }
    ),

  uploadVoiceSample: (id: string, file: File, language: string) =>
    api.upload<{ fileName: string; consentAtUtc: string; language: string; warning?: string }>(
      `/schedules/${id}/voice-sample`,
      file,
      {
        'Content-Type': file.type,
        'X-File-Name': encodeURIComponent(file.name),
        'X-Voice-Consent': 'true',
        'X-Voice-Language': language,
      }
    ),

  deleteVoiceSample: (id: string) =>
    api.delete<void>(`/schedules/${id}/voice-sample`),

  voiceSample: (id: string) => api.getBlob(`/schedules/${id}/voice-sample`),

  preview: (id: string, body: { sampleName: string } & VoiceSelection) =>
    api.postForBlob(`/schedules/${id}/preview`, body),

  voiceOptions: () => api.get<VoiceOptions>('/schedules/voice-options'),

  saveVoiceSettings: (id: string, selection: VoiceSelection) =>
    api.put<unknown, VoiceSelection>(`/schedules/${id}/voice-settings`, selection),

  runNow: (id: string) =>
    api.post<RunSummary, Record<string, never>>(`/schedules/${id}/run-now`, {}),

  messages: (id: string) =>
    api.get<{ messages: ScheduledMessage[] }>(`/schedules/${id}/messages`),

  rerunMessage: (planId: string, messageId: string) =>
    api.post<{ status: string; error: string | null }, Record<string, never>>(
      `/schedules/${planId}/messages/${messageId}/rerun`, {}),

  sendMessage: (planId: string, messageId: string) =>
    api.post<{ status: string }, Record<string, never>>(
      `/schedules/${planId}/messages/${messageId}/send`, {}),

  messageAudio: (planId: string, messageId: string) =>
    api.getBlob(`/schedules/${planId}/messages/${messageId}/audio`),
};

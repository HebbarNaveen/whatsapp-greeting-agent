export type PlanType = 'BIRTHDAY' | 'ANNIVERSARY' | 'BROADCAST';
export type PlanStatus = 'Draft' | 'Active' | 'Paused';

export type VariableSource =
  | 'FIRST_NAME' | 'FULL_NAME' | 'AUDIO_LINK' | 'PLACE' | 'PLAN_NAME' | 'TODAY'
  | 'AGE' | 'YEARS_MARRIED' | 'FIXED';

export interface TemplateVariable { source: VariableSource; text?: string }

export const VARIABLE_LABELS: Record<VariableSource, string> = {
  FIRST_NAME: 'Recipient first name',
  FULL_NAME: 'Recipient full name',
  AUDIO_LINK: 'Link to the audio',
  PLACE: 'Recipient place',
  PLAN_NAME: 'Plan name',
  TODAY: 'Message date (e.g. 06 Dec 2026)',
  AGE: 'Age (needs date of birth)',
  YEARS_MARRIED: 'Years married (needs anniversary)',
  FIXED: 'Fixed text I type',
};

export const DEFAULT_VARIABLES: TemplateVariable[] = [
  { source: 'FIRST_NAME' }, { source: 'AUDIO_LINK' },
];

export interface SchedulePlan {
  id: string;
  name: string;
  planType: PlanType;
  messageText: string;
  sendTime: string;
  timezone: string;
  broadcastDate: string | null;
  voiceMode: VoiceMode;
  stockVoice: string;
  speechLanguage: string | null;
  templateName: string | null;
  templateLanguage: string | null;
  templateVariables: TemplateVariable[] | null;
  status: PlanStatus;
  voiceSample: {
    fileName: string | null; consentAtUtc: string | null; language: string;
  } | null;
  createdAtUtc: string;
  createdBy: string | null;
}

export interface PlanTarget {
  type: 'RECIPIENT' | 'GROUP';
  id: string;
  label: string;
}

export interface SchedulePlanDetail extends SchedulePlan {
  targets: PlanTarget[];
}

export interface PlanInput {
  name: string;
  planType: PlanType;
  messageText: string;
  sendTime: string;
  timezone: string;
  broadcastDate: string | null;
  templateName: string | null;
  templateLanguage: string | null;
  templateVariables: TemplateVariable[] | null;
  targets: { type: 'RECIPIENT' | 'GROUP'; id: string }[];
}

export interface ScheduledMessage {
  id: string;
  recipient: string;
  forDate: string;
  text: string;
  status: 'Pending' | 'Generating' | 'AudioReady' | 'Skipped' | 'Failed';
  error: string | null;
  hasAudio: boolean;
  sendStatus: 'Sending' | 'Sent' | 'Failed' | null;
  sentAtUtc: string | null;
  sendError: string | null;
}

export interface RunSummary {
  queued: number;
  generated: number;
  skipped: number;
  failed: number;
  skippedNoConsent: number;
  sent: number;
  sendFailed: number;
  sendNotice: string | null;
}

export type VoiceMode = 'stock' | 'custom';

export interface VoiceOptions {
  languages: { code: string; name: string; hasStockVoices: boolean }[];
  voices: { id: string; name: string; style: string; language: string }[];
}

export interface VoiceSelection {
  mode: VoiceMode;
  voice: string;
  language: string;
}

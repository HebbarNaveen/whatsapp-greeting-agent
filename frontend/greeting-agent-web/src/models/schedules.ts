export type PlanType = 'BIRTHDAY' | 'ANNIVERSARY' | 'BROADCAST';
export type PlanStatus = 'Draft' | 'Active' | 'Paused';

export interface SchedulePlan {
  id: string;
  name: string;
  planType: PlanType;
  messageText: string;
  sendTime: string;
  timezone: string;
  broadcastDate: string | null;
  stockVoice: string;
  status: PlanStatus;
  voiceSample: { fileName: string | null; consentAtUtc: string | null } | null;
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
  stockVoice: string;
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
}

export interface RunSummary {
  queued: number;
  generated: number;
  skipped: number;
  failed: number;
  skippedNoConsent: number;
}

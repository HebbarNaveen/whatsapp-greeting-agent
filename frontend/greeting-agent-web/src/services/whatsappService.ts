import { api } from './api';
import { projectApi } from './projectApi';
import type {
  GlobalWhatsApp, WhatsAppCredentialsInput, WhatsAppMode, WhatsAppSettings,
} from '../models/whatsapp';

type Verified = { displayPhoneNumber: string | null; verifiedName: string | null };

export const whatsappService = {
  // This project's connection
  settings: () => projectApi.get<WhatsAppSettings>('/whatsapp/settings'),
  setMode: (mode: WhatsAppMode) =>
    projectApi.put<{ mode: WhatsAppMode }, { mode: WhatsAppMode }>('/whatsapp/mode', { mode }),
  saveOwn: (input: WhatsAppCredentialsInput) =>
    projectApi.put<Verified, WhatsAppCredentialsInput>('/whatsapp/own', input),
  testOwn: () => projectApi.post<Verified, Record<string, never>>('/whatsapp/own/test', {}),
  removeOwn: () => projectApi.delete<void>('/whatsapp/own'),

  // The shared connection (Super Admin)
  getGlobal: () => api.get<GlobalWhatsApp>('/whatsapp/global'),
  saveGlobal: (input: WhatsAppCredentialsInput) =>
    api.put<Verified, WhatsAppCredentialsInput>('/whatsapp/global', input),
  testGlobal: () => api.post<Verified, Record<string, never>>('/whatsapp/global/test', {}),
  removeGlobal: () => api.delete<void>('/whatsapp/global'),
  setGlobalAvailability: (availableToProjects: boolean) =>
    api.put<{ availableToProjects: boolean }, { availableToProjects: boolean }>(
      '/whatsapp/global/availability', { availableToProjects }),
};

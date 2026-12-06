export type WhatsAppMode = 'GLOBAL' | 'OWN';

export interface WhatsAppConnectionInfo {
  phoneNumberId?: string;
  businessAccountId?: string | null;
  displayPhoneNumber?: string | null;
  verifiedName?: string | null;
  tokenLast4?: string;
  lastVerifiedAtUtc?: string | null;
}

/** A project's WhatsApp settings. */
export interface WhatsAppSettings {
  mode: WhatsAppMode;
  effective: WhatsAppMode | null;
  canEdit: boolean;
  global: WhatsAppConnectionInfo & { configured: boolean; available: boolean };
  own: WhatsAppConnectionInfo | null;
}

/** The global connection, as seen by a Super Admin. */
export interface GlobalWhatsApp extends WhatsAppConnectionInfo {
  configured: boolean;
  availableToProjects: boolean;
}

export interface WhatsAppCredentialsInput {
  phoneNumberId: string;
  businessAccountId: string;
  accessToken: string;
}

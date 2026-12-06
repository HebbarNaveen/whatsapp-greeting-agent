-- WhatsApp template sending: a plan names an approved template; each message
-- gets a private listen link and records its send outcome.
ALTER TABLE SchedulePlans ADD COLUMN TemplateName TEXT NULL;
ALTER TABLE SchedulePlans ADD COLUMN TemplateLanguage TEXT NULL;

ALTER TABLE ScheduledMessages ADD COLUMN ListenToken TEXT NULL;
ALTER TABLE ScheduledMessages ADD COLUMN ListenExpiresAtUtc TEXT NULL;
ALTER TABLE ScheduledMessages ADD COLUMN SendStatus TEXT NULL;
ALTER TABLE ScheduledMessages ADD COLUMN SendAttempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ScheduledMessages ADD COLUMN SentAtUtc TEXT NULL;
ALTER TABLE ScheduledMessages ADD COLUMN WhatsAppMessageId TEXT NULL;
ALTER TABLE ScheduledMessages ADD COLUMN SendError TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS UX_ScheduledMessages_ListenToken
ON ScheduledMessages (ListenToken) WHERE ListenToken IS NOT NULL;

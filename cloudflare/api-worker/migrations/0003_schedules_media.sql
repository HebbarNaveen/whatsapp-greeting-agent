-- Scheduler plans, targets, generated messages and media storage.

-- Media (voice samples, generated audio). Used while R2 is not enabled;
-- data is stored base64-encoded as TEXT (D1 row limit is 2 MB).
CREATE TABLE IF NOT EXISTS MediaObjects (
    Id TEXT PRIMARY KEY,
    OwnerUserId TEXT NOT NULL,
    Kind TEXT NOT NULL CHECK (Kind IN ('voice-sample', 'generated-audio')),
    ContentType TEXT NOT NULL,
    SizeBytes INTEGER NOT NULL,
    DataBase64 TEXT NOT NULL,
    CreatedAtUtc TEXT NOT NULL,
    FOREIGN KEY (OwnerUserId) REFERENCES Users(Id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS IX_MediaObjects_Owner ON MediaObjects (OwnerUserId);

CREATE TABLE IF NOT EXISTS SchedulePlans (
    Id TEXT PRIMARY KEY,
    OwnerUserId TEXT NOT NULL,
    Name TEXT NOT NULL,
    PlanType TEXT NOT NULL CHECK (PlanType IN ('BIRTHDAY', 'BROADCAST')),
    MessageText TEXT NOT NULL,            -- supports {name} and {firstName}
    SendTimeLocal TEXT NOT NULL,          -- HH:MM
    Timezone TEXT NOT NULL,               -- IANA, e.g. Asia/Kolkata
    BroadcastDate TEXT NULL,              -- YYYY-MM-DD (BROADCAST only)
    StockVoice TEXT NOT NULL DEFAULT 'luna',
    Status TEXT NOT NULL DEFAULT 'Draft'
        CHECK (Status IN ('Draft', 'Active', 'Paused')),
    VoiceSampleMediaId TEXT NULL,
    VoiceSampleFileName TEXT NULL,
    VoiceConsentAtUtc TEXT NULL,
    CreatedAtUtc TEXT NOT NULL,
    UpdatedAtUtc TEXT NOT NULL,
    FOREIGN KEY (OwnerUserId) REFERENCES Users(Id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS IX_SchedulePlans_Owner ON SchedulePlans (OwnerUserId);
CREATE INDEX IF NOT EXISTS IX_SchedulePlans_Status ON SchedulePlans (Status);

CREATE TABLE IF NOT EXISTS SchedulePlanTargets (
    PlanId TEXT NOT NULL,
    TargetType TEXT NOT NULL CHECK (TargetType IN ('RECIPIENT', 'GROUP')),
    TargetId TEXT NOT NULL,
    PRIMARY KEY (PlanId, TargetType, TargetId),
    FOREIGN KEY (PlanId) REFERENCES SchedulePlans(Id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ScheduledMessages (
    Id TEXT PRIMARY KEY,
    PlanId TEXT NOT NULL,
    OwnerUserId TEXT NOT NULL,
    RecipientId TEXT NOT NULL,
    ForDate TEXT NOT NULL,                -- YYYY-MM-DD in the plan timezone
    RenderedText TEXT NOT NULL,
    Status TEXT NOT NULL DEFAULT 'Pending'
        CHECK (Status IN ('Pending', 'Generating', 'AudioReady', 'Skipped', 'Failed')),
    Attempts INTEGER NOT NULL DEFAULT 0,
    AudioMediaId TEXT NULL,
    Error TEXT NULL,
    CreatedAtUtc TEXT NOT NULL,
    UpdatedAtUtc TEXT NOT NULL,
    FOREIGN KEY (PlanId) REFERENCES SchedulePlans(Id) ON DELETE CASCADE,
    FOREIGN KEY (RecipientId) REFERENCES Recipients(Id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS UX_ScheduledMessages_Plan_Recipient_Date
ON ScheduledMessages (PlanId, RecipientId, ForDate);
CREATE INDEX IF NOT EXISTS IX_ScheduledMessages_Status ON ScheduledMessages (Status);

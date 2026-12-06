-- Allow ANNIVERSARY plans. SQLite cannot alter a CHECK constraint, so the plan
-- tables are rebuilt. Child rows are copied aside first because dropping the
-- parent would otherwise cascade-delete them.

CREATE TABLE _bk_plans AS SELECT * FROM SchedulePlans;
CREATE TABLE _bk_targets AS SELECT * FROM SchedulePlanTargets;
CREATE TABLE _bk_messages AS SELECT * FROM ScheduledMessages;

DROP TABLE ScheduledMessages;
DROP TABLE SchedulePlanTargets;
DROP TABLE SchedulePlans;

CREATE TABLE SchedulePlans (
    Id TEXT PRIMARY KEY,
    OwnerUserId TEXT NOT NULL,
    Name TEXT NOT NULL,
    PlanType TEXT NOT NULL CHECK (PlanType IN ('BIRTHDAY', 'ANNIVERSARY', 'BROADCAST')),
    MessageText TEXT NOT NULL,
    SendTimeLocal TEXT NOT NULL,
    Timezone TEXT NOT NULL,
    BroadcastDate TEXT NULL,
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

CREATE TABLE SchedulePlanTargets (
    PlanId TEXT NOT NULL,
    TargetType TEXT NOT NULL CHECK (TargetType IN ('RECIPIENT', 'GROUP')),
    TargetId TEXT NOT NULL,
    PRIMARY KEY (PlanId, TargetType, TargetId),
    FOREIGN KEY (PlanId) REFERENCES SchedulePlans(Id) ON DELETE CASCADE
);

CREATE TABLE ScheduledMessages (
    Id TEXT PRIMARY KEY,
    PlanId TEXT NOT NULL,
    OwnerUserId TEXT NOT NULL,
    RecipientId TEXT NOT NULL,
    ForDate TEXT NOT NULL,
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

INSERT INTO SchedulePlans SELECT * FROM _bk_plans;
INSERT INTO SchedulePlanTargets SELECT * FROM _bk_targets;
INSERT INTO ScheduledMessages SELECT * FROM _bk_messages;

DROP TABLE _bk_messages;
DROP TABLE _bk_targets;
DROP TABLE _bk_plans;

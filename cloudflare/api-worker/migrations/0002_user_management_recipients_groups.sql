-- User management (admin-created accounts), recipients and groups.

ALTER TABLE Users ADD COLUMN CreatedByUserId TEXT NULL;
ALTER TABLE Users ADD COLUMN MustChangePassword INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS IX_Users_CreatedByUserId ON Users (CreatedByUserId);

INSERT OR IGNORE INTO Roles (Id, Name, NameNormalized, Description, CreatedAtUtc)
VALUES ('role-admin', 'Admin', 'ADMIN',
        'Can add users and manage own recipients and schedules',
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- Recipients: people who receive messages. They never log in.
CREATE TABLE IF NOT EXISTS Recipients (
    Id TEXT PRIMARY KEY,
    OwnerUserId TEXT NOT NULL,
    Name TEXT NOT NULL,
    Email TEXT NULL,
    MobileE164 TEXT NOT NULL,
    DateOfBirth TEXT NULL,            -- YYYY-MM-DD
    PreferredLanguage TEXT NOT NULL DEFAULT 'en',
    OptInConfirmedAtUtc TEXT NULL,    -- owner confirmed consent
    OptedOutAtUtc TEXT NULL,
    CreatedAtUtc TEXT NOT NULL,
    UpdatedAtUtc TEXT NOT NULL,
    FOREIGN KEY (OwnerUserId) REFERENCES Users(Id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS UX_Recipients_Owner_Mobile
ON Recipients (OwnerUserId, MobileE164);

CREATE TABLE IF NOT EXISTS RecipientGroups (
    Id TEXT PRIMARY KEY,
    OwnerUserId TEXT NOT NULL,
    Name TEXT NOT NULL,
    NameNormalized TEXT NOT NULL,
    CreatedAtUtc TEXT NOT NULL,
    FOREIGN KEY (OwnerUserId) REFERENCES Users(Id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS UX_RecipientGroups_Owner_Name
ON RecipientGroups (OwnerUserId, NameNormalized);

CREATE TABLE IF NOT EXISTS RecipientGroupMembers (
    GroupId TEXT NOT NULL,
    RecipientId TEXT NOT NULL,
    AddedAtUtc TEXT NOT NULL,
    PRIMARY KEY (GroupId, RecipientId),
    FOREIGN KEY (GroupId) REFERENCES RecipientGroups(Id) ON DELETE CASCADE,
    FOREIGN KEY (RecipientId) REFERENCES Recipients(Id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS IX_GroupMembers_RecipientId
ON RecipientGroupMembers (RecipientId);

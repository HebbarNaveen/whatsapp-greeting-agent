-- WhatsApp connection settings: one optional GLOBAL connection (configured by a
-- SuperAdmin) and one optional personal connection per user. Access tokens are
-- stored encrypted (AES-GCM, key held as a Worker secret).

CREATE TABLE IF NOT EXISTS AppSettings (
    Key TEXT PRIMARY KEY,
    Value TEXT NOT NULL,
    UpdatedAtUtc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS WhatsAppConnections (
    Id TEXT PRIMARY KEY,
    Scope TEXT NOT NULL CHECK (Scope IN ('GLOBAL', 'USER')),
    OwnerUserId TEXT NULL,
    PhoneNumberId TEXT NOT NULL,
    BusinessAccountId TEXT NULL,
    DisplayPhoneNumber TEXT NULL,
    VerifiedName TEXT NULL,
    EncryptedToken TEXT NOT NULL,
    TokenLast4 TEXT NOT NULL,
    LastVerifiedAtUtc TEXT NULL,
    CreatedAtUtc TEXT NOT NULL,
    UpdatedAtUtc TEXT NOT NULL,
    CHECK ((Scope = 'GLOBAL' AND OwnerUserId IS NULL)
        OR (Scope = 'USER' AND OwnerUserId IS NOT NULL)),
    FOREIGN KEY (OwnerUserId) REFERENCES Users(Id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS UX_WhatsAppConnections_Global
ON WhatsAppConnections (Scope) WHERE Scope = 'GLOBAL';
CREATE UNIQUE INDEX IF NOT EXISTS UX_WhatsAppConnections_Owner
ON WhatsAppConnections (OwnerUserId) WHERE Scope = 'USER';

CREATE TABLE IF NOT EXISTS UserWhatsAppPreferences (
    UserId TEXT PRIMARY KEY,
    Mode TEXT NOT NULL CHECK (Mode IN ('GLOBAL', 'OWN')),
    UpdatedAtUtc TEXT NOT NULL,
    FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
);

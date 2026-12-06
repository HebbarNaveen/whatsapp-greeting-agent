
-- WhatsApp Greeting Agent
-- Migration 0001: Authentication schema

PRAGMA foreign_keys = ON;

-- 1. Users
CREATE TABLE IF NOT EXISTS Users (
    Id TEXT PRIMARY KEY,
    Email TEXT NOT NULL,
    EmailNormalized TEXT NOT NULL,
    DisplayName TEXT NOT NULL,
    PasswordHash TEXT NOT NULL,
    IsActive INTEGER NOT NULL DEFAULT 1
        CHECK (IsActive IN (0, 1)),
    EmailVerified INTEGER NOT NULL DEFAULT 0
        CHECK (EmailVerified IN (0, 1)),
    FailedLoginAttempts INTEGER NOT NULL DEFAULT 0,
    LockoutEndUtc TEXT NULL,
    LastLoginAtUtc TEXT NULL,
    CreatedAtUtc TEXT NOT NULL,
    UpdatedAtUtc TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS UX_Users_EmailNormalized
ON Users (EmailNormalized);


-- 2. Roles
CREATE TABLE IF NOT EXISTS Roles (
    Id TEXT PRIMARY KEY,
    Name TEXT NOT NULL,
    NameNormalized TEXT NOT NULL UNIQUE,
    Description TEXT NULL,
    CreatedAtUtc TEXT NOT NULL
);


-- 3. User-to-role assignments
CREATE TABLE IF NOT EXISTS UserRoles (
    UserId TEXT NOT NULL,
    RoleId TEXT NOT NULL,
    AssignedAtUtc TEXT NOT NULL,

    PRIMARY KEY (UserId, RoleId),

    FOREIGN KEY (UserId)
        REFERENCES Users(Id) ON DELETE CASCADE,

    FOREIGN KEY (RoleId)
        REFERENCES Roles(Id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS IX_UserRoles_RoleId
ON UserRoles (RoleId);


-- 4. Invitations
CREATE TABLE IF NOT EXISTS Invitations (
    Id TEXT PRIMARY KEY,
    Email TEXT NOT NULL,
    EmailNormalized TEXT NOT NULL,
    RoleId TEXT NOT NULL,
    TokenHash TEXT NOT NULL UNIQUE,
    InvitedByUserId TEXT NULL,
    ExpiresAtUtc TEXT NOT NULL,
    AcceptedAtUtc TEXT NULL,
    RevokedAtUtc TEXT NULL,
    CreatedAtUtc TEXT NOT NULL,

    FOREIGN KEY (RoleId)
        REFERENCES Roles(Id),

    FOREIGN KEY (InvitedByUserId)
        REFERENCES Users(Id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS IX_Invitations_EmailNormalized
ON Invitations (EmailNormalized);


-- 5. Refresh tokens
CREATE TABLE IF NOT EXISTS RefreshTokens (
    Id TEXT PRIMARY KEY,
    UserId TEXT NOT NULL,
    TokenHash TEXT NOT NULL UNIQUE,
    ExpiresAtUtc TEXT NOT NULL,
    CreatedAtUtc TEXT NOT NULL,
    RevokedAtUtc TEXT NULL,
    ReplacedByTokenId TEXT NULL,

    FOREIGN KEY (UserId)
        REFERENCES Users(Id) ON DELETE CASCADE,

    FOREIGN KEY (ReplacedByTokenId)
        REFERENCES RefreshTokens(Id)
);

CREATE INDEX IF NOT EXISTS IX_RefreshTokens_UserId
ON RefreshTokens (UserId);


-- 6. Audit logs
CREATE TABLE IF NOT EXISTS AuditLogs (
    Id TEXT PRIMARY KEY,
    ActorUserId TEXT NULL,
    Action TEXT NOT NULL,
    EntityType TEXT NULL,
    EntityId TEXT NULL,
    DetailsJson TEXT NULL,
    IpAddress TEXT NULL,
    UserAgent TEXT NULL,
    CreatedAtUtc TEXT NOT NULL,

    FOREIGN KEY (ActorUserId)
        REFERENCES Users(Id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS IX_AuditLogs_ActorUserId
ON AuditLogs (ActorUserId);

CREATE INDEX IF NOT EXISTS IX_AuditLogs_CreatedAtUtc
ON AuditLogs (CreatedAtUtc);


-- 7. Seed initial application roles
INSERT OR IGNORE INTO Roles
    (Id, Name, NameNormalized, Description, CreatedAtUtc)
VALUES
    (
        'role-super-admin',
        'SuperAdmin',
        'SUPERADMIN',
        'Full application administration',
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    ),
    (
        'role-user',
        'User',
        'USER',
        'Standard application user',
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    );

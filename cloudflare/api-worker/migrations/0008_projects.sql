-- Projects: isolated workspaces. Recipients, groups and plans belong to one
-- project; users get a per-project role (ADMIN = manage, USER = read-only).
-- Only SuperAdmin is an account-wide role; it can manage every project.

CREATE TABLE IF NOT EXISTS Projects (
    Id TEXT PRIMARY KEY,
    Name TEXT NOT NULL,
    NameNormalized TEXT NOT NULL UNIQUE,
    Description TEXT NULL,
    IsActive INTEGER NOT NULL DEFAULT 1,
    CreatedByUserId TEXT NOT NULL,
    CreatedAtUtc TEXT NOT NULL,
    UpdatedAtUtc TEXT NOT NULL,
    FOREIGN KEY (CreatedByUserId) REFERENCES Users(Id)
);

CREATE TABLE IF NOT EXISTS ProjectMembers (
    ProjectId TEXT NOT NULL,
    UserId TEXT NOT NULL,
    Role TEXT NOT NULL CHECK (Role IN ('ADMIN', 'USER')),
    AddedByUserId TEXT NULL,
    AddedAtUtc TEXT NOT NULL,
    PRIMARY KEY (ProjectId, UserId),
    FOREIGN KEY (ProjectId) REFERENCES Projects(Id) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS IX_ProjectMembers_User ON ProjectMembers (UserId);

ALTER TABLE Recipients ADD COLUMN ProjectId TEXT REFERENCES Projects(Id);
ALTER TABLE RecipientGroups ADD COLUMN ProjectId TEXT REFERENCES Projects(Id);
ALTER TABLE SchedulePlans ADD COLUMN ProjectId TEXT REFERENCES Projects(Id);

-- Existing data moves into a "Default" project created by the first SuperAdmin.
INSERT INTO Projects (Id, Name, NameNormalized, Description, IsActive,
                      CreatedByUserId, CreatedAtUtc, UpdatedAtUtc)
SELECT '00000000-0000-4000-8000-000000000001', 'Default', 'default',
       'Created automatically from existing data', 1, ur.UserId,
       strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM UserRoles ur WHERE ur.RoleId = 'role-super-admin'
ORDER BY ur.AssignedAtUtc LIMIT 1;

UPDATE Recipients SET ProjectId = '00000000-0000-4000-8000-000000000001' WHERE ProjectId IS NULL;
UPDATE RecipientGroups SET ProjectId = '00000000-0000-4000-8000-000000000001' WHERE ProjectId IS NULL;
UPDATE SchedulePlans SET ProjectId = '00000000-0000-4000-8000-000000000001' WHERE ProjectId IS NULL;

-- Former global Admins / Users become members of Default with the same role.
INSERT OR IGNORE INTO ProjectMembers (ProjectId, UserId, Role, AddedByUserId, AddedAtUtc)
SELECT '00000000-0000-4000-8000-000000000001', ur.UserId,
       CASE ur.RoleId WHEN 'role-admin' THEN 'ADMIN' ELSE 'USER' END,
       (SELECT CreatedByUserId FROM Projects WHERE Id = '00000000-0000-4000-8000-000000000001'),
       strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM UserRoles ur WHERE ur.RoleId IN ('role-admin', 'role-user')
  AND EXISTS (SELECT 1 FROM Projects WHERE Id = '00000000-0000-4000-8000-000000000001');

-- The account-wide Admin role is retired: those accounts become plain Users.
INSERT OR IGNORE INTO UserRoles (UserId, RoleId, AssignedAtUtc)
SELECT UserId, 'role-user', strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM UserRoles WHERE RoleId = 'role-admin';
DELETE FROM UserRoles WHERE RoleId = 'role-admin';

-- Uniqueness is per project.
DROP INDEX IF EXISTS UX_Recipients_Mobile;
DROP INDEX IF EXISTS UX_RecipientGroups_Name;
CREATE UNIQUE INDEX IF NOT EXISTS UX_Recipients_Project_Mobile ON Recipients (ProjectId, MobileE164);
CREATE UNIQUE INDEX IF NOT EXISTS UX_RecipientGroups_Project_Name ON RecipientGroups (ProjectId, NameNormalized);
CREATE INDEX IF NOT EXISTS IX_SchedulePlans_Project ON SchedulePlans (ProjectId);

-- WhatsApp connections are per project (the table was empty); the global
-- connection and its availability switch are unchanged.
DROP TABLE IF EXISTS UserWhatsAppPreferences;
DROP TABLE IF EXISTS WhatsAppConnections;

CREATE TABLE WhatsAppConnections (
    Id TEXT PRIMARY KEY,
    Scope TEXT NOT NULL CHECK (Scope IN ('GLOBAL', 'PROJECT')),
    ProjectId TEXT NULL,
    PhoneNumberId TEXT NOT NULL,
    BusinessAccountId TEXT NULL,
    DisplayPhoneNumber TEXT NULL,
    VerifiedName TEXT NULL,
    EncryptedToken TEXT NOT NULL,
    TokenLast4 TEXT NOT NULL,
    LastVerifiedAtUtc TEXT NULL,
    CreatedAtUtc TEXT NOT NULL,
    UpdatedAtUtc TEXT NOT NULL,
    CHECK ((Scope = 'GLOBAL' AND ProjectId IS NULL)
        OR (Scope = 'PROJECT' AND ProjectId IS NOT NULL)),
    FOREIGN KEY (ProjectId) REFERENCES Projects(Id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX UX_WhatsAppConnections_Global
ON WhatsAppConnections (Scope) WHERE Scope = 'GLOBAL';
CREATE UNIQUE INDEX UX_WhatsAppConnections_Project
ON WhatsAppConnections (ProjectId) WHERE Scope = 'PROJECT';

CREATE TABLE ProjectWhatsAppSettings (
    ProjectId TEXT PRIMARY KEY,
    Mode TEXT NOT NULL CHECK (Mode IN ('GLOBAL', 'OWN')),
    UpdatedAtUtc TEXT NOT NULL,
    FOREIGN KEY (ProjectId) REFERENCES Projects(Id) ON DELETE CASCADE
);

-- Data is now shared by all admins of the organisation, so mobile numbers and
-- group names must be unique organisation-wide rather than per creator.
-- OwnerUserId stays on each row as "created by".
DROP INDEX IF EXISTS UX_Recipients_Owner_Mobile;
DROP INDEX IF EXISTS UX_RecipientGroups_Owner_Name;
CREATE UNIQUE INDEX IF NOT EXISTS UX_Recipients_Mobile ON Recipients (MobileE164);
CREATE UNIQUE INDEX IF NOT EXISTS UX_RecipientGroups_Name ON RecipientGroups (NameNormalized);

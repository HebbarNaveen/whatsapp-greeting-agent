-- Extra recipient profile details. Age is derived from DateOfBirth.
ALTER TABLE Recipients ADD COLUMN Gender TEXT NULL;           -- male | female | other
ALTER TABLE Recipients ADD COLUMN Place TEXT NULL;
ALTER TABLE Recipients ADD COLUMN AnniversaryDate TEXT NULL;  -- YYYY-MM-DD

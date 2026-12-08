-- Voice is now chosen when opening a plan: stock voice or custom (cloned) voice.
ALTER TABLE SchedulePlans ADD COLUMN VoiceMode TEXT NOT NULL DEFAULT 'stock';
ALTER TABLE SchedulePlans ADD COLUMN SpeechLanguage TEXT NULL;

-- Plans that already had a sample were being spoken with the cloned voice.
UPDATE SchedulePlans SET VoiceMode = 'custom' WHERE VoiceSampleMediaId IS NOT NULL;

-- Drop references to retired voices (Aura names and short Bulbul v3 names).
UPDATE SchedulePlans SET StockVoice = 'shubh_enhi_ads'
WHERE StockVoice NOT LIKE '%\_%' ESCAPE '\';

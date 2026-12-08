-- Language of the recorded voice sample (our language code, e.g. 'hi').
ALTER TABLE SchedulePlans ADD COLUMN VoiceSampleLanguage TEXT NULL;

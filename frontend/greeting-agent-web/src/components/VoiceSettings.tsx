import { useEffect, useMemo, useRef, useState } from 'react';

import {
  Alert, Box, Button, Checkbox, Chip, FormControlLabel, MenuItem, Paper, Radio,
  RadioGroup, Stack, TextField, Typography,
} from '@mui/material';

import { scheduleService } from '../services/scheduleService';
import type { SchedulePlanDetail, VoiceMode, VoiceOptions } from '../models/schedules';

interface Props {
  plan: SchedulePlanDetail;
  readOnly: boolean;
  /** Plays a preview/sample blob in the dialog's audio player. */
  onAudio: (blob: Blob) => void;
  onChanged: () => Promise<void> | void;
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function VoiceSettings({
  plan, readOnly, onAudio, onChanged, onError, onNotice,
}: Props) {
  const [options, setOptions] = useState<VoiceOptions | null>(null);
  const [mode, setMode] = useState<VoiceMode>(plan.voiceMode);
  const [language, setLanguage] = useState(plan.speechLanguage ?? 'hi-en');
  const [voice, setVoice] = useState(plan.stockVoice);
  const [sampleLanguage, setSampleLanguage] = useState('en');
  const [consent, setConsent] = useState(false);
  const [previewName, setPreviewName] = useState('Asha');
  const [busy, setBusy] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    scheduleService.voiceOptions().then(setOptions)
      .catch(() => onError('Could not load the voice list.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const languageName = (code: string) =>
    options?.languages.find(l => l.code === code)?.name ?? code;

  const stockLanguages = options?.languages.filter(l => l.hasStockVoices) ?? [];
  const voices = useMemo(
    () => options?.voices.filter(v => v.language === language) ?? [], [options, language]);

  const firstVoice = (code: string) => options?.voices.find(v => v.language === code)?.id;

  const changeLanguage = (code: string) => {
    setLanguage(code);
    if (mode === 'stock') setVoice(firstVoice(code) ?? voice);
  };

  const changeMode = (next: VoiceMode) => {
    setMode(next);
    // Stock voices exist only for some languages: fall back to a valid pair.
    if (next === 'stock' && !stockLanguages.some(l => l.code === language)) {
      setLanguage('hi-en');
      setVoice(firstVoice('hi-en') ?? voice);
    } else if (next === 'stock' && !voices.some(v => v.id === voice)) {
      setVoice(firstVoice(language) ?? voice);
    }
  };

  const selection = { mode, voice, language };
  const saved = plan.voiceMode === mode && plan.speechLanguage === language
    && (mode === 'custom' || plan.stockVoice === voice);
  const needsSample = mode === 'custom' && !plan.voiceSample;

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key); onError(null); onNotice(null);
    try { await action(); }
    catch (err) { onError(err instanceof Error ? err.message : 'Request failed.'); }
    finally { setBusy(null); }
  };

  const languageChoices = mode === 'stock' ? stockLanguages : options?.languages ?? [];

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Voice and language</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Choose how this plan’s messages are spoken. Powered by Sarvam Bulbul v4 Flash.
      </Typography>

      <RadioGroup value={mode} onChange={e => changeMode(e.target.value as VoiceMode)}>
        <FormControlLabel value="stock" disabled={readOnly} control={<Radio />}
          label={`Stock voice (${options?.voices.length ?? '…'} voices offered)`} />
        <FormControlLabel value="custom" disabled={readOnly} control={<Radio />}
          label="Custom voice (clone from my own sample)" />
      </RadioGroup>

      <Stack spacing={2} sx={{ mt: 2 }}>
        <TextField select size="small" label="Language of the messages" value={language}
          disabled={readOnly || !options} sx={{ maxWidth: 320 }}
          onChange={e => changeLanguage(e.target.value)}
          helperText={mode === 'stock'
            ? 'Languages with stock voices. Use a custom voice for Malayalam or Odia.'
            : 'The language the message text is written in.'}>
          {languageChoices.map(l => <MenuItem key={l.code} value={l.code}>{l.name}</MenuItem>)}
        </TextField>

        {mode === 'stock' && (
          <TextField select size="small" label={`Voice (${voices.length} for ${languageName(language)})`}
            value={voices.some(v => v.id === voice) ? voice : ''} disabled={readOnly}
            sx={{ maxWidth: 420 }} onChange={e => setVoice(e.target.value)}>
            {voices.map(v => (
              <MenuItem key={v.id} value={v.id}>
                {v.name} — {capitalise(v.style)}
              </MenuItem>
            ))}
          </TextField>
        )}

        {mode === 'custom' && (
          <Box>
            {plan.voiceSample ? (
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                <Chip label={`Sample: ${plan.voiceSample.fileName ?? 'uploaded'} (${languageName(plan.voiceSample.language)})`} />
                <Button size="small" onClick={() => void run('sample', async () =>
                  onAudio(await scheduleService.voiceSample(plan.id)))}>
                  Play sample
                </Button>
                {!readOnly && (
                  <Button size="small" color="error" onClick={() => void run('delete-sample', async () => {
                    await scheduleService.deleteVoiceSample(plan.id);
                    changeMode('stock');
                    await onChanged();
                  })}>
                    Remove sample
                  </Button>
                )}
              </Stack>
            ) : readOnly ? (
              <Typography variant="body2" color="text.secondary">No sample uploaded.</Typography>
            ) : (
              <Stack spacing={1}>
                <TextField select size="small" label="Language spoken in the sample"
                  value={sampleLanguage} sx={{ maxWidth: 320 }}
                  onChange={e => setSampleLanguage(e.target.value)}>
                  {options?.languages.map(l => <MenuItem key={l.code} value={l.code}>{l.name}</MenuItem>)}
                </TextField>
                <FormControlLabel
                  control={<Checkbox checked={consent} onChange={e => setConsent(e.target.checked)} />}
                  label="I have the right to use this voice and the speaker has consented." />
                <Box>
                  <Button variant="outlined" disabled={!consent || busy !== null}
                    onClick={() => fileInput.current?.click()}>
                    Upload voice sample — WAV/MP3, 10–15 s, max 1 MB
                  </Button>
                  <input ref={fileInput} hidden type="file" accept="audio/*"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void run('upload', async () => {
                        const res = await scheduleService.uploadVoiceSample(plan.id, file, sampleLanguage);
                        onNotice(`Voice sample saved. ${res.warning ?? ''} Preview it, then save the voice settings.`.replace('  ', ' '));
                        await onChanged();
                      });
                    }} />
                </Box>
              </Stack>
            )}
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
              Messages up to 1,000 characters are spoken in the cloned voice; longer ones use a stock voice.
            </Typography>
          </Box>
        )}

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: 'center' }}>
          <TextField size="small" label="Preview with name" value={previewName}
            onChange={e => setPreviewName(e.target.value)} sx={{ width: 200 }} />
          <Button variant="outlined" disabled={busy !== null || needsSample || (mode === 'stock' && !voice)}
            onClick={() => void run('preview', async () =>
              onAudio(await scheduleService.preview(plan.id, { sampleName: previewName, ...selection })))}>
            {busy === 'preview' ? 'Generating…' : 'Preview voice'}
          </Button>
          {!readOnly && (
            <Button variant="contained" disabled={busy !== null || saved || needsSample}
              onClick={() => void run('save', async () => {
                await scheduleService.saveVoiceSettings(plan.id, selection);
                onNotice('Voice settings saved.');
                await onChanged();
              })}>
              {saved ? 'Saved' : 'Save voice settings'}
            </Button>
          )}
        </Stack>

        {!plan.speechLanguage && !readOnly && (
          <Alert severity="warning">
            No language is saved for this plan yet, so each recipient’s own language is used.
            Choose a language and save to fix it.
          </Alert>
        )}
      </Stack>
    </Paper>
  );
}

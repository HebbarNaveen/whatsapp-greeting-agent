import { useCallback, useEffect, useRef, useState } from 'react';

import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent,
  DialogTitle, FormControlLabel, Paper, Stack, Table, TableBody, TableCell,
  MenuItem, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';

import { LANGUAGES, languageLabel } from '../models/languages';
import { scheduleService } from '../services/scheduleService';
import type {
  RunSummary, ScheduledMessage, SchedulePlanDetail,
} from '../models/schedules';

// Languages Sarvam can transcribe/speak.
const SAMPLE_LANGUAGES = ['en', 'hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'];

interface Props {
  planId: string | null;
  readOnly?: boolean;
  onClose: () => void;
  onChanged: () => void;
}

export default function PlanDetail({ planId, readOnly = false, onClose, onChanged }: Props) {
  const [plan, setPlan] = useState<SchedulePlanDetail | null>(null);
  const [messages, setMessages] = useState<ScheduledMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [sampleLanguage, setSampleLanguage] = useState('en');
  const [sampleName, setSampleName] = useState('Asha');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const fail = (err: unknown, fallback: string) =>
    setError(err instanceof Error ? err.message : fallback);

  const load = useCallback(async () => {
    if (!planId) return;
    try {
      const [p, m] = await Promise.all([
        scheduleService.get(planId), scheduleService.messages(planId),
      ]);
      setPlan(p);
      setMessages(m.messages);
    } catch (err) {
      fail(err, 'Unable to load plan.');
    }
  }, [planId]);

  useEffect(() => {
    setPlan(null); setMessages([]); setError(null); setNotice(null);
    setAudioUrl(null); setConsent(false);
    void load();
  }, [load]);

  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);

  const play = (blob: Blob) => setAudioUrl(prev => {
    if (prev) URL.revokeObjectURL(prev);
    return URL.createObjectURL(blob);
  });

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key); setError(null); setNotice(null);
    try { await action(); } catch (err) { fail(err, 'Request failed.'); }
    finally { setBusy(null); }
  };

  const handleUpload = (file: File) => run('upload', async () => {
    await scheduleService.uploadVoiceSample(planId!, file, sampleLanguage);
    setNotice('Voice sample saved. Messages will now be spoken in this voice.');
    await load(); onChanged();
  });

  const describe = (s: RunSummary) =>
    `${s.queued} queued, ${s.generated} audio generated, ${s.skipped} skipped, ` +
    `${s.failed} failed${s.skippedNoConsent ? `, ${s.skippedNoConsent} skipped (no opt-in)` : ''}` +
    `${plan?.templateName ? `; WhatsApp: ${s.sent} sent, ${s.sendFailed} failed` : ''}.` +
    `${s.sendNotice ? ` ${s.sendNotice}` : ''}`;

  return (
    <Dialog open={planId !== null} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{plan?.name ?? 'Schedule plan'}</DialogTitle>
      <DialogContent>
        <Stack spacing={3} sx={{ mt: 1 }}>
          {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
          {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}

          {plan && (
            <Box>
              <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
                <Chip size="small" label={plan.planType === 'BIRTHDAY' ? 'Birthday' : plan.planType === 'ANNIVERSARY' ? 'Anniversary' : `Broadcast ${plan.broadcastDate}`} />
                <Chip size="small" label={`${plan.sendTime} ${plan.timezone}`} />
                <Chip size="small" label={`Voice: ${plan.stockVoice}`} />
                <Chip size="small" variant="outlined" color={plan.templateName ? 'success' : 'default'}
                  label={plan.templateName
                    ? `WhatsApp template: ${plan.templateName} (${plan.templateLanguage ?? 'en'})`
                    : 'Audio only (no WhatsApp template)'} />
              </Stack>
              <Typography variant="body2" sx={{ fontStyle: 'italic' }}>“{plan.messageText}”</Typography>
              <Typography variant="caption" color="text.secondary">
                To: {plan.targets.map(t => t.label).join(', ') || 'nobody yet'}
              </Typography>
            </Box>
          )}

          {/* Voice */}
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Voice</Typography>
            <Alert severity={plan?.voiceSample ? 'success' : 'info'} sx={{ my: 1 }}>
              {plan?.voiceSample ? (
                <>
                  <b>Cloned voice active.</b> Messages up to 1,000 characters are spoken in the
                  voice from your sample (“{plan.voiceSample.fileName}”); longer messages use the
                  stock voice (“{plan.stockVoice}”). Use a clear, single-speaker clip of about
                  10–15 seconds. Removing the sample reverts to the stock voice.
                </>
              ) : (
                <>
                  Messages are spoken in the stock voice (“{plan?.stockVoice ?? 'shubh_enhi_ads'}”).
                  Upload a voice sample (with consent) to have them spoken in that voice instead.
                </>
              )}
            </Alert>

            {!readOnly && (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: 'center' }}>
                <TextField size="small" label="Preview with name" value={sampleName}
                  onChange={e => setSampleName(e.target.value)} />
                <Button variant="outlined" disabled={busy !== null || !plan}
                  onClick={() => void run('preview', async () => {
                    play(await scheduleService.preview(planId!, sampleName));
                  })}>
                  {busy === 'preview' ? 'Generating…' : 'Preview voice'}
                </Button>
              </Stack>
            )}

            <Box sx={{ mt: 2 }}>
              {plan?.voiceSample ? (
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Chip label={`Sample: ${plan.voiceSample.fileName ?? 'uploaded'} (${languageLabel(plan.voiceSample.language)})`} />
                  <Button size="small" onClick={() => void run('sample', async () =>
                    play(await scheduleService.voiceSample(planId!)))}>
                    Play sample
                  </Button>
                  {!readOnly && (
                    <Button size="small" color="error" onClick={() => void run('delete-sample', async () => {
                      await scheduleService.deleteVoiceSample(planId!);
                      await load(); onChanged();
                    })}>
                      Remove
                    </Button>
                  )}
                </Stack>
              ) : readOnly ? null : (
                <Stack spacing={1}>
                  <FormControlLabel
                    control={<Checkbox checked={consent} onChange={e => setConsent(e.target.checked)} />}
                    label="I have the right to use this voice and the speaker has consented." />
                  <TextField select size="small" label="Language spoken in the sample"
                    value={sampleLanguage} sx={{ maxWidth: 280 }}
                    onChange={e => setSampleLanguage(e.target.value)}>
                    {LANGUAGES.filter(l => SAMPLE_LANGUAGES.includes(l.code)).map(l => (
                      <MenuItem key={l.code} value={l.code}>{l.name}</MenuItem>
                    ))}
                  </TextField>
                  <Box>
                    <Button variant="outlined" disabled={!consent || busy !== null}
                      onClick={() => fileInput.current?.click()}>
                      Upload a voice sample — WAV/MP3 recommended, 10–15 s, max 1 MB
                    </Button>
                    <input ref={fileInput} hidden type="file" accept="audio/*"
                      onChange={e => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void handleUpload(file);
                      }} />
                  </Box>
                </Stack>
              )}
            </Box>

            {audioUrl && <Box component="audio" controls autoPlay src={audioUrl} sx={{ mt: 2, width: '100%' }} />}
          </Paper>

          {/* Generated messages */}
          <Box>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Generated messages</Typography>
              <Stack direction="row" spacing={1}>
                <Button size="small" onClick={() => void load()}>Refresh</Button>
                {!readOnly && (
                  <Button size="small" variant="outlined"
                    disabled={busy !== null || plan?.status !== 'Active'}
                    onClick={() => void run('run', async () => {
                      setNotice(describe(await scheduleService.runNow(planId!)));
                      await load();
                    })}>
                    {busy === 'run' ? 'Running…' : 'Run now'}
                  </Button>
                )}
              </Stack>
            </Stack>
            <Typography variant="caption" color="text.secondary">
              Audio is generated automatically when a message is due. If the plan has a
              WhatsApp template, the message is then sent with a private link to the audio
              (valid 30 days); otherwise it stops at “Audio ready”. “Run now” processes today’s
              due messages immediately and <b>sends them for real</b> (plan must be Active).
            </Typography>

            <TableContainer component={Paper} variant="outlined" sx={{ mt: 1 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Recipient</TableCell>
                    <TableCell>Date</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {messages.length === 0 && (
                    <TableRow><TableCell colSpan={4} align="center">Nothing generated yet.</TableCell></TableRow>
                  )}
                  {messages.map(m => (
                    <TableRow key={m.id}>
                      <TableCell>
                        {m.recipient}
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {m.text}
                        </Typography>
                      </TableCell>
                      <TableCell>{m.forDate}</TableCell>
                      <TableCell>
                        <Chip size="small" label={m.status === 'AudioReady' ? 'Audio ready' : m.status}
                          color={m.status === 'AudioReady' ? 'success' : m.status === 'Failed' ? 'error' : 'default'} />
                        {m.sendStatus && (
                          <Chip size="small" sx={{ ml: 0.5 }}
                            label={m.sendStatus === 'Sent' ? 'Sent' : m.sendStatus === 'Sending' ? 'Sending…' : 'Send failed'}
                            color={m.sendStatus === 'Sent' ? 'success' : m.sendStatus === 'Failed' ? 'error' : 'default'} />
                        )}
                        {m.sendError && (
                          <Typography variant="caption" color="error" sx={{ display: 'block' }}>
                            {m.sendError}
                          </Typography>
                        )}
                        {m.error && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            {m.error}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        {!readOnly && (
                          <Button size="small" disabled={busy !== null || m.status === 'Generating'}
                            onClick={() => void run(`rerun-${m.id}`, async () => {
                              const r = await scheduleService.rerunMessage(planId!, m.id);
                              setNotice(r.status === 'AudioReady'
                                ? `Audio regenerated for ${m.recipient}.`
                                : `Rerun for ${m.recipient}: ${r.status}${r.error ? ` (${r.error})` : ''}.`);
                              await load();
                            })}>
                            {busy === `rerun-${m.id}` ? 'Rerunning…' : 'Rerun'}
                          </Button>
                        )}
                        {!readOnly && plan?.templateName && m.status === 'AudioReady' && m.sendStatus !== 'Sent' && (
                          <Button size="small" disabled={busy !== null}
                            onClick={() => {
                              if (!window.confirm(`Send the WhatsApp message to ${m.recipient} now?`)) return;
                              void run(`send-${m.id}`, async () => {
                                await scheduleService.sendMessage(planId!, m.id);
                                setNotice(`WhatsApp message sent to ${m.recipient}.`);
                                await load();
                              }).then(() => load());
                            }}>
                            {busy === `send-${m.id}` ? 'Sending…' : m.sendStatus === 'Failed' ? 'Retry send' : 'Send'}
                          </Button>
                        )}
                        {m.hasAudio && (
                          <Button size="small" onClick={() => void run('audio', async () =>
                            play(await scheduleService.messageAudio(planId!, m.id)))}>
                            Play
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

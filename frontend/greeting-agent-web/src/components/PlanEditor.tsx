import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import {
  Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent,
  DialogTitle, FormControlLabel, MenuItem, Paper, Stack, Switch, TextField,
  ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';

import { recipientService } from '../services/recipientService';
import { scheduleService } from '../services/scheduleService';
import type { Recipient, RecipientGroup } from '../models/recipients';
import {
  DEFAULT_VARIABLES, VARIABLE_LABELS,
  type PlanInput, type PlanTarget, type PlanType, type TemplateVariable, type VariableSource,
} from '../models/schedules';

/** {placeholders} that can be used in the spoken message text. */
const PLACEHOLDERS: { token: string; hint: string }[] = [
  { token: '{firstName}', hint: 'Recipient first name' },
  { token: '{name}', hint: 'Recipient full name' },
  { token: '{place}', hint: 'Recipient place' },
  { token: '{planName}', hint: 'This plan’s name' },
  { token: '{date}', hint: 'Message date, e.g. 06 Dec 2026' },
  { token: '{age}', hint: 'Age (needs date of birth)' },
  { token: '{yearsMarried}', hint: 'Years married (needs anniversary)' },
];

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{title}</Typography>
      {hint && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
          {hint}
        </Typography>
      )}
      <Stack spacing={2} sx={{ mt: hint ? 0 : 1.5 }}>{children}</Stack>
    </Paper>
  );
}

const VOICES = ['luna', 'asteria', 'athena', 'hera', 'orion', 'arcas', 'apollo', 'zeus'];

const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const zones: string[] =
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('timeZone')
    : [browserZone];

interface Props {
  open: boolean;
  planId: string | null; // null = create
  onClose: () => void;
  onSaved: () => void;
}

const today = () => new Date().toISOString().slice(0, 10);

export default function PlanEditor({ open, planId, onClose, onSaved }: Props) {
  const [name, setName] = useState('');
  const [planType, setPlanType] = useState<PlanType>('BIRTHDAY');
  const [messageText, setMessageText] = useState('Happy birthday, {firstName}! Wishing you a wonderful year ahead.');
  const [sendTime, setSendTime] = useState('09:00');
  const [timezone, setTimezone] = useState(browserZone);
  const [broadcastDate, setBroadcastDate] = useState(today());
  const [stockVoice, setStockVoice] = useState('luna');
  const [sendOnWhatsApp, setSendOnWhatsApp] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateLanguage, setTemplateLanguage] = useState('en');
  const [variables, setVariables] = useState<TemplateVariable[]>(DEFAULT_VARIABLES);
  const [targets, setTargets] = useState<PlanTarget[]>([]);

  const [groups, setGroups] = useState<RecipientGroup[]>([]);
  const [found, setFound] = useState<Recipient[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);

    void recipientService.listGroups().then(r => setGroups(r.groups)).catch(() => undefined);

    if (planId) {
      void scheduleService.get(planId).then(plan => {
        setName(plan.name);
        setPlanType(plan.planType);
        setMessageText(plan.messageText);
        setSendTime(plan.sendTime);
        setTimezone(plan.timezone);
        setBroadcastDate(plan.broadcastDate ?? today());
        setStockVoice(plan.stockVoice);
        setSendOnWhatsApp(Boolean(plan.templateName));
        setTemplateName(plan.templateName ?? '');
        setTemplateLanguage(plan.templateLanguage ?? 'en');
        setVariables(plan.templateVariables ?? DEFAULT_VARIABLES);
        setTargets(plan.targets);
      }).catch(err => setError(err instanceof Error ? err.message : 'Unable to load plan.'));
    } else {
      setName('');
      setTargets([]);
      setSendOnWhatsApp(false);
      setTemplateName('');
      setTemplateLanguage('en');
      setVariables(DEFAULT_VARIABLES);
    }
  }, [open, planId]);

  const searchRecipients = (q: string) => {
    void recipientService.list(1, 20, q).then(r => setFound(r.recipients)).catch(() => undefined);
  };

  useEffect(() => { if (open) searchRecipients(''); }, [open]);

  const options: PlanTarget[] = [
    ...groups.map(g => ({ type: 'GROUP' as const, id: g.id, label: `Group: ${g.name} (${g.memberCount})` })),
    ...found.map(r => ({ type: 'RECIPIENT' as const, id: r.id, label: r.name })),
  ];

  const messageRef = useRef<HTMLTextAreaElement | null>(null);
  const insertPlaceholder = (token: string) => {
    const el = messageRef.current;
    const start = el?.selectionStart ?? messageText.length;
    const end = el?.selectionEnd ?? messageText.length;
    setMessageText(messageText.slice(0, start) + token + messageText.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const whatsAppOn = sendOnWhatsApp && templateName.trim() !== '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const input: PlanInput = {
      name: name.trim(), planType, messageText: messageText.trim(), sendTime,
      timezone, broadcastDate: planType === 'BROADCAST' ? broadcastDate : null,
      stockVoice, templateName: whatsAppOn ? templateName.trim() : null,
      templateLanguage: whatsAppOn ? templateLanguage.trim() || 'en' : null,
      templateVariables: whatsAppOn ? variables : null,
      targets: targets.map(t => ({ type: t.type, id: t.id })),
    };

    try {
      if (planId) await scheduleService.update(planId, input);
      else await scheduleService.create(input);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save plan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md" scroll="paper">
      <Box component="form" onSubmit={submit} sx={{ display: 'contents' }}>
        <DialogTitle>{planId ? 'Edit schedule plan' : 'New schedule plan'}</DialogTitle>
        <DialogContent dividers sx={{ bgcolor: 'grey.50' }}>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}

            <Section title="1. Plan">
              <TextField label="Plan name" required value={name}
                onChange={e => setName(e.target.value)} />
              <ToggleButtonGroup exclusive size="small" fullWidth value={planType}
                onChange={(_, v: PlanType | null) => {
                  if (!v) return;
                  setPlanType(v);
                  const stock: Record<PlanType, string> = {
                    BIRTHDAY: 'Happy birthday, {firstName}! Wishing you a wonderful year ahead.',
                    ANNIVERSARY: 'Happy anniversary, {firstName}! Wishing you many more happy years.',
                    BROADCAST: '',
                  };
                  // Swap the starter text only if the user hasn't customised it.
                  if (Object.values(stock).includes(messageText) || messageText.trim() === '') {
                    setMessageText(stock[v]);
                  }
                }}>
                <ToggleButton value="BIRTHDAY">Birthday (each year)</ToggleButton>
                <ToggleButton value="ANNIVERSARY">Anniversary (each year)</ToggleButton>
                <ToggleButton value="BROADCAST">Broadcast (one day)</ToggleButton>
              </ToggleButtonGroup>
            </Section>

            <Section title="2. Audience">
              <Autocomplete<PlanTarget, true>
                multiple options={options} value={targets}
                getOptionLabel={o => o.label}
                isOptionEqualToValue={(a, b) => a.type === b.type && a.id === b.id}
                filterOptions={x => x}
                onInputChange={(_, v, reason) => reason === 'input' && searchRecipients(v)}
                onChange={(_, v) => setTargets(v)}
                renderInput={params => (
                  <TextField {...params} label="Send to (groups or people)"
                    helperText="Only recipients who have opted in will receive messages." />
                )} />
            </Section>

            <Section title="3. When">
              <Box sx={{
                display: 'grid', gap: 2,
                gridTemplateColumns: { xs: '1fr', sm: planType === 'BROADCAST' ? '1fr 1fr 2fr' : '1fr 2fr' },
              }}>
                {planType === 'BROADCAST' && (
                  <TextField label="Date" type="date" value={broadcastDate}
                    slotProps={{ inputLabel: { shrink: true } }}
                    onChange={e => setBroadcastDate(e.target.value)} />
                )}
                <TextField label="Send time" type="time" value={sendTime}
                  slotProps={{ inputLabel: { shrink: true } }}
                  onChange={e => setSendTime(e.target.value)} />
                <Autocomplete disableClearable options={zones} value={timezone}
                  onChange={(_, v) => setTimezone(v)}
                  renderInput={params => <TextField {...params} label="Timezone" />} />
              </Box>
              <Typography variant="caption" color="text.secondary">
                {planType === 'BROADCAST'
                  ? 'Sent once, on the chosen date and time.'
                  : 'Repeats every year on each recipient’s date of birth / anniversary.'}
                {' '}Scheduling checks run every 15 minutes.
              </Typography>
            </Section>

            <Section title="4. Message and voice"
              hint="This text is spoken in the audio. Click a placeholder to insert it where your cursor is.">
              <TextField label="Message text" required multiline minRows={3}
                inputRef={messageRef} value={messageText}
                onChange={e => setMessageText(e.target.value)}
                helperText={`${messageText.length}/500`}
                error={messageText.length > 500} />
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
                {PLACEHOLDERS.map(p => (
                  <Tooltip key={p.token} title={p.hint}>
                    <Chip size="small" variant="outlined" clickable label={p.token}
                      onClick={() => insertPlaceholder(p.token)} />
                  </Tooltip>
                ))}
              </Stack>
              <Typography variant="caption" color="text.secondary">
                A recipient without a value the text needs (for example no place) is marked
                Failed with a clear reason instead of being spoken blank.
              </Typography>
              <TextField select label="Voice" value={stockVoice} sx={{ maxWidth: 280 }}
                onChange={e => setStockVoice(e.target.value)}
                helperText="Stock English voices only; custom voices are not supported yet.">
                {VOICES.map(v => <MenuItem key={v} value={v}>{v}</MenuItem>)}
              </TextField>
            </Section>

            <Section title="5. WhatsApp delivery"
              hint="Optional. Without it the plan only generates audio.">
              <FormControlLabel
                control={<Switch checked={sendOnWhatsApp}
                  onChange={e => setSendOnWhatsApp(e.target.checked)} />}
                label="Also send on WhatsApp using an approved template" />

              {sendOnWhatsApp && (
                <>
                  <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '3fr 1fr' } }}>
                    <TextField label="Template name" required value={templateName}
                      onChange={e => setTemplateName(e.target.value.toLowerCase())}
                      helperText="Exactly as shown in WhatsApp Manager, e.g. greeting_audio_link" />
                    <TextField label="Language" value={templateLanguage}
                      onChange={e => setTemplateLanguage(e.target.value)}
                      helperText="e.g. en, en_US, hi" />
                  </Box>

                  <Typography variant="subtitle2">
                    Template variables — what fills each {'{{n}}'} in the template body
                  </Typography>
                  {variables.map((v, i) => (
                    <Box key={i} sx={{
                      display: 'grid', gap: 1, alignItems: 'center',
                      gridTemplateColumns: { xs: '48px 1fr auto', sm: '56px minmax(220px, 1fr) minmax(160px, 1fr) auto' },
                    }}>
                      <Typography sx={{ fontFamily: 'monospace' }}>{`{{${i + 1}}}`}</Typography>
                      <TextField select size="small" value={v.source}
                        onChange={e => setVariables(vs => vs.map((x, j) => j === i
                          ? { source: e.target.value as VariableSource,
                              ...(e.target.value === 'FIXED' ? { text: x.text ?? '' } : {}) }
                          : x))}>
                        {(Object.keys(VARIABLE_LABELS) as VariableSource[]).map(k => (
                          <MenuItem key={k} value={k}>{VARIABLE_LABELS[k]}</MenuItem>
                        ))}
                      </TextField>
                      {v.source === 'FIXED'
                        ? <TextField size="small" label="Text" value={v.text ?? ''}
                            onChange={e => setVariables(vs => vs.map((x, j) => j === i ? { ...x, text: e.target.value } : x))} />
                        : <Box sx={{ display: { xs: 'none', sm: 'block' } }} />}
                      <Button size="small" color="error"
                        onClick={() => setVariables(vs => vs.filter((_, j) => j !== i))}>
                        Remove
                      </Button>
                    </Box>
                  ))}
                  <Box>
                    <Button size="small" disabled={variables.length >= 20}
                      onClick={() => setVariables(vs => [...vs, { source: 'FIRST_NAME' }])}>
                      Add variable
                    </Button>
                  </Box>
                  <Typography variant="caption" color="text.secondary">
                    The number of variables must match your approved template exactly. Include
                    “Link to the audio” so recipients can hear the greeting.
                  </Typography>
                </>
              )}
            </Section>

            <Typography variant="caption" color="text.secondary">
              After saving, open the plan to preview the voice and activate it.
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained"
            disabled={busy || !name.trim() || !messageText.trim() || messageText.length > 500
              || (sendOnWhatsApp && !templateName.trim())}>
            Save
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

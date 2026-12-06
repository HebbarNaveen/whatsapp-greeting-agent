import { useEffect, useState, type FormEvent } from 'react';

import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent,
  DialogTitle, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup,
  Typography,
} from '@mui/material';

import { recipientService } from '../services/recipientService';
import { scheduleService } from '../services/scheduleService';
import type { Recipient, RecipientGroup } from '../models/recipients';
import type { PlanInput, PlanTarget, PlanType } from '../models/schedules';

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
        setTargets(plan.targets);
      }).catch(err => setError(err instanceof Error ? err.message : 'Unable to load plan.'));
    } else {
      setName('');
      setTargets([]);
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

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const input: PlanInput = {
      name: name.trim(), planType, messageText: messageText.trim(), sendTime,
      timezone, broadcastDate: planType === 'BROADCAST' ? broadcastDate : null,
      stockVoice, targets: targets.map(t => ({ type: t.type, id: t.id })),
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
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={submit}>
        <DialogTitle>{planId ? 'Edit schedule plan' : 'New schedule plan'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ mt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}

            <TextField label="Plan name" required value={name}
              onChange={e => setName(e.target.value)} />

            <ToggleButtonGroup exclusive size="small" value={planType}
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

            <TextField label="Message text" required multiline minRows={3}
              value={messageText} onChange={e => setMessageText(e.target.value)}
              helperText={`Use {name} or {firstName}. ${messageText.length}/500`}
              error={messageText.length > 500} />

            <Stack direction="row" spacing={2}>
              {planType === 'BROADCAST' && (
                <TextField label="Date" type="date" value={broadcastDate}
                  slotProps={{ inputLabel: { shrink: true } }}
                  onChange={e => setBroadcastDate(e.target.value)} />
              )}
              <TextField label="Send time" type="time" value={sendTime}
                slotProps={{ inputLabel: { shrink: true } }}
                onChange={e => setSendTime(e.target.value)} />
              <Autocomplete disableClearable options={zones} value={timezone}
                onChange={(_, v) => setTimezone(v)} sx={{ flexGrow: 1 }}
                renderInput={params => <TextField {...params} label="Timezone" />} />
            </Stack>

            <TextField select label="Voice" value={stockVoice}
              onChange={e => setStockVoice(e.target.value)}
              helperText="Stock English voices only. Custom (uploaded) voices are not supported yet.">
              {VOICES.map(v => <MenuItem key={v} value={v}>{v}</MenuItem>)}
            </TextField>

            <Typography variant="caption" color="text.secondary">
              Save the plan first, then open it to preview the voice and activate it.
              (Uploaded voice samples are stored but not used yet.)
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained"
            disabled={busy || !name.trim() || !messageText.trim() || messageText.length > 500}>
            Save
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

import { useCallback, useEffect, useState } from 'react';

import {
  Alert, Box, Button, Chip, FormControl, FormControlLabel, FormLabel, Paper,
  Radio, RadioGroup, Stack, Switch, TextField, Typography,
} from '@mui/material';

import { whatsappService } from '../services/whatsappService';
import type {
  GlobalWhatsApp, WhatsAppConnectionInfo, WhatsAppCredentialsInput, WhatsAppSettings,
} from '../models/whatsapp';

interface FormProps {
  title: string;
  description: string;
  info: WhatsAppConnectionInfo | null;
  busy: boolean;
  onSave: (input: WhatsAppCredentialsInput) => Promise<void>;
  onTest: () => Promise<void>;
  onRemove: () => Promise<void>;
}

function ConnectionForm({ title, description, info, busy, onSave, onTest, onRemove }: FormProps) {
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [businessAccountId, setBusinessAccountId] = useState('');
  const [accessToken, setAccessToken] = useState('');

  useEffect(() => {
    setPhoneNumberId(info?.phoneNumberId ?? '');
    setBusinessAccountId(info?.businessAccountId ?? '');
    setAccessToken('');
  }, [info?.phoneNumberId, info?.businessAccountId, info?.lastVerifiedAtUtc]);

  const connected = !!info?.phoneNumberId;

  return (
    <Paper variant="outlined" sx={{ p: 2.5 }}>
      <Stack spacing={2}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{title}</Typography>
          {connected && <Chip size="small" color="success" label="Verified" />}
        </Stack>
        <Typography variant="body2" color="text.secondary">{description}</Typography>

        {connected && (
          <Alert severity="success" variant="outlined">
            {info?.verifiedName ?? 'WhatsApp number'}
            {info?.displayPhoneNumber ? ` · ${info.displayPhoneNumber}` : ''}
            {info?.lastVerifiedAtUtc
              ? ` · verified ${new Date(info.lastVerifiedAtUtc).toLocaleString()}` : ''}
          </Alert>
        )}

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField label="Phone number ID" fullWidth value={phoneNumberId}
            onChange={e => setPhoneNumberId(e.target.value)} />
          <TextField label="Business account ID (optional)" fullWidth value={businessAccountId}
            onChange={e => setBusinessAccountId(e.target.value)} />
        </Stack>
        <TextField label="Access token" type="password" autoComplete="off" fullWidth
          value={accessToken} onChange={e => setAccessToken(e.target.value)}
          placeholder={connected ? `Saved (ends …${info?.tokenLast4 ?? ''}) — leave blank to keep` : ''}
          helperText="Stored encrypted and never shown again. Use a permanent system-user token." />

        <Stack direction="row" spacing={1}>
          <Button variant="contained" disabled={busy || !phoneNumberId.trim()}
            onClick={() => void onSave({ phoneNumberId, businessAccountId, accessToken })}>
            Save &amp; verify
          </Button>
          {connected && (
            <>
              <Button disabled={busy} onClick={() => void onTest()}>Test</Button>
              <Button color="error" disabled={busy} onClick={() => void onRemove()}>Remove</Button>
            </>
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}

const verifiedMsg = (v: { verifiedName: string | null; displayPhoneNumber: string | null }) =>
  `Verified: ${v.verifiedName ?? 'WhatsApp number'}${v.displayPhoneNumber ? ` (${v.displayPhoneNumber})` : ''}.`;

function useRunner(reload: () => Promise<void>) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<string | void>) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const msg = await action();
      if (msg) setNotice(msg);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };
  return { error, setError, notice, setNotice, busy, run };
}

/** This project's WhatsApp connection. Read-only for project Users. */
export default function WhatsAppPanel({ projectName }: { projectName: string }) {
  const [settings, setSettings] = useState<WhatsAppSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setSettings(await whatsappService.settings()); }
    catch (err) { setLoadError(err instanceof Error ? err.message : 'Unable to load settings.'); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const { error, setError, notice, setNotice, busy, run } = useRunner(load);

  if (!settings) {
    return loadError ? <Alert severity="error">{loadError}</Alert> : <Typography>Loading…</Typography>;
  }

  const g = settings.global;
  const canEdit = settings.canEdit;

  const effectiveText =
    settings.effective === 'GLOBAL'
      ? `Shared connection${g.displayPhoneNumber ? ` (${g.displayPhoneNumber})` : ''}`
      : settings.effective === 'OWN'
        ? `This project's own connection${settings.own?.displayPhoneNumber ? ` (${settings.own.displayPhoneNumber})` : ''}`
        : null;

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" sx={{ fontWeight: 700 }}>WhatsApp connection</Typography>
        <Typography color="text.secondary">
          The WhatsApp Business number that voice messages for <b>{projectName}</b> are sent from.
        </Typography>
      </Box>

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}

      {!canEdit && (
        <Alert severity="info">You have read-only access to this project, so settings can’t be changed.</Alert>
      )}

      <Alert severity="info">
        Connections are saved and verified here. To send, give a schedule plan the name of an
        <b> approved WhatsApp template</b> and choose what fills each variable ({'{{1}}'}, {'{{2}}'}, …):
        first name, audio link, place, age and more. Example body:
        “Hello {'{{1}}'}, we have a personal voice greeting for you. Listen here: {'{{2}}'} Warm wishes
        from our team.” (Meta does not allow a variable at the very start or end of the body.)
        Plans without a template only generate audio.
      </Alert>

      {effectiveText ? (
        <Alert severity="success" variant="outlined">Messages will use: <b>{effectiveText}</b></Alert>
      ) : (
        <Alert severity="warning">
          No usable connection yet. {settings.mode === 'GLOBAL'
            ? 'The shared connection is unavailable — use the project’s own connection or ask a Super Admin.'
            : 'Set up the project’s own connection below.'}
        </Alert>
      )}

      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <FormControl>
          <FormLabel>Connection to use</FormLabel>
          <RadioGroup value={settings.mode}
            onChange={e => void run(async () => {
              await whatsappService.setMode(e.target.value as 'GLOBAL' | 'OWN');
            })}>
            <FormControlLabel value="GLOBAL" disabled={busy || !canEdit || !g.available} control={<Radio />}
              label={
                <Box>
                  Shared (global) connection
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {g.available
                      ? 'Managed by a Super Admin — no setup needed.'
                      : g.configured
                        ? 'Not available: a Super Admin has not shared it with projects.'
                        : 'Not available: no shared connection has been set up.'}
                  </Typography>
                </Box>
              } />
            <FormControlLabel value="OWN" disabled={busy || !canEdit} control={<Radio />}
              label={
                <Box>
                  This project’s own connection
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    Use a WhatsApp Business number dedicated to this project.
                  </Typography>
                </Box>
              } />
          </RadioGroup>
        </FormControl>
      </Paper>

      {canEdit ? (
        <ConnectionForm
          title="Project’s own connection"
          description="Enter the details from Meta for Developers → WhatsApp → API setup: the Phone number ID, optionally the WhatsApp Business Account ID, and an access token."
          info={settings.own} busy={busy}
          onSave={input => run(async () => verifiedMsg(await whatsappService.saveOwn(input)))}
          onTest={() => run(async () => verifiedMsg(await whatsappService.testOwn()))}
          onRemove={() => run(async () => { await whatsappService.removeOwn(); return 'Connection removed.'; })} />
      ) : settings.own && (
        <Alert severity="success" variant="outlined">
          Project’s own connection: {settings.own.verifiedName ?? 'WhatsApp number'}
          {settings.own.displayPhoneNumber ? ` · ${settings.own.displayPhoneNumber}` : ''}
        </Alert>
      )}
    </Stack>
  );
}

/** The shared connection, managed by Super Admins only. */
export function GlobalWhatsAppPanel() {
  const [global, setGlobal] = useState<GlobalWhatsApp | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setGlobal(await whatsappService.getGlobal()); }
    catch (err) { setLoadError(err instanceof Error ? err.message : 'Unable to load settings.'); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const { error, setError, notice, setNotice, busy, run } = useRunner(load);

  if (!global) {
    return loadError ? <Alert severity="error">{loadError}</Alert> : <Typography>Loading…</Typography>;
  }

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" sx={{ fontWeight: 700 }}>Global WhatsApp connection</Typography>
        <Typography color="text.secondary">
          A shared WhatsApp Business number you can offer to projects. Each project’s
          Admin decides whether to use it or set up their own.
        </Typography>
      </Box>

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}

      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <FormControlLabel sx={{ alignItems: 'flex-start' }}
          control={
            <Switch checked={global.availableToProjects} disabled={busy || !global.configured}
              onChange={e => void run(async () => {
                await whatsappService.setGlobalAvailability(e.target.checked);
                return e.target.checked
                  ? 'Projects can now choose the global connection.'
                  : 'Global connection hidden from projects.';
              })} />
          }
          label={
            <Box>
              Make the global connection available to projects
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                {global.configured
                  ? 'When off, projects that selected it have no usable connection until they set up their own.'
                  : 'Set up the connection below first.'}
              </Typography>
            </Box>
          } />
      </Paper>

      <ConnectionForm
        title="Global connection"
        description="Enter the details from Meta for Developers → WhatsApp → API setup."
        info={global.configured ? global : null} busy={busy}
        onSave={input => run(async () => verifiedMsg(await whatsappService.saveGlobal(input)))}
        onTest={() => run(async () => verifiedMsg(await whatsappService.testGlobal()))}
        onRemove={() => run(async () => { await whatsappService.removeGlobal(); return 'Global connection removed.'; })} />
    </Stack>
  );
}

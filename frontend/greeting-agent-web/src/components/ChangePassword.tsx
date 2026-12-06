import { useState, type FormEvent } from 'react';

import {
  Alert, Box, Button, Card, CardContent, Stack, TextField, Typography,
} from '@mui/material';

import { authService } from '../services/authService';

interface Props {
  forced?: boolean;
  onChanged: () => void;
  onLogout?: () => void;
}

export default function ChangePassword({ forced, onChanged, onLogout }: Props) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mismatch = confirm.length > 0 && confirm !== next;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await authService.changePassword(current, next);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', p: 2,
      ...(forced ? { minHeight: '100vh', alignItems: 'center' } : {}) }}>
      <Card sx={{ width: '100%', maxWidth: 440 }}>
        <CardContent sx={{ p: 4 }}>
          <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
            {forced ? 'Set a new password' : 'Change password'}
          </Typography>
          {forced && (
            <Typography color="text.secondary" sx={{ mb: 2 }}>
              You signed in with a temporary password. Choose your own to continue.
            </Typography>
          )}
          <Stack component="form" onSubmit={submit} spacing={2.5}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label={forced ? 'Temporary password' : 'Current password'}
              type="password" required autoComplete="current-password"
              value={current} onChange={e => setCurrent(e.target.value)} />
            <TextField label="New password" type="password" required
              autoComplete="new-password" value={next}
              helperText="12+ characters with upper, lower, number and symbol"
              onChange={e => setNext(e.target.value)} />
            <TextField label="Confirm new password" type="password" required
              autoComplete="new-password" value={confirm} error={mismatch}
              helperText={mismatch ? 'Passwords do not match' : undefined}
              onChange={e => setConfirm(e.target.value)} />
            <Button type="submit" variant="contained" size="large"
              disabled={busy || !current || !next || next !== confirm}>
              Update password
            </Button>
            {forced && onLogout && (
              <Button onClick={onLogout}>Sign out</Button>
            )}
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}

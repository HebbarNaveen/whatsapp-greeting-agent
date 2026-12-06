import { useCallback, useEffect, useState, type FormEvent } from 'react';

import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogContentText,
  DialogTitle, MenuItem, Paper, Select, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';

import { projectService } from '../services/projectService';
import type { ProjectMember } from '../models/projects';

interface Props {
  projectId: string;
  projectName: string;
  currentUserId: string;
  /** Super Admins are not members, so the "not yourself" rules don't apply. */
  isSuperAdmin: boolean;
}

export default function TeamPanel({ projectId, projectName, currentUserId, isSuperAdmin }: Props) {
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [needName, setNeedName] = useState(false);
  const [role, setRole] = useState<'ADMIN' | 'USER'>('USER');
  const [busy, setBusy] = useState(false);
  const [credential, setCredential] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      setMembers((await projectService.members(projectId)).members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load the team.');
    }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const act = async (action: () => Promise<unknown>) => {
    setError(null);
    try { await action(); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Request failed.'); }
  };

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null);
    try {
      const result = await projectService.addByEmail(
        projectId, email.trim(), role, needName ? displayName.trim() : undefined);
      if (result.temporaryPassword) {
        setCredential({ email: email.trim(), password: result.temporaryPassword });
      }
      setEmail(''); setDisplayName(''); setNeedName(false);
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to add this person.';
      if (message.startsWith('No account exists')) setNeedName(true);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box>
      <Typography variant="h5" sx={{ fontWeight: 700 }}>Team — {projectName}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Add people to this project as <b>Admin</b> (manages recipients, schedules and the team)
        or <b>User</b> (read-only). Enter an email: an existing account is added; otherwise
        you can create one and share the one-time temporary password.
      </Typography>

      {error && <Alert severity={needName ? 'info' : 'error'} sx={{ mb: 2 }}
        onClose={() => setError(null)}>{error}</Alert>}

      <Stack component="form" onSubmit={handleAdd}
        direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 3 }}>
        <TextField label="Email address" type="email" size="small" required value={email}
          onChange={e => { setEmail(e.target.value); setNeedName(false); }} sx={{ flexGrow: 1 }} />
        {needName && (
          <TextField label="Display name (new account)" size="small" required autoFocus
            value={displayName} onChange={e => setDisplayName(e.target.value)} sx={{ flexGrow: 1 }} />
        )}
        <TextField select label="Role" size="small" value={role} sx={{ minWidth: 180 }}
          onChange={e => setRole(e.target.value as 'ADMIN' | 'USER')}>
          <MenuItem value="ADMIN">Admin (manage)</MenuItem>
          <MenuItem value="USER">User (read-only)</MenuItem>
        </TextField>
        <Button type="submit" variant="contained"
          disabled={busy || !email.trim() || (needName && !displayName.trim())}>
          {needName ? 'Create and add' : 'Add'}
        </Button>
      </Stack>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell><TableCell>Email</TableCell>
              <TableCell>Role</TableCell><TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {members.length === 0 && (
              <TableRow><TableCell colSpan={4} align="center">No members yet.</TableCell></TableRow>
            )}
            {members.map(m => {
              const self = !isSuperAdmin && m.userId === currentUserId;
              return (
                <TableRow key={m.userId}>
                  <TableCell>
                    {m.displayName}
                    {self && <Chip size="small" label="You" sx={{ ml: 1 }} />}
                    {!m.isActive && <Chip size="small" label="Inactive" sx={{ ml: 1 }} />}
                  </TableCell>
                  <TableCell>{m.email}</TableCell>
                  <TableCell>
                    <Select size="small" value={m.role} disabled={self}
                      onChange={e => void act(() => projectService.setMemberRole(
                        projectId, m.userId, e.target.value as 'ADMIN' | 'USER'))}>
                      <MenuItem value="ADMIN">Admin (manage)</MenuItem>
                      <MenuItem value="USER">User (read-only)</MenuItem>
                    </Select>
                  </TableCell>
                  <TableCell align="right">
                    {!self && (
                      <Button size="small" color="error" onClick={() => {
                        if (window.confirm(`Remove ${m.displayName} from this project?`)) {
                          void act(() => projectService.removeMember(projectId, m.userId));
                        }
                      }}>
                        Remove
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={credential !== null} onClose={() => { setCredential(null); setCopied(false); }}>
        <DialogTitle>Account created</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>
            Share this temporary password with <b>{credential?.email}</b> through a secure
            channel. It is shown only once; they must change it at first sign-in.
          </DialogContentText>
          <TextField fullWidth value={credential?.password ?? ''}
            slotProps={{ input: { readOnly: true, sx: { fontFamily: 'monospace' } } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => {
            void navigator.clipboard.writeText(credential?.password ?? '');
            setCopied(true);
          }}>{copied ? 'Copied' : 'Copy'}</Button>
          <Button variant="contained" onClick={() => { setCredential(null); setCopied(false); }}>Done</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

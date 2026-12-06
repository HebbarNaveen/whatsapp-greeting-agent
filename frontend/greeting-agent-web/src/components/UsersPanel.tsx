import { useCallback, useEffect, useState, type FormEvent } from 'react';

import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent,
  DialogContentText, DialogTitle, MenuItem, Paper, Stack, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';

import { adminUserService } from '../services/adminUserService';
import type { AdminUser } from '../models/admin';
import type { Project } from '../models/projects';

interface Props {
  currentUserId: string;
  projects: Project[];
}

interface Credential {
  email: string;
  password: string;
  heading: string;
}

function formatDate(date: string | null) {
  return date ? new Date(date).toLocaleString() : 'Never';
}

export default function UsersPanel({ currentUserId, projects }: Props) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState('User');
  const [projectId, setProjectId] = useState('');
  const [projectRole, setProjectRole] = useState<'ADMIN' | 'USER'>('USER');
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState('User');
  const [editError, setEditError] = useState<string | null>(null);

  const [credential, setCredential] = useState<Credential | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await adminUserService.getUsers(page, 20);
      setUsers(result.users);
      setHasMore(result.pagination.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    }
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await adminUserService.create(
        email.trim(), displayName.trim(), role,
        projectId && role === 'User' ? { projectId, projectRole } : undefined
      );
      setCredential({
        email: created.email,
        password: created.temporaryPassword,
        heading: 'User created',
      });
      setEmail('');
      setDisplayName('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add user.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (user: AdminUser) => {
    if (!window.confirm(`Reset the password for ${user.email}?`)) return;
    setError(null);
    try {
      const result = await adminUserService.resetPassword(user.id);
      setCredential({
        email: result.email,
        password: result.temporaryPassword,
        heading: 'Password reset',
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    }
  };

  const handleToggle = async (user: AdminUser) => {
    setError(null);
    try {
      await adminUserService.setActive(user.id, !user.isActive);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user.');
    }
  };

  const openEdit = (user: AdminUser) => {
    setEditing(user);
    setEditName(user.displayName);
    setEditEmail(user.email);
    setEditRole(user.roles[0] ?? 'User');
    setEditError(null);
  };

  const handleSaveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setEditError(null);
    const canChangeRole = editing.id !== currentUserId;
    try {
      await adminUserService.update(editing.id, {
        displayName: editName.trim(),
        email: editEmail.trim(),
        ...(canChangeRole ? { role: editRole } : {}),
      });
      setEditing(null);
      await load();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save changes.');
    }
  };

  const handleDelete = async (user: AdminUser) => {
    const typed = window.prompt(
      `Permanently delete ${user.displayName} (${user.email})?\n\n` +
      'The account and its sign-in are removed for good. Recipients, groups and schedules ' +
      'they created stay in their projects. This cannot be undone.\n\n' +
      'Type DELETE to confirm.');
    if (typed?.trim() !== 'DELETE') return;
    setError(null);
    try {
      await adminUserService.remove(user.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete user.');
    }
  };

  const closeCredential = () => {
    setCredential(null);
    setCopied(false);
  };

  return (
    <Box>
      <Typography variant="h5" sx={{ fontWeight: 700 }}>User management</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Add people and (optionally) place them in a project as an Admin (manages
        the project) or User (read-only). A strong temporary password is generated
        and shown once; you are responsible for sharing it securely. More project
        access can be granted from the Projects tab.
      </Typography>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Stack component="form" onSubmit={handleCreate}
        direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 3 }}>
        <TextField label="Display name" size="small" required value={displayName}
          onChange={e => setDisplayName(e.target.value)} sx={{ flexGrow: 1 }} />
        <TextField label="Email address" type="email" size="small" required
          value={email} onChange={e => setEmail(e.target.value)} sx={{ flexGrow: 1 }} />
        <TextField select label="Role" size="small" value={role}
          onChange={e => setRole(e.target.value)} sx={{ minWidth: 150 }}>
          <MenuItem value="User">Standard user</MenuItem>
          <MenuItem value="SuperAdmin">Super Admin (all projects)</MenuItem>
        </TextField>
        {role === 'User' && (
          <>
            <TextField select label="Project" size="small" value={projectId}
              onChange={e => setProjectId(e.target.value)} sx={{ minWidth: 170 }}>
              <MenuItem value="">None yet</MenuItem>
              {projects.map(p => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
            </TextField>
            {projectId && (
              <TextField select label="Project role" size="small" value={projectRole}
                onChange={e => setProjectRole(e.target.value as 'ADMIN' | 'USER')}
                sx={{ minWidth: 150 }}>
                <MenuItem value="ADMIN">Admin (manage)</MenuItem>
                <MenuItem value="USER">User (read-only)</MenuItem>
              </TextField>
            )}
          </>
        )}
        <Button type="submit" variant="contained"
          disabled={busy || !email.trim() || !displayName.trim()}>
          Add user
        </Button>
      </Stack>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell>
              <TableCell>Email</TableCell>
              <TableCell>Access</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Added by</TableCell>
              <TableCell>Last login</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {users.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} align="center">No users.</TableCell>
              </TableRow>
            )}
            {users.map(user => (
              <TableRow key={user.id} hover>
                <TableCell>{user.displayName}</TableCell>
                <TableCell>{user.email}</TableCell>
                <TableCell>
                  <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                    {user.roles.includes('SuperAdmin') && (
                      <Chip size="small" label="Super Admin" color="primary" />
                    )}
                    {user.projects.map(p => (
                      <Chip key={p.projectId} size="small" variant="outlined"
                        label={`${p.name} · ${p.role === 'ADMIN' ? 'Admin' : 'User'}`} />
                    ))}
                    {!user.roles.includes('SuperAdmin') && user.projects.length === 0 && (
                      <Typography variant="caption" color="text.secondary">No project</Typography>
                    )}
                  </Stack>
                </TableCell>
                <TableCell>
                  <Stack direction="row" spacing={0.5}>
                    <Chip size="small" label={user.isActive ? 'Active' : 'Inactive'}
                      color={user.isActive ? 'success' : 'default'} />
                    {user.mustChangePassword && (
                      <Chip size="small" label="Temp password" color="warning" />
                    )}
                  </Stack>
                </TableCell>
                <TableCell>{user.createdBy ?? '—'}</TableCell>
                <TableCell>{formatDate(user.lastLoginAtUtc)}</TableCell>
                <TableCell align="right">
                  <Button size="small" onClick={() => openEdit(user)}>Edit</Button>
                  {user.id !== currentUserId && (
                    <>
                      <Button size="small" onClick={() => void handleReset(user)}>
                        Reset password
                      </Button>
                      <Button size="small" color={user.isActive ? 'error' : 'primary'}
                        onClick={() => void handleToggle(user)}>
                        {user.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                      <Button size="small" color="error" onClick={() => void handleDelete(user)}>
                        Delete
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Stack direction="row" spacing={2} sx={{ justifyContent: 'flex-end', mt: 2 }}>
        <Button size="small" variant="outlined" disabled={page <= 1}
          onClick={() => setPage(p => p - 1)}>Previous</Button>
        <Button size="small" variant="outlined" disabled={!hasMore}
          onClick={() => setPage(p => p + 1)}>Next</Button>
      </Stack>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} fullWidth maxWidth="xs">
        <form onSubmit={handleSaveEdit}>
          <DialogTitle>Edit user</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              {editError && <Alert severity="error">{editError}</Alert>}
              <TextField label="Display name" required value={editName}
                onChange={e => setEditName(e.target.value)} />
              <TextField label="Email address" type="email" required value={editEmail}
                onChange={e => setEditEmail(e.target.value)}
                helperText="This is the user's sign-in email." />
              {editing?.id !== currentUserId && (
                <TextField select label="Account type" value={editRole}
                  onChange={e => setEditRole(e.target.value)}>
                  <MenuItem value="User">Standard user</MenuItem>
                  <MenuItem value="SuperAdmin">Super Admin (all projects)</MenuItem>
                </TextField>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" variant="contained"
              disabled={!editName.trim() || !editEmail.trim()}>
              Save changes
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      <Dialog open={credential !== null} onClose={closeCredential}>
        <DialogTitle>{credential?.heading}</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>
            Share this temporary password with <b>{credential?.email}</b> through
            a secure channel. It is shown only once and cannot be retrieved later.
          </DialogContentText>
          <TextField fullWidth value={credential?.password ?? ''}
            slotProps={{ input: { readOnly: true, sx: { fontFamily: 'monospace' } } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => {
            void navigator.clipboard.writeText(credential?.password ?? '');
            setCopied(true);
          }}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button variant="contained" onClick={closeCredential}>Done</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

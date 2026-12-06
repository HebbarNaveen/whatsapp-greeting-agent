import { useCallback, useEffect, useState, type FormEvent } from 'react';

import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  MenuItem, Paper, Select, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Typography,
} from '@mui/material';

import { adminUserService } from '../services/adminUserService';
import { projectService } from '../services/projectService';
import type { AdminUser } from '../models/admin';
import type { Project, ProjectMember } from '../models/projects';

interface Props {
  projects: Project[];
  onChanged: () => Promise<void>;
  onOpen: (projectId: string) => void;
}

export default function ProjectsPanel({ projects, onChanged, onOpen }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // create / edit
  const [editing, setEditing] = useState<Project | 'new' | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // members
  const [managing, setManaging] = useState<Project | null>(null);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [allUsers, setAllUsers] = useState<AdminUser[]>([]);
  const [addUserId, setAddUserId] = useState('');
  const [addRole, setAddRole] = useState<'ADMIN' | 'USER'>('USER');
  const [memberError, setMemberError] = useState<string | null>(null);

  const openForm = (p: Project | 'new') => {
    setEditing(p);
    setName(p === 'new' ? '' : p.name);
    setDescription(p === 'new' ? '' : p.description ?? '');
    setFormError(null);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    try {
      if (editing === 'new') {
        await projectService.create(name.trim(), description.trim());
        setNotice('Project created. Add people to it with “Members”.');
      } else if (editing) {
        await projectService.update(editing.id, name.trim(), description.trim());
        setNotice('Project updated.');
      }
      setEditing(null);
      await onChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save the project.');
    }
  };

  const toggleActive = async (p: Project) => {
    const msg = p.isActive
      ? `Deactivate “${p.name}”? Its members lose access and its schedules stop running until you reactivate it. Data is kept.`
      : `Reactivate “${p.name}”?`;
    if (!window.confirm(msg)) return;
    setError(null);
    try {
      await projectService.setActive(p.id, !p.isActive);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update the project.');
    }
  };

  const loadMembers = useCallback(async (p: Project) => {
    try {
      const [m, u] = await Promise.all([
        projectService.members(p.id), adminUserService.getUsers(1, 100),
      ]);
      setMembers(m.members);
      setAllUsers(u.users);
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'Unable to load members.');
    }
  }, []);

  useEffect(() => {
    if (managing) void loadMembers(managing);
  }, [managing, loadMembers]);

  const memberAction = async (action: () => Promise<unknown>) => {
    setMemberError(null);
    try {
      await action();
      if (managing) await loadMembers(managing);
      await onChanged();
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const memberIds = new Set(members.map(m => m.userId));
  const candidates = allUsers.filter(
    u => u.isActive && !memberIds.has(u.id) && !u.roles.includes('SuperAdmin')
  );

  return (
    <Box>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>Projects</Typography>
          <Typography variant="body2" color="text.secondary">
            Each project has its own recipients, groups and schedules, isolated from every
            other project. Add people as <b>Admin</b> (manages the project) or <b>User</b> (read-only).
          </Typography>
        </Box>
        <Button variant="contained" onClick={() => openForm('new')}>New project</Button>
      </Stack>

      {error && <Alert severity="error" sx={{ my: 2 }} onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" sx={{ my: 2 }} onClose={() => setNotice(null)}>{notice}</Alert>}

      <TableContainer component={Paper} variant="outlined" sx={{ mt: 2 }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Project</TableCell>
              <TableCell>Members</TableCell>
              <TableCell>Status</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {projects.length === 0 && (
              <TableRow><TableCell colSpan={4} align="center">No projects yet — create the first one.</TableCell></TableRow>
            )}
            {projects.map(p => (
              <TableRow key={p.id} hover>
                <TableCell>
                  <Typography sx={{ fontWeight: 600 }}>{p.name}</Typography>
                  {p.description && (
                    <Typography variant="caption" color="text.secondary">{p.description}</Typography>
                  )}
                </TableCell>
                <TableCell>{p.memberCount ?? 0}</TableCell>
                <TableCell>
                  <Chip size="small" label={p.isActive ? 'Active' : 'Inactive'}
                    color={p.isActive ? 'success' : 'default'} />
                </TableCell>
                <TableCell align="right">
                  <Button size="small" onClick={() => onOpen(p.id)}>Open</Button>
                  <Button size="small" onClick={() => { setManaging(p); setMemberError(null); setAddUserId(''); }}>Members</Button>
                  <Button size="small" onClick={() => openForm(p)}>Edit</Button>
                  <Button size="small" color={p.isActive ? 'error' : 'primary'}
                    onClick={() => void toggleActive(p)}>
                    {p.isActive ? 'Deactivate' : 'Activate'}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} fullWidth maxWidth="sm">
        <form onSubmit={save}>
          <DialogTitle>{editing === 'new' ? 'New project' : 'Edit project'}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              {formError && <Alert severity="error">{formError}</Alert>}
              <TextField label="Project name" required autoFocus value={name}
                onChange={e => setName(e.target.value)} />
              <TextField label="Description (optional)" multiline minRows={2} value={description}
                onChange={e => setDescription(e.target.value)} />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={!name.trim()}>Save</Button>
          </DialogActions>
        </form>
      </Dialog>

      <Dialog open={managing !== null} onClose={() => setManaging(null)} fullWidth maxWidth="md">
        <DialogTitle>Members of “{managing?.name}”</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {memberError && <Alert severity="error">{memberError}</Alert>}

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField select size="small" label="Add a person" value={addUserId} sx={{ flexGrow: 1 }}
                onChange={e => setAddUserId(e.target.value)}
                helperText={candidates.length === 0 ? 'Everyone is already a member (create new people in the Users tab).' : undefined}>
                {candidates.map(u => (
                  <MenuItem key={u.id} value={u.id}>{u.displayName} — {u.email}</MenuItem>
                ))}
              </TextField>
              <TextField select size="small" label="Role" value={addRole} sx={{ minWidth: 180 }}
                onChange={e => setAddRole(e.target.value as 'ADMIN' | 'USER')}>
                <MenuItem value="ADMIN">Admin (manage)</MenuItem>
                <MenuItem value="USER">User (read-only)</MenuItem>
              </TextField>
              <Button variant="contained" disabled={!addUserId}
                onClick={() => void memberAction(async () => {
                  await projectService.addMember(managing!.id, addUserId, addRole);
                  setAddUserId('');
                })}>
                Add
              </Button>
            </Stack>

            <TableContainer component={Paper} variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Name</TableCell>
                    <TableCell>Email</TableCell>
                    <TableCell>Role</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {members.length === 0 && (
                    <TableRow><TableCell colSpan={4} align="center">No members yet.</TableCell></TableRow>
                  )}
                  {members.map(m => (
                    <TableRow key={m.userId}>
                      <TableCell>
                        {m.displayName}
                        {!m.isActive && <Chip size="small" label="Inactive" sx={{ ml: 1 }} />}
                      </TableCell>
                      <TableCell>{m.email}</TableCell>
                      <TableCell>
                        <Select size="small" value={m.role}
                          onChange={e => void memberAction(() =>
                            projectService.setMemberRole(managing!.id, m.userId, e.target.value as 'ADMIN' | 'USER'))}>
                          <MenuItem value="ADMIN">Admin (manage)</MenuItem>
                          <MenuItem value="USER">User (read-only)</MenuItem>
                        </Select>
                      </TableCell>
                      <TableCell align="right">
                        <Button size="small" color="error"
                          onClick={() => {
                            if (window.confirm(`Remove ${m.displayName} from this project?`)) {
                              void memberAction(() => projectService.removeMember(managing!.id, m.userId));
                            }
                          }}>
                          Remove
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={() => setManaging(null)}>Done</Button></DialogActions>
      </Dialog>
    </Box>
  );
}

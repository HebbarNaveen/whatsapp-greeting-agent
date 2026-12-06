import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';

import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent,
  DialogTitle, FormControlLabel, List, ListItemButton, ListItemText, MenuItem,
  Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, TextField, Typography,
} from '@mui/material';

import { recipientService } from '../services/recipientService';
import { readRecipientsWorkbook } from '../services/spreadsheet';
import { LANGUAGES, languageLabel } from '../models/languages';
import type { ImportResult, Recipient, RecipientGroup } from '../models/recipients';

const PAGE_SIZE = 20;

interface RecipientForm {
  name: string; email: string; mobile: string; dob: string; language: string;
  gender: string; place: string; anniversary: string; consent: boolean;
}

const EMPTY_FORM: RecipientForm = {
  name: '', email: '', mobile: '', dob: '', language: 'en',
  gender: '', place: '', anniversary: '', consent: false,
};

function ageOf(dob: string): number | null {
  const [y, m, d] = dob.split('-').map(Number);
  if (!y) return null;
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
  return age >= 0 ? age : null;
}

export default function RecipientsPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [groups, setGroups] = useState<RecipientGroup[]>([]);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newGroup, setNewGroup] = useState('');
  const [addTarget, setAddTarget] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [fileText, setFileText] = useState('');
  const [fileName, setFileName] = useState('');
  const [consent, setConsent] = useState(false);
  const [importGroup, setImportGroup] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<RecipientForm>(EMPTY_FORM);

  const fail = (err: unknown, fallback: string) =>
    setError(err instanceof Error ? err.message : fallback);

  const loadGroups = useCallback(async () => {
    try {
      setGroups((await recipientService.listGroups()).groups);
    } catch (err) {
      fail(err, 'Unable to load groups.');
    }
  }, []);

  const loadRecipients = useCallback(async () => {
    try {
      const result = await recipientService.list(page, PAGE_SIZE, query, groupId);
      setRecipients(result.recipients);
      setHasMore(result.pagination.hasMore);
      setSelected(new Set());
    } catch (err) {
      fail(err, 'Unable to load recipients.');
    }
  }, [page, query, groupId]);

  useEffect(() => { void loadGroups(); }, [loadGroups]);
  useEffect(() => { void loadRecipients(); }, [loadRecipients]);

  const refreshAll = async () => {
    await Promise.all([loadGroups(), loadRecipients()]);
  };

  const handleCreateGroup = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await recipientService.createGroup(newGroup.trim());
      setNewGroup('');
      await loadGroups();
    } catch (err) {
      fail(err, 'Unable to create group.');
    }
  };

  const handleDeleteGroup = async (group: RecipientGroup) => {
    if (!window.confirm(`Delete group "${group.name}"? Recipients are kept.`)) return;
    try {
      await recipientService.deleteGroup(group.id);
      if (groupId === group.id) setGroupId(null);
      await loadGroups();
    } catch (err) {
      fail(err, 'Unable to delete group.');
    }
  };

  const handleAddToGroup = async () => {
    if (!addTarget || selected.size === 0) return;
    setError(null);
    try {
      const { added } = await recipientService.addToGroup(addTarget, [...selected]);
      setNotice(`${added} recipient(s) added to the group.`);
      setSelected(new Set());
      await loadGroups();
    } catch (err) {
      fail(err, 'Unable to add to group.');
    }
  };

  const handleRemoveFromGroup = async () => {
    if (!groupId || selected.size === 0) return;
    try {
      await Promise.all(
        [...selected].map(id => recipientService.removeFromGroup(groupId, id))
      );
      await refreshAll();
    } catch (err) {
      fail(err, 'Unable to remove from group.');
    }
  };

  const handleDelete = async (recipient: Recipient) => {
    if (!window.confirm(`Delete ${recipient.name}?`)) return;
    try {
      await recipientService.remove(recipient.id);
      await refreshAll();
    } catch (err) {
      fail(err, 'Unable to delete recipient.');
    }
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    setImportResult(null);
    setError(null);
    try {
      setFileText(await readRecipientsWorkbook(file));
      setFileName(file.name);
    } catch (err) {
      setFileText(''); setFileName('');
      fail(err, 'Could not read this file.');
    }
  };

  const handleImport = async () => {
    setImporting(true);
    setError(null);
    try {
      const result = await recipientService.importCsv(
        fileText, consent, importGroup || null
      );
      setImportResult(result);
      await refreshAll();
    } catch (err) {
      fail(err, 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const closeImport = () => {
    setImportOpen(false);
    setFileText('');
    setFileName('');
    setConsent(false);
    setImportGroup('');
    setImportResult(null);
  };

  const openAdd = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setAddOpen(true);
  };

  const openEdit = (r: Recipient) => {
    setEditingId(r.id);
    setForm({
      name: r.name, email: r.email ?? '', mobile: r.mobile,
      dob: r.dateOfBirth ?? '', language: r.preferredLanguage,
      gender: r.gender ?? '', place: r.place ?? '',
      anniversary: r.anniversaryDate ?? '', consent: r.optedIn,
    });
    setAddOpen(true);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const input = {
      name: form.name.trim(), email: form.email.trim(), mobile: form.mobile.trim(),
      dob: form.dob.trim(), language: form.language.trim(), gender: form.gender,
      place: form.place.trim(), anniversary: form.anniversary.trim(),
      consentConfirmed: form.consent,
    };
    try {
      if (editingId) await recipientService.update(editingId, input);
      else await recipientService.create(input);
      setAddOpen(false);
      await refreshAll();
    } catch (err) {
      fail(err, 'Unable to save recipient.');
    }
  };

  const toggle = (id: string) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}
        sx={{ justifyContent: 'space-between', mb: 2 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>Recipients &amp; groups</Typography>
          <Typography variant="body2" color="text.secondary">
            People who receive this project’s messages. {readOnly && 'You have read-only access.'}
          </Typography>
        </Box>
        {!readOnly && (
          <Stack direction="row" spacing={1}>
            <Button component="a" href="/recipients-template.xlsx" download>
              Excel template
            </Button>
            <Button variant="outlined" onClick={openAdd}>Add recipient</Button>
            <Button variant="contained" onClick={() => setImportOpen(true)}>Import from Excel</Button>
          </Stack>
        )}
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice(null)}>{notice}</Alert>}

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} sx={{ alignItems: 'flex-start' }}>
        <Paper variant="outlined" sx={{ width: { xs: '100%', md: 260 }, flexShrink: 0 }}>
          <List dense disablePadding>
            <ListItemButton selected={groupId === null}
              onClick={() => { setGroupId(null); setPage(1); }}>
              <ListItemText primary="All recipients" />
            </ListItemButton>
            {groups.map(g => (
              <ListItemButton key={g.id} selected={groupId === g.id}
                onClick={() => { setGroupId(g.id); setPage(1); }}>
                <ListItemText primary={g.name} secondary={`${g.memberCount} member(s)`} />
                {!readOnly && (
                  <Button size="small" color="error"
                    onClick={e => { e.stopPropagation(); void handleDeleteGroup(g); }}>
                    Delete
                  </Button>
                )}
              </ListItemButton>
            ))}
          </List>
          {!readOnly && (
            <Stack component="form" onSubmit={handleCreateGroup} direction="row"
              spacing={1} sx={{ p: 1.5 }}>
              <TextField size="small" placeholder="New group" value={newGroup}
                onChange={e => setNewGroup(e.target.value)} />
              <Button type="submit" disabled={!newGroup.trim()}>Add</Button>
            </Stack>
          )}
        </Paper>

        <Box sx={{ flexGrow: 1, width: '100%' }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }}>
            <TextField size="small" placeholder="Search name, mobile or place" value={query}
              onChange={e => { setQuery(e.target.value); setPage(1); }}
              sx={{ flexGrow: 1 }} />
            {!readOnly && (
              <>
                <TextField select size="small" label="Add selected to group"
                  value={addTarget} onChange={e => setAddTarget(e.target.value)}
                  sx={{ minWidth: 200 }}>
                  {groups.map(g => <MenuItem key={g.id} value={g.id}>{g.name}</MenuItem>)}
                </TextField>
                <Button variant="outlined" disabled={!addTarget || selected.size === 0}
                  onClick={() => void handleAddToGroup()}>
                  Add ({selected.size})
                </Button>
                {groupId && (
                  <Button color="error" disabled={selected.size === 0}
                    onClick={() => void handleRemoveFromGroup()}>
                    Remove from group
                  </Button>
                )}
              </>
            )}
          </Stack>

          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" />
                  <TableCell>Name</TableCell>
                  <TableCell>Mobile</TableCell>
                  <TableCell>Age / DOB</TableCell>
                  <TableCell>Gender</TableCell>
                  <TableCell>Place</TableCell>
                  <TableCell>Anniversary</TableCell>
                  <TableCell>Language</TableCell>
                  <TableCell>Consent</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {recipients.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={10} align="center">No recipients.</TableCell>
                  </TableRow>
                )}
                {recipients.map(r => (
                  <TableRow key={r.id} hover>
                    <TableCell padding="checkbox">
                      {!readOnly && <Checkbox checked={selected.has(r.id)} onChange={() => toggle(r.id)} />}
                    </TableCell>
                    <TableCell>
                      {r.name}
                      {r.email && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {r.email}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>{r.mobile}</TableCell>
                    <TableCell>
                      {r.age !== null ? `${r.age} yrs` : '—'}
                      {r.dateOfBirth && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {r.dateOfBirth}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell sx={{ textTransform: 'capitalize' }}>{r.gender ?? '—'}</TableCell>
                    <TableCell>{r.place ?? '—'}</TableCell>
                    <TableCell>{r.anniversaryDate ?? '—'}</TableCell>
                    <TableCell>{languageLabel(r.preferredLanguage)}</TableCell>
                    <TableCell>
                      <Chip size="small"
                        label={r.optedOut ? 'Opted out' : r.optedIn ? 'Opted in' : 'Unconfirmed'}
                        color={r.optedOut ? 'error' : r.optedIn ? 'success' : 'warning'} />
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      {!readOnly && (
                        <>
                          <Button size="small" onClick={() => openEdit(r)}>Edit</Button>
                          <Button size="small" color="error" onClick={() => void handleDelete(r)}>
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
            <Typography variant="body2" sx={{ alignSelf: 'center' }}>Page {page}</Typography>
            <Button size="small" variant="outlined" disabled={page <= 1}
              onClick={() => setPage(p => p - 1)}>Previous</Button>
            <Button size="small" variant="outlined" disabled={!hasMore}
              onClick={() => setPage(p => p + 1)}>Next</Button>
          </Stack>
        </Box>
      </Stack>

      {/* Import dialog */}
      <Dialog open={importOpen} onClose={closeImport} fullWidth maxWidth="sm">
        <DialogTitle>Import recipients from Excel</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              First row must be the header. Columns: <b>name</b>, <b>mobile</b> (with country
              code, e.g. +919876543210), email, dob (YYYY-MM-DD or DD/MM/YYYY),
              language (English or an Indian language, as <b>Hindi : hi</b> or just <b>hi</b>; blank = English), gender (male/female/other), place,
              anniversary (same date formats). Age is calculated from dob. Existing mobiles are updated.
            </Typography>
            <Alert severity="info">
              Easiest way: download the <b>Excel template</b> (language and gender dropdowns,
              mobile column already formatted as Text), fill in the Recipients sheet, save it
              and upload the <b>.xlsx</b> file here.
            </Alert>
            <Stack direction="row" spacing={1}>
              <Button variant="outlined" component="label">
                Choose file
                <input hidden type="file" accept=".xlsx" onChange={e => void handleFile(e)} />
              </Button>
              <Button component="a" href="/recipients-template.xlsx" download>Excel template</Button>
              <Typography variant="body2" sx={{ alignSelf: 'center' }}>{fileName}</Typography>
            </Stack>
            <TextField select size="small" label="Also add to group (optional)"
              value={importGroup} onChange={e => setImportGroup(e.target.value)}>
              <MenuItem value="">None</MenuItem>
              {groups.map(g => <MenuItem key={g.id} value={g.id}>{g.name}</MenuItem>)}
            </TextField>
            <FormControlLabel
              control={<Checkbox checked={consent} onChange={e => setConsent(e.target.checked)} />}
              label="I confirm these people have opted in to receive WhatsApp messages from me." />
            {importResult && (
              <Alert severity={importResult.rejected > 0 ? 'warning' : 'success'}>
                {importResult.created} created, {importResult.updated} updated,
                {' '}{importResult.rejected} rejected.
                {importResult.errors.length > 0 && (
                  <Box component="ul" sx={{ m: 0, pl: 2, maxHeight: 160, overflow: 'auto' }}>
                    {importResult.errors.map(e => (
                      <li key={e.row}>Row {e.row}: {e.message}</li>
                    ))}
                  </Box>
                )}
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeImport}>Close</Button>
          <Button variant="contained" onClick={() => void handleImport()}
            disabled={!fileText || !consent || importing}>
            Import
          </Button>
        </DialogActions>
      </Dialog>

      {/* Add / edit dialog */}
      <Dialog open={addOpen} onClose={() => setAddOpen(false)} fullWidth maxWidth="sm">
        <Box component="form" onSubmit={handleSave}>
          <DialogTitle>{editingId ? 'Edit recipient' : 'Add recipient'}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField label="Name" required value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })} />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField label="Mobile (+country code)" required fullWidth value={form.mobile}
                  onChange={e => setForm({ ...form, mobile: e.target.value })} />
                <TextField label="Email" type="email" fullWidth value={form.email}
                  onChange={e => setForm({ ...form, email: e.target.value })} />
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField label="Date of birth" type="date" fullWidth value={form.dob}
                  slotProps={{ inputLabel: { shrink: true } }}
                  helperText={form.dob ? `Age: ${ageOf(form.dob) ?? '—'}` : 'Age is calculated from this'}
                  onChange={e => setForm({ ...form, dob: e.target.value })} />
                <TextField label="Anniversary" type="date" fullWidth value={form.anniversary}
                  slotProps={{ inputLabel: { shrink: true } }}
                  onChange={e => setForm({ ...form, anniversary: e.target.value })} />
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField select label="Gender" fullWidth value={form.gender}
                  onChange={e => setForm({ ...form, gender: e.target.value })}>
                  <MenuItem value="">Not specified</MenuItem>
                  <MenuItem value="male">Male</MenuItem>
                  <MenuItem value="female">Female</MenuItem>
                  <MenuItem value="other">Other</MenuItem>
                </TextField>
                <TextField label="Place (city / town)" fullWidth value={form.place}
                  onChange={e => setForm({ ...form, place: e.target.value })} />
                <TextField select label="Language" fullWidth value={form.language}
                  onChange={e => setForm({ ...form, language: e.target.value })}>
                  {!LANGUAGES.some(l => l.code === form.language) && (
                    <MenuItem value={form.language}>{form.language}</MenuItem>
                  )}
                  {LANGUAGES.map(l => (
                    <MenuItem key={l.code} value={l.code}>{languageLabel(l.code)}</MenuItem>
                  ))}
                </TextField>
              </Stack>
              <FormControlLabel
                control={<Checkbox checked={form.consent}
                  onChange={e => setForm({ ...form, consent: e.target.checked })} />}
                label="This person has opted in to WhatsApp messages." />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained"
              disabled={!form.name.trim() || !form.mobile.trim()}>
              {editingId ? 'Save changes' : 'Add'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}

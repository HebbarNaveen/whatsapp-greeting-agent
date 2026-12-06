import { useCallback, useEffect, useState } from 'react';

import {
  Alert, Box, Button, Chip, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';

import { scheduleService } from '../services/scheduleService';
import type { SchedulePlan } from '../models/schedules';
import PlanEditor from './PlanEditor';
import PlanDetail from './PlanDetail';

export default function SchedulesPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [plans, setPlans] = useState<SchedulePlan[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPlans((await scheduleService.list()).plans);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load plans.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const act = async (action: () => Promise<unknown>, fallback: string) => {
    setError(null);
    try { await action(); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : fallback); }
  };

  return (
    <Box>
      <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 2 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>Scheduler</Typography>
          <Typography variant="body2" color="text.secondary">
            Plan birthday or broadcast voice messages for people and groups.
            Audio is generated automatically; WhatsApp sending is not connected yet.
          </Typography>
        </Box>
        {!readOnly && (
          <Button variant="contained" sx={{ alignSelf: 'flex-start' }}
            onClick={() => { setEditingId(null); setEditorOpen(true); }}>
            New plan
          </Button>
        )}
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Plan</TableCell>
              <TableCell>Type</TableCell>
              <TableCell>When</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Created by</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {plans.length === 0 && (
              <TableRow><TableCell colSpan={6} align="center">No plans yet.</TableCell></TableRow>
            )}
            {plans.map(p => (
              <TableRow key={p.id} hover>
                <TableCell>
                  <b>{p.name}</b>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {p.messageText.length > 70 ? `${p.messageText.slice(0, 70)}…` : p.messageText}
                  </Typography>
                </TableCell>
                <TableCell>{p.planType === 'BIRTHDAY' ? 'Birthday' : p.planType === 'ANNIVERSARY' ? 'Anniversary' : 'Broadcast'}</TableCell>
                <TableCell>
                  {p.planType === 'BROADCAST' ? `${p.broadcastDate} ` : (p.planType === 'ANNIVERSARY' ? 'Every anniversary ' : 'Every birthday ')}
                  {p.sendTime} ({p.timezone})
                </TableCell>
                <TableCell>
                  <Chip size="small" label={p.status}
                    color={p.status === 'Active' ? 'success' : p.status === 'Paused' ? 'warning' : 'default'} />
                </TableCell>
                <TableCell>{p.createdBy ?? '—'}</TableCell>
                <TableCell align="right">
                  <Button size="small" onClick={() => setDetailId(p.id)}>Open</Button>
                  {!readOnly && (
                    <>
                      <Button size="small" onClick={() => { setEditingId(p.id); setEditorOpen(true); }}>Edit</Button>
                      <Button size="small"
                        onClick={() => void act(
                          () => scheduleService.setStatus(p.id, p.status === 'Active' ? 'Paused' : 'Active'),
                          'Unable to change status.')}>
                        {p.status === 'Active' ? 'Pause' : 'Activate'}
                      </Button>
                      <Button size="small" color="error"
                        onClick={() => {
                          if (window.confirm(`Delete plan "${p.name}" and its generated audio?`)) {
                            void act(() => scheduleService.remove(p.id), 'Unable to delete plan.');
                          }
                        }}>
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

      <PlanEditor open={editorOpen} planId={editingId}
        onClose={() => setEditorOpen(false)}
        onSaved={() => { setEditorOpen(false); void load(); }} />
      <PlanDetail readOnly={readOnly} planId={detailId} onClose={() => setDetailId(null)} onChanged={() => void load()} />
    </Box>
  );
}

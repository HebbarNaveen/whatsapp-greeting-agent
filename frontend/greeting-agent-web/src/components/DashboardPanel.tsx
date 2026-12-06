import { useCallback, useEffect, useState } from 'react';

import {
  Alert, Box, Button, Card, CardActionArea, CardContent, Chip, List,
  ListItem, ListItemText, Paper, Skeleton, Stack, Typography,
} from '@mui/material';

import { dashboardService } from '../services/dashboardService';
import type { DashboardSummary } from '../models/dashboard';

export type DashboardTarget = 'recipients' | 'scheduler' | 'whatsapp';

interface Props {
  canEdit: boolean;
  onNavigate: (target: DashboardTarget) => void;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthDay(md: string) {
  const [m, d] = md.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

function Stat({ label, value, hint, onClick }: {
  label: string; value: number | string; hint?: string; onClick?: () => void;
}) {
  return (
    <Card variant="outlined">
      <CardActionArea onClick={onClick} disabled={!onClick}>
        <CardContent>
          <Typography variant="body2" color="text.secondary">{label}</Typography>
          <Typography variant="h4" sx={{ fontWeight: 700 }}>{value}</Typography>
          {hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}
        </CardContent>
      </CardActionArea>
    </Card>
  );
}

export default function DashboardPanel({ canEdit, onNavigate }: Props) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await dashboardService.summary());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load the dashboard.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const activePlans = data?.plans.Active ?? 0;
  const totalPlans = (data?.plans.Draft ?? 0) + activePlans + (data?.plans.Paused ?? 0);

  return (
    <Box>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}
          action={<Button color="inherit" size="small" onClick={() => void load()}>Retry</Button>}>
          {error}
        </Alert>
      )}

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' } }}>
        {data ? (
          <>
            <Stat label="Recipients" value={data.recipients}
              hint={`${data.optedIn} opted in`} onClick={() => onNavigate('recipients')} />
            <Stat label="Groups" value={data.groups} onClick={() => onNavigate('recipients')} />
            <Stat label="Active plans" value={activePlans}
              hint={`${totalPlans} total`} onClick={() => onNavigate('scheduler')} />
            <Stat label="Audio ready" value={data.messages.AudioReady ?? 0}
              hint={data.messages.Failed ? `${data.messages.Failed} failed` : 'awaiting WhatsApp connection'}
              onClick={() => onNavigate('scheduler')} />
          </>
        ) : (
          [0, 1, 2, 3].map(i => <Skeleton key={i} variant="rounded" height={104} />)
        )}
      </Box>

      <Box sx={{ display: 'grid', gap: 2, mt: 3, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" sx={{ fontWeight: 600 }}>Upcoming birthdays</Typography>
          <Typography variant="caption" color="text.secondary">Next 30 days</Typography>
          {data && data.upcomingBirthdays.length === 0 && (
            <Typography color="text.secondary" sx={{ py: 2 }}>
              {data.recipients === 0
                ? 'Add or import recipients to see birthdays here.'
                : 'No birthdays in the next 30 days.'}
            </Typography>
          )}
          <List dense>
            {data?.upcomingBirthdays.map(b => (
              <ListItem key={b.id} disableGutters
                secondaryAction={
                  <Chip size="small" color={b.daysAway === 0 ? 'success' : 'default'}
                    label={b.daysAway === 0 ? 'Today' : b.daysAway === 1 ? 'Tomorrow' : `in ${b.daysAway} days`} />
                }>
                <ListItemText primary={b.name}
                  secondary={`${formatMonthDay(b.date)}${b.place ? ` · ${b.place}` : ''}`} />
              </ListItem>
            ))}
          </List>
        </Paper>

        {canEdit ? (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>Get started</Typography>
          <Stack spacing={1.5}>
            <Step n={1} done={(data?.recipients ?? 0) > 0} title="Add recipients"
              text="Import a spreadsheet or add people one by one." action="Open recipients"
              onClick={() => onNavigate('recipients')} />
            <Step n={2} done={(data?.groups ?? 0) > 0} title="Organise into groups"
              text="Group people to target them together." action="Manage groups"
              onClick={() => onNavigate('recipients')} />
            <Step n={3} done={totalPlans > 0} title="Create a schedule plan"
              text="Birthday or broadcast, with your message and voice." action="Open scheduler"
              onClick={() => onNavigate('scheduler')} />
            <Step n={4} done={false} title="Choose a WhatsApp connection"
              text="Use the shared number or set up this project's own." action="Open WhatsApp"
              onClick={() => onNavigate('whatsapp')} />
          </Stack>
          <Alert severity="info" sx={{ mt: 2 }}>
            Approvals and WhatsApp delivery tracking are not available yet; generated
            voice messages stop at “Audio ready”.
          </Alert>
        </Paper>
        ) : (
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>Read-only access</Typography>
            <Typography color="text.secondary">
              You can view this project’s recipients, schedules and generated messages.
              Ask a project Admin or a Super Admin if something needs to change.
            </Typography>
          </Paper>
        )}
      </Box>
    </Box>
  );
}

function Step({ n, done, title, text, action, onClick }: {
  n: number; done: boolean; title: string; text: string; action: string; onClick: () => void;
}) {
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
      <Chip size="small" label={done ? '✓' : n} color={done ? 'success' : 'default'} />
      <Box sx={{ flexGrow: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{title}</Typography>
        <Typography variant="caption" color="text.secondary">{text}</Typography>
      </Box>
      <Button size="small" onClick={onClick}>{action}</Button>
    </Stack>
  );
}


import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  AppBar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Container,
  Stack,
  Toolbar,
  Typography,
} from '@mui/material';

import CloudQueueIcon from '@mui/icons-material/CloudQueue';
import RefreshIcon from '@mui/icons-material/Refresh';

import { healthService } from './services/healthService';
import type { HealthResponse } from './models/health';

type ConnectionState = 'loading' | 'connected' | 'error';

function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);

  const [connectionState, setConnectionState] =
    useState<ConnectionState>('loading');

  const [error, setError] = useState<string | null>(null);

  const checkApiHealth = useCallback(async () => {
    setConnectionState('loading');
    setError(null);

    try {
      const result = await healthService.check();

      setHealth(result);
      setConnectionState('connected');
    } catch (err) {
      setHealth(null);
      setConnectionState('error');

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to connect to API'
      );
    }
  }, []);

  useEffect(() => {
    void checkApiHealth();
  }, [checkApiHealth]);

  return (
    <Box
      sx={{
        minHeight: '100vh',
        bgcolor: 'background.default',
      }}
    >
      {/* Application Header */}
      <AppBar position="static" elevation={0}>
        <Toolbar>
          <CloudQueueIcon sx={{ mr: 1.5 }} />

          <Typography
            variant="h6"
            component="div"
            sx={{ flexGrow: 1 }}
          >
            WhatsApp Greeting Agent
          </Typography>

          <Chip
            label="Development"
            color="default"
            variant="outlined"
            sx={{
              color: 'white',
              borderColor: 'rgba(255,255,255,0.5)',
            }}
          />
        </Toolbar>
      </AppBar>

      <Container maxWidth="lg" sx={{ py: 5 }}>
        {/* Dashboard Heading */}
        <Stack spacing={1} sx={{ mb: 4 }}>
          <Typography
            variant="h4"
            sx={{ fontWeight: 700 }}
          >
            Dashboard
          </Typography>

          <Typography color="text.secondary">
            Manage contacts, create personalized greetings,
            and track delivery.
          </Typography>
        </Stack>

        {/* Backend API Connection */}
        <Card variant="outlined">
          <CardContent sx={{ p: 3 }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              sx={{
                alignItems: {
                  xs: 'flex-start',
                  sm: 'center',
                },
                justifyContent: 'space-between',
              }}
              spacing={2}
            >
              <Box>
                <Typography
                  variant="h6"
                  sx={{ fontWeight: 600 }}
                >
                  Backend API connection
                </Typography>

                <Typography
                  variant="body2"
                  color="text.secondary"
                >
                  Cloudflare Worker health check
                </Typography>
              </Box>

              <Stack
                direction="row"
                spacing={1}
                sx={{ alignItems: 'center' }}
              >
                {connectionState === 'loading' && (
                  <>
                    <CircularProgress size={18} />

                    <Typography variant="body2">
                      Checking...
                    </Typography>
                  </>
                )}

                {connectionState === 'connected' && (
                  <Chip
                    label="Connected"
                    color="success"
                  />
                )}

                {connectionState === 'error' && (
                  <Chip
                    label="Disconnected"
                    color="error"
                  />
                )}

                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<RefreshIcon />}
                  onClick={() => void checkApiHealth()}
                  disabled={connectionState === 'loading'}
                >
                  Refresh
                </Button>
              </Stack>
            </Stack>

            {/* Successful Connection */}
            {connectionState === 'connected' && health && (
              <Alert severity="success" sx={{ mt: 3 }}>
                {health.application} is {health.status}.
                Environment: {health.environment}.
              </Alert>
            )}

            {/* Connection Error */}
            {connectionState === 'error' && (
              <Alert severity="error" sx={{ mt: 3 }}>
                {error}
              </Alert>
            )}
          </CardContent>
        </Card>

        {/* Application Modules */}
        <Typography
          variant="h6"
          sx={{ mt: 5, mb: 2, fontWeight: 600 }}
        >
          Application modules
        </Typography>

        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: '1fr',
              sm: 'repeat(2, 1fr)',
              md: 'repeat(3, 1fr)',
            },
            gap: 2,
          }}
        >
          {[
            {
              title: 'Contacts',
              description:
                'Manage personal and business contacts.',
            },
            {
              title: 'Greetings',
              description:
                'Generate personalized text and voice greetings.',
            },
            {
              title: 'Approvals',
              description:
                'Review and approve greetings before sending.',
            },
            {
              title: 'WhatsApp',
              description:
                'Manage WhatsApp Business connections.',
            },
            {
              title: 'Schedules',
              description:
                'Manage upcoming birthdays and occasions.',
            },
            {
              title: 'Delivery History',
              description:
                'Track sent messages and delivery status.',
            },
          ].map((module) => (
            <Card
              key={module.title}
              variant="outlined"
            >
              <CardContent>
                <Typography
                  variant="h6"
                  gutterBottom
                >
                  {module.title}
                </Typography>

                <Typography
                  variant="body2"
                  color="text.secondary"
                >
                  {module.description}
                </Typography>
              </CardContent>
            </Card>
          ))}
        </Box>
      </Container>
    </Box>
  );
}

export default App;

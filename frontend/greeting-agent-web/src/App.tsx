
import { useCallback, useEffect, useState, type FormEvent } from 'react';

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
  IconButton,
  Stack,
  Tab,
  Tabs,
  TextField,
  Toolbar,
  Typography,
} from '@mui/material';

import CloudQueueIcon from '@mui/icons-material/CloudQueue';
import RefreshIcon from '@mui/icons-material/Refresh';
import LogoutIcon from '@mui/icons-material/Logout';

import { api } from './services/api';
import UsersPanel from './components/UsersPanel';
import RecipientsPanel from './components/RecipientsPanel';
import SchedulesPanel from './components/SchedulesPanel';
import DashboardPanel from './components/DashboardPanel';
import ChangePassword from './components/ChangePassword';
import { healthService } from './services/healthService';
import { authService } from './services/authService';

import type { AuthSession } from './models/auth';
import type { HealthResponse } from './models/health';

type ConnectionState = 'loading' | 'connected' | 'error';

type TabKey = 'dashboard' | 'recipients' | 'scheduler' | 'users';

function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [restoring, setRestoring] = useState(
    () => authService.getCurrentSession() !== null
  );
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);

  const [connectionState, setConnectionState] =
    useState<ConnectionState>('loading');

  const [error, setError] = useState<string | null>(null);

  const hasRole = (name: string) =>
    session?.user.roles.some(role => role.toUpperCase() === name) ?? false;

  const isSuperAdmin = hasRole('SUPERADMIN');
  const canManageUsers = isSuperAdmin || hasRole('ADMIN');

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    setLoginLoading(true);
    setLoginError(null);

    try {
      await authService.login({
        email: email.trim(),
        password,
      });

      setSession(authService.getCurrentSession());
      setPassword('');
    } catch (err) {
      setLoginError(
        err instanceof Error
          ? err.message
          : 'Login failed. Please try again.'
      );
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    authService.logout();

    setSession(null);
    setEmail('');
    setPassword('');
    setHealth(null);
    setConnectionState('loading');
    setError(null);
    setTab('dashboard');
  };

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

  // Validate any stored session with the server before showing the app,
  // and drop to the login screen whenever the server rejects the token.
  useEffect(() => {
    api.onUnauthorized(() => {
      setSession(null);
      setLoginError('Your session has expired. Please sign in again.');
    });

    let cancelled = false;

    authService
      .restoreSession()
      .then(restored => {
        if (!cancelled) {
          setSession(restored);
        }
      })
      .catch(() => {
        if (!cancelled) {
          authService.logout();
          setRestoreError(
            'Unable to verify your session. Please sign in again.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRestoring(false);
        }
      });

    return () => {
      cancelled = true;
      api.onUnauthorized(null);
    };
  }, []);

  useEffect(() => {
    if (session) {
      void checkApiHealth();
    }
  }, [session, checkApiHealth]);

  if (restoring) {
    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  // Login screen
  if (!session) {
    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'background.default',
          p: 2,
        }}
      >
        <Card
          sx={{
            width: '100%',
            maxWidth: 440,
            boxShadow: 4,
          }}
        >
          <CardContent sx={{ p: 4 }}>
            <Stack
              spacing={2}
              sx={{
                mb: 3,
                alignItems: 'center',
              }}
            >
              <CloudQueueIcon
                color="primary"
                sx={{ fontSize: 52 }}
              />

              <Typography
                variant="h5"
                sx={{ fontWeight: 700 }}
              >
                WhatsApp Greeting Agent
              </Typography>

              <Typography
                color="text.secondary"
                sx={{ textAlign: 'center' }}
              >
                Sign in to manage your personalized greetings.
              </Typography>
            </Stack>

            {(loginError ?? restoreError) && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {loginError ?? restoreError}
              </Alert>
            )}

            <Box
              component="form"
              onSubmit={handleLogin}
            >
              <Stack spacing={2.5}>
                <TextField
                  label="Email address"
                  type="email"
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                  required
                  fullWidth
                  autoComplete="username"
                  autoFocus
                  disabled={loginLoading}
                />

                <TextField
                  label="Password"
                  type="password"
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  required
                  fullWidth
                  autoComplete="current-password"
                  disabled={loginLoading}
                />

                <Button
                  type="submit"
                  variant="contained"
                  size="large"
                  fullWidth
                  disabled={
                    loginLoading ||
                    !email.trim() ||
                    !password
                  }
                >
                  {loginLoading ? (
                    <CircularProgress
                      size={24}
                      color="inherit"
                    />
                  ) : (
                    'Sign in'
                  )}
                </Button>
              </Stack>
            </Box>

            <Typography
              variant="caption"
              color="text.secondary"
              sx={{
                mt: 3,
                textAlign: 'center',
                display: 'block',
              }}
            >
              Secure access to your greeting workspace
            </Typography>
          </CardContent>
        </Card>
      </Box>
    );
  }

  if (session.user.mustChangePassword) {
    return (
      <ChangePassword
        forced
        onLogout={handleLogout}
        onChanged={() => {
          void authService.restoreSession().then(restored => setSession(restored));
        }}
      />
    );
  }

  // Authenticated dashboard
  return (
    <Box
      sx={{
        minHeight: '100vh',
        bgcolor: 'background.default',
      }}
    >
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
              mr: 2,
            }}
          />

          <Box sx={{ textAlign: 'right', mr: 2 }}>
            <Typography variant="body2">
              {session.user.displayName}
            </Typography>

            <Typography variant="caption">
              {session.user.roles.join(', ')}
            </Typography>
          </Box>

          <IconButton
            color="inherit"
            onClick={handleLogout}
            title="Logout"
          >
            <LogoutIcon />
          </IconButton>
        </Toolbar>
      </AppBar>

      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Tabs value={tab} onChange={(_, value: TabKey) => setTab(value)} sx={{ mb: 3 }}>
          <Tab label="Dashboard" value="dashboard" />
          <Tab label="Recipients" value="recipients" />
          <Tab label="Scheduler" value="scheduler" />
          {canManageUsers && <Tab label="Users" value="users" />}
        </Tabs>

        {tab === 'recipients' && <RecipientsPanel />}

        {tab === 'scheduler' && <SchedulesPanel />}

        {tab === 'users' && canManageUsers && (
          <UsersPanel isSuperAdmin={isSuperAdmin} currentUserId={session.user.id} />
        )}

        {tab === 'dashboard' && (<>
        <Stack spacing={1} sx={{ mb: 4 }}>
          <Typography
            variant="h4"
            sx={{ fontWeight: 700 }}
          >
            Dashboard
          </Typography>

          <Typography color="text.secondary">
            Your recipients, schedules and generated voice messages
            at a glance.
          </Typography>
        </Stack>

        <Box>
          <DashboardPanel canManageUsers={canManageUsers} onNavigate={setTab} />
        </Box>
        <Box sx={{ mt: 4 }}>
        {/* Backend API connection */}
        <Card variant="outlined">
          <CardContent sx={{ p: 3 }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              sx={{
                alignItems: {
                  xs: 'flex-start',
                  sm: 'center',
                },
                justifyContent: 'space-between',
              }}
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

            {connectionState === 'connected' && health && (
              <Alert severity="success" sx={{ mt: 3 }}>
                {health.application} is {health.status}.
                Environment: {health.environment}.
              </Alert>
            )}

            {connectionState === 'error' && (
              <Alert severity="error" sx={{ mt: 3 }}>
                {error}
              </Alert>
            )}
          </CardContent>
        </Card>

        </Box>
        </>)}
      </Container>
    </Box>
  );
}

export default App;

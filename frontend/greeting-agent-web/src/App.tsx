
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
  MenuItem,
  Select,
  Stack,
  Tab,
  Tabs,
  TextField,
  Toolbar,
  Typography,
} from '@mui/material';

import Logo from './components/Logo';
import WhatsAppPanel, { GlobalWhatsAppPanel } from './components/WhatsAppPanel';
import ProjectsPanel from './components/ProjectsPanel';
import RefreshIcon from '@mui/icons-material/Refresh';
import LogoutIcon from '@mui/icons-material/Logout';

import { api } from './services/api';
import { projectService } from './services/projectService';
import { projectContext } from './services/projectContext';
import type { Project } from './models/projects';
import TeamPanel from './components/TeamPanel';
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

type TabKey =
  | 'dashboard' | 'recipients' | 'scheduler' | 'whatsapp'
  | 'team' | 'projects' | 'users' | 'globalWhatsapp';

function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(projectContext.get());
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
  const project = projects.find(p => p.id === projectId) ?? null;
  const canEdit = project?.role === 'ADMIN' || project?.role === 'SUPERADMIN';

  const selectProject = (id: string | null) => {
    projectContext.set(id);
    setProjectId(id);
  };

  const loadProjects = useCallback(async () => {
    try {
      const { projects: list } = await projectService.list();
      setProjects(list);
      const stored = projectContext.get();
      const next = list.find(p => p.id === stored)?.id ?? list[0]?.id ?? null;
      projectContext.set(next);
      setProjectId(next);
    } catch {
      setProjects([]);
    } finally {
      setProjectsLoaded(true);
    }
  }, []);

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
    setProjects([]);
    setProjectsLoaded(false);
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

  const signedIn = session !== null && !session.user.mustChangePassword;
  useEffect(() => {
    if (signedIn) void loadProjects();
  }, [signedIn, loadProjects]);

  // Super Admins with no project yet land on the Projects tab.
  useEffect(() => {
    if (projectsLoaded && isSuperAdmin && !projectId && tab !== 'users' &&
        tab !== 'globalWhatsapp' && tab !== 'projects') {
      setTab('projects');
    }
  }, [projectsLoaded, isSuperAdmin, projectId, tab]);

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
              <Logo size={64} />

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

  if (!projectsLoaded) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  // People who are not in any project (and are not Super Admins) have nothing to open.
  if (!isSuperAdmin && projects.length === 0) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
        <Card sx={{ maxWidth: 440 }}>
          <CardContent sx={{ p: 4 }}>
            <Stack spacing={2} sx={{ alignItems: 'center', textAlign: 'center' }}>
              <Logo size={56} />
              <Typography variant="h6" sx={{ fontWeight: 700 }}>No project yet</Typography>
              <Typography color="text.secondary">
                Your account ({session.user.email}) hasn’t been added to a project.
                Ask a Super Admin to add you to one.
              </Typography>
              <Button variant="outlined" onClick={handleLogout}>Sign out</Button>
            </Stack>
          </CardContent>
        </Card>
      </Box>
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
          <Box sx={{ mr: 1.5, display: 'flex' }}><Logo size={34} /></Box>

          <Typography
            variant="h6"
            component="div"
            sx={{ flexGrow: 1 }}
          >
            WhatsApp Greeting Agent
          </Typography>

          {projects.length > 0 && (
            <Select size="small" value={projectId ?? ''} displayEmpty
              onChange={e => { selectProject(e.target.value || null); setTab('dashboard'); }}
              sx={{
                mr: 2, minWidth: 180, color: 'white',
                '.MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,0.5)' },
                '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'white' },
                '.MuiSvgIcon-root': { color: 'white' },
              }}>
              {projects.map(p => (
                <MenuItem key={p.id} value={p.id}>
                  {p.name}{!p.isActive ? ' (inactive)' : ''}
                </MenuItem>
              ))}
            </Select>
          )}

          <Box sx={{ textAlign: 'right', mr: 2 }}>
            <Typography variant="body2">
              {session.user.displayName}
            </Typography>

            <Typography variant="caption">
              {isSuperAdmin
                ? 'Super Admin'
                : project?.role === 'ADMIN' ? 'Project Admin' : 'Read-only'}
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
        <Tabs value={tab} onChange={(_, value: TabKey) => setTab(value)} sx={{ mb: 3 }}
          variant="scrollable" scrollButtons="auto">
          {project && <Tab label="Dashboard" value="dashboard" />}
          {project && <Tab label="Recipients" value="recipients" />}
          {project && <Tab label="Scheduler" value="scheduler" />}
          {project && <Tab label="WhatsApp" value="whatsapp" />}
          {project && canEdit && <Tab label="Team" value="team" />}
          {isSuperAdmin && <Tab label="Projects" value="projects" />}
          {isSuperAdmin && <Tab label="Users" value="users" />}
          {isSuperAdmin && <Tab label="Global WhatsApp" value="globalWhatsapp" />}
        </Tabs>

        {project && !project.isActive && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            This project is inactive: members can’t open it and its schedules are paused.
          </Alert>
        )}

        {project && tab === 'recipients' && <RecipientsPanel key={project.id} readOnly={!canEdit} />}

        {project && tab === 'scheduler' && <SchedulesPanel key={project.id} readOnly={!canEdit} />}

        {project && canEdit && tab === 'team' && (
          <TeamPanel key={project.id} projectId={project.id} projectName={project.name}
            currentUserId={session.user.id} isSuperAdmin={isSuperAdmin} />
        )}

        {project && tab === 'whatsapp' && <WhatsAppPanel key={project.id} projectName={project.name} />}

        {tab === 'projects' && isSuperAdmin && (
          <ProjectsPanel projects={projects} onChanged={loadProjects}
            onOpen={id => { selectProject(id); setTab('dashboard'); }} />
        )}

        {tab === 'users' && isSuperAdmin && (
          <UsersPanel currentUserId={session.user.id} projects={projects} />
        )}

        {tab === 'globalWhatsapp' && isSuperAdmin && <GlobalWhatsAppPanel />}

        {project && tab === 'dashboard' && (<>
        <Stack spacing={1} sx={{ mb: 4 }}>
          <Typography
            variant="h4"
            sx={{ fontWeight: 700 }}
          >
            Dashboard
          </Typography>

          <Typography color="text.secondary">
            {project?.name} — recipients, schedules and generated voice messages
            at a glance.
          </Typography>
        </Stack>

        <Box>
          <DashboardPanel key={project?.id} canEdit={canEdit} onNavigate={setTab} />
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

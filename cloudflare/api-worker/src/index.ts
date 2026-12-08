import { handleLogin } from './auth/login';
import { handleChangePassword } from './auth/change-password';
import {
  handleMe, resolveCurrentUser, type CurrentUser,
} from './auth/me';
import {
  handleCreateUser, handleListUsers, handleResetPassword, handleSetActive,
  handleUpdateUser, handleDeleteUser,
  isManager,
} from './users/manage';
import {
  handleCreateRecipient, handleDeleteRecipient, handleUpdateRecipient, handleImportRecipients,
  handleListRecipients,
} from './recipients/recipients';
import {
  handleAddMembers, handleCreateGroup, handleDeleteGroup, handleListGroups,
  handleRemoveMember, handleRenameGroup,
} from './recipients/groups';
import {
  handleCreatePlan, handleDeletePlan, handleDeleteVoiceSample, handleGetPlan,
  handleGetVoiceSample, handleListMessages, handleListPlans, handleMessageAudio,
  handlePreview, handleRerunMessage, handleRunNow, handleSendMessage, handleSetPlanStatus, handleUpdatePlan,
  handleUploadVoiceSample, handleVoiceOptions, handleSaveVoiceSettings,
} from './schedules/plans';
import { runDuePlans } from './schedules/runner';
import { handleDashboardSummary } from './dashboard/summary';
import {
  handleGetGlobal, handleGetProjectSettings, handleRemoveGlobal, handleRemoveOwn,
  handleSaveGlobal, handleSaveOwn, handleSetGlobalAvailability, handleSetMode,
  handleTestGlobal, handleTestOwn,
} from './whatsapp/connections';
import { resolveProjectAccess, type ProjectUser } from './projects/access';
import {
  handleAddMember, handleCreateProject, handleListMembers, handleListProjects,
  handleRemoveMember as handleRemoveProjectMember, handleSetProjectActive,
  handleUpdateMember, handleUpdateProject,
} from './projects/projects';
import { json } from './lib/http';
import { handleListenAudio, handleListenPage } from './listen/listen';

export interface Env {
  ENVIRONMENT: string;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
  JWT_PRIVATE_KEY_BASE64: string;
  JWT_PUBLIC_KEY_BASE64: string;
  whatsapp_greeting_agent_db: D1Database;
  /** Sarvam AI API key (wrangler secret) for text-to-speech. */
  SARVAM_API_KEY?: string;
  /** Optional Sarvam TTS model override, e.g. bulbul:v3. */
  SARVAM_TTS_MODEL?: string;
  /** Optional R2 bucket; D1 is used for media when not bound. */
  MEDIA?: R2Bucket;
  /** Base64 32-byte key used to encrypt stored WhatsApp access tokens. */
  WHATSAPP_ENCRYPTION_KEY?: string;
  /** Public origin for recipient listen links, e.g. https://greetings.naveenhebbar.com */
  PUBLIC_BASE_URL?: string;
}

const ID = '([0-9a-fA-F-]{36})';
const route = (path: string, pattern: string) =>
  new RegExp(`^${pattern}$`).exec(path);

/** Routes inside one project. `path` has the /projects/:id prefix removed. */
async function handleProjectRoutes(
  request: Request,
  env: Env,
  path: string,
  user: ProjectUser
): Promise<Response | null> {
  const method = request.method;
  let m: RegExpExecArray | null;

  if (path === '/dashboard/summary' && method === 'GET') {
    return handleDashboardSummary(request, env, user);
  }

  // ---- Project members (project Admins and SuperAdmins) ----
  if (path === '/members' && method === 'GET') return handleListMembers(request, env, user);
  if (path === '/members' && method === 'POST') return handleAddMember(request, env, user);
  if ((m = route(path, `/members/${ID}`)) && method === 'PUT') {
    return handleUpdateMember(request, env, user, m[1]);
  }
  if ((m = route(path, `/members/${ID}`)) && method === 'DELETE') {
    return handleRemoveProjectMember(request, env, user, m[1]);
  }

  // ---- WhatsApp connection for this project ----
  if (path === '/whatsapp/settings' && method === 'GET') return handleGetProjectSettings(request, env, user);
  if (path === '/whatsapp/mode' && method === 'PUT') return handleSetMode(request, env, user);
  if (path === '/whatsapp/own' && method === 'PUT') return handleSaveOwn(request, env, user);
  if (path === '/whatsapp/own' && method === 'DELETE') return handleRemoveOwn(request, env, user);
  if (path === '/whatsapp/own/test' && method === 'POST') return handleTestOwn(request, env, user);

  // ---- Recipients ----
  if (path === '/recipients' && method === 'GET') return handleListRecipients(request, env, user);
  if (path === '/recipients' && method === 'POST') return handleCreateRecipient(request, env, user);
  if (path === '/recipients/import' && method === 'POST') return handleImportRecipients(request, env, user);
  if ((m = route(path, `/recipients/${ID}`)) && method === 'PUT') {
    return handleUpdateRecipient(request, env, user, m[1]);
  }
  if ((m = route(path, `/recipients/${ID}`)) && method === 'DELETE') {
    return handleDeleteRecipient(request, env, user, m[1]);
  }

  // ---- Groups ----
  if (path === '/groups' && method === 'GET') return handleListGroups(request, env, user);
  if (path === '/groups' && method === 'POST') return handleCreateGroup(request, env, user);
  if ((m = route(path, `/groups/${ID}`)) && method === 'PUT') {
    return handleRenameGroup(request, env, user, m[1]);
  }
  if ((m = route(path, `/groups/${ID}`)) && method === 'DELETE') {
    return handleDeleteGroup(request, env, user, m[1]);
  }
  if ((m = route(path, `/groups/${ID}/members`)) && method === 'POST') {
    return handleAddMembers(request, env, user, m[1]);
  }
  if ((m = route(path, `/groups/${ID}/members/${ID}`)) && method === 'DELETE') {
    return handleRemoveMember(request, env, user, m[1], m[2]);
  }

  // ---- Schedule plans ----
  if (path === '/schedules' && method === 'GET') return handleListPlans(request, env, user);
  if (path === '/schedules' && method === 'POST') return handleCreatePlan(request, env, user);

  if (path === '/schedules/voice-options' && method === 'GET') return handleVoiceOptions();

  if ((m = route(path, `/schedules/${ID}`))) {
    if (method === 'GET') return handleGetPlan(request, env, user, m[1]);
    if (method === 'PUT') return handleUpdatePlan(request, env, user, m[1]);
    if (method === 'DELETE') return handleDeletePlan(request, env, user, m[1]);
  }
  if ((m = route(path, `/schedules/${ID}/status`)) && method === 'POST') {
    return handleSetPlanStatus(request, env, user, m[1]);
  }
  if ((m = route(path, `/schedules/${ID}/voice-settings`)) && method === 'PUT') {
    return handleSaveVoiceSettings(request, env, user, m[1]);
  }
  if ((m = route(path, `/schedules/${ID}/voice-sample`))) {
    if (method === 'POST') return handleUploadVoiceSample(request, env, user, m[1]);
    if (method === 'GET') return handleGetVoiceSample(request, env, user, m[1]);
    if (method === 'DELETE') return handleDeleteVoiceSample(request, env, user, m[1]);
  }
  if ((m = route(path, `/schedules/${ID}/preview`)) && method === 'POST') {
    return handlePreview(request, env, user, m[1]);
  }
  if ((m = route(path, `/schedules/${ID}/run-now`)) && method === 'POST') {
    return handleRunNow(request, env, user, m[1]);
  }
  if ((m = route(path, `/schedules/${ID}/messages`)) && method === 'GET') {
    return handleListMessages(request, env, user, m[1]);
  }
  if ((m = route(path, `/schedules/${ID}/messages/${ID}/rerun`)) && method === 'POST') {
    return handleRerunMessage(request, env, user, m[1], m[2]);
  }
  if ((m = route(path, `/schedules/${ID}/messages/${ID}/send`)) && method === 'POST') {
    return handleSendMessage(request, env, user, m[1], m[2]);
  }
  if ((m = route(path, `/schedules/${ID}/messages/${ID}/audio`)) && method === 'GET') {
    return handleMessageAudio(request, env, user, m[1], m[2]);
  }

  return null;
}

async function handleAuthenticated(
  request: Request,
  env: Env,
  path: string,
  user: CurrentUser
): Promise<Response | null> {
  const method = request.method;
  let m: RegExpExecArray | null;

  if (path === '/auth/change-password' && method === 'POST') {
    return handleChangePassword(request, env, user);
  }

  // Users with a temporary password must change it before anything else.
  if (user.mustChangePassword) {
    return json(
      { code: 'PASSWORD_CHANGE_REQUIRED', message: 'You must change your temporary password.' },
      403
    );
  }

  // ---- Account management (SuperAdmin) ----
  if (path.startsWith('/admin/users')) {
    if (!isManager(user)) {
      return json({ message: 'Forbidden: SuperAdmin role required.' }, 403);
    }
    if (path === '/admin/users' && method === 'GET') return handleListUsers(request, env, user);
    if (path === '/admin/users' && method === 'POST') return handleCreateUser(request, env, user);
    if ((m = route(path, `/admin/users/${ID}`)) && method === 'PUT') {
      return handleUpdateUser(request, env, user, m[1]);
    }
    if ((m = route(path, `/admin/users/${ID}/reset-password`)) && method === 'POST') {
      return handleResetPassword(request, env, user, m[1]);
    }
    if ((m = route(path, `/admin/users/${ID}`)) && method === 'DELETE') {
      return handleDeleteUser(request, env, user, m[1]);
    }
    if ((m = route(path, `/admin/users/${ID}/active`)) && method === 'POST') {
      return handleSetActive(request, env, user, m[1]);
    }
    return null;
  }

  // ---- Global WhatsApp connection (SuperAdmin) ----
  if (path === '/whatsapp/global' && method === 'GET') return handleGetGlobal(request, env, user);
  if (path === '/whatsapp/global' && method === 'PUT') return handleSaveGlobal(request, env, user);
  if (path === '/whatsapp/global' && method === 'DELETE') return handleRemoveGlobal(request, env, user);
  if (path === '/whatsapp/global/test' && method === 'POST') return handleTestGlobal(request, env, user);
  if (path === '/whatsapp/global/availability' && method === 'PUT') {
    return handleSetGlobalAvailability(request, env, user);
  }

  // ---- Projects ----
  if (path === '/projects' && method === 'GET') return handleListProjects(request, env, user);
  if (path === '/projects' && method === 'POST') return handleCreateProject(request, env, user);
  if ((m = route(path, `/projects/${ID}`)) && method === 'PUT') {
    return handleUpdateProject(request, env, user, m[1]);
  }
  if ((m = route(path, `/projects/${ID}/active`)) && method === 'POST') {
    return handleSetProjectActive(request, env, user, m[1]);
  }
  // ---- Everything inside a project: /projects/:id/<resource> ----
  if ((m = /^\/projects\/([0-9a-fA-F-]{36})(\/.*)$/.exec(path))) {
    const access = await resolveProjectAccess(env, user, m[1]);
    // Unknown project and "not a member" look identical, so projects can't be probed.
    if (!access) return json({ message: 'Project not found.' }, 404);

    // Read-only members (role USER) can only read.
    if (method !== 'GET' && !access.canEdit) {
      return json({ message: 'You have read-only access to this project.' }, 403);
    }
    return handleProjectRoutes(request, env, m[2], access);
  }

  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    // The web UI is served from the same origin and calls the API under /api.
    const path = url.pathname.startsWith('/api/')
      ? url.pathname.slice(4)
      : url.pathname;

    if (path === '/health' && request.method === 'GET') {
      return Response.json({
        status: 'healthy',
        application: 'WhatsApp Greeting Agent',
        environment: env.ENVIRONMENT,
      });
    }

    // Public recipient pages, protected only by an unguessable expiring token.
    let listen: RegExpExecArray | null;
    if (request.method === 'GET' && (listen = /^\/listen\/([A-Za-z0-9_-]+)$/.exec(path))) {
      return handleListenPage(env, listen[1]);
    }
    if (request.method === 'GET' && (listen = /^\/listen\/([A-Za-z0-9_-]+)\/audio$/.exec(path))) {
      return handleListenAudio(env, listen[1]);
    }

    if (path === '/auth/login' && request.method === 'POST') {
      return handleLogin(request, env);
    }

    if (path === '/auth/me' && request.method === 'GET') {
      return handleMe(request, env);
    }

    try {
      const user = await resolveCurrentUser(request, env);

      if (!user) {
        return json({ message: 'Unauthorized' }, 401);
      }

      const response = await handleAuthenticated(request, env, path, user);
      if (response) return response;
    } catch (error) {
      console.error('Unhandled error', error instanceof Error ? error.message : 'unknown');
      return json({ message: 'Unexpected error.' }, 500);
    }

    return json({ message: 'Not Found' }, 404);
  },

  // Cron trigger: generate audio for messages that are due.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runDuePlans(env));
  },
} satisfies ExportedHandler<Env>;

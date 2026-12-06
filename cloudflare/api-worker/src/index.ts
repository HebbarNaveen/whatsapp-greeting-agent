import { handleLogin } from './auth/login';
import { handleChangePassword } from './auth/change-password';
import {
  handleMe, resolveCurrentUser, type CurrentUser,
} from './auth/me';
import {
  handleCreateUser, handleListUsers, handleResetPassword, handleSetActive,
  handleUpdateUser,
  isManager,
} from './users/manage';
import {
  handleCreateRecipient, handleDeleteRecipient, handleUpdateRecipient, handleImportRecipients,
  handleListRecipients,
} from './recipients/recipients';
import {
  handleAddMembers, handleCreateGroup, handleDeleteGroup, handleListGroups,
  handleRemoveMember,
} from './recipients/groups';
import {
  handleCreatePlan, handleDeletePlan, handleDeleteVoiceSample, handleGetPlan,
  handleGetVoiceSample, handleListMessages, handleListPlans, handleMessageAudio,
  handlePreview, handleRerunMessage, handleRunNow, handleSetPlanStatus, handleUpdatePlan,
  handleUploadVoiceSample,
} from './schedules/plans';
import { runDuePlans } from './schedules/runner';
import { handleDashboardSummary } from './dashboard/summary';
import { json } from './lib/http';

export interface Env {
  ENVIRONMENT: string;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
  JWT_PRIVATE_KEY_BASE64: string;
  JWT_PUBLIC_KEY_BASE64: string;
  whatsapp_greeting_agent_db: D1Database;
  AI: Ai;
  /** Optional R2 bucket; D1 is used for media when not bound. */
  MEDIA?: R2Bucket;
}

const ID = '([0-9a-fA-F-]{36})';
const route = (path: string, pattern: string) =>
  new RegExp(`^${pattern}$`).exec(path);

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

  // ---- User management (Admin / SuperAdmin) ----
  if (path.startsWith('/admin/users')) {
    if (!isManager(user)) {
      return json({ message: 'Forbidden: Admin role required.' }, 403);
    }
    if (path === '/admin/users' && method === 'GET') return handleListUsers(request, env, user);
    if (path === '/admin/users' && method === 'POST') return handleCreateUser(request, env, user);
    if ((m = route(path, `/admin/users/${ID}`)) && method === 'PUT') {
      return handleUpdateUser(request, env, user, m[1]);
    }
    if ((m = route(path, `/admin/users/${ID}/reset-password`)) && method === 'POST') {
      return handleResetPassword(request, env, user, m[1]);
    }
    if ((m = route(path, `/admin/users/${ID}/active`)) && method === 'POST') {
      return handleSetActive(request, env, user, m[1]);
    }
    return null;
  }

  if (path === '/dashboard/summary' && method === 'GET') {
    return handleDashboardSummary(request, env, user);
  }

  // ---- Recipients (owner-scoped) ----
  if (path === '/recipients' && method === 'GET') return handleListRecipients(request, env, user);
  if (path === '/recipients' && method === 'POST') return handleCreateRecipient(request, env, user);
  if (path === '/recipients/import' && method === 'POST') return handleImportRecipients(request, env, user);
  if ((m = route(path, `/recipients/${ID}`)) && method === 'PUT') {
    return handleUpdateRecipient(request, env, user, m[1]);
  }
  if ((m = route(path, `/recipients/${ID}`)) && method === 'DELETE') {
    return handleDeleteRecipient(request, env, user, m[1]);
  }

  // ---- Groups (owner-scoped) ----
  if (path === '/groups' && method === 'GET') return handleListGroups(request, env, user);
  if (path === '/groups' && method === 'POST') return handleCreateGroup(request, env, user);
  if ((m = route(path, `/groups/${ID}`)) && method === 'DELETE') {
    return handleDeleteGroup(request, env, user, m[1]);
  }
  if ((m = route(path, `/groups/${ID}/members`)) && method === 'POST') {
    return handleAddMembers(request, env, user, m[1]);
  }
  if ((m = route(path, `/groups/${ID}/members/${ID}`)) && method === 'DELETE') {
    return handleRemoveMember(request, env, user, m[1], m[2]);
  }

  // ---- Schedule plans (owner-scoped) ----
  if (path === '/schedules' && method === 'GET') return handleListPlans(request, env, user);
  if (path === '/schedules' && method === 'POST') return handleCreatePlan(request, env, user);

  if ((m = route(path, `/schedules/${ID}`))) {
    if (method === 'GET') return handleGetPlan(request, env, user, m[1]);
    if (method === 'PUT') return handleUpdatePlan(request, env, user, m[1]);
    if (method === 'DELETE') return handleDeletePlan(request, env, user, m[1]);
  }
  if ((m = route(path, `/schedules/${ID}/status`)) && method === 'POST') {
    return handleSetPlanStatus(request, env, user, m[1]);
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
  if ((m = route(path, `/schedules/${ID}/messages/${ID}/audio`)) && method === 'GET') {
    return handleMessageAudio(request, env, user, m[1], m[2]);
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

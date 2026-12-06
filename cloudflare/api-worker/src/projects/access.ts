import { isSuperAdmin, type CurrentUser } from '../auth/me';

export type ProjectRole = 'ADMIN' | 'USER';

/** The signed-in user plus their standing inside one project. */
export type ProjectUser = CurrentUser & {
  projectId: string;
  /** SUPERADMIN = account-wide access to every project. */
  projectRole: ProjectRole | 'SUPERADMIN';
  /** ADMIN and SUPERADMIN may change data; USER is read-only. */
  canEdit: boolean;
};

interface AccessEnv {
  whatsapp_greeting_agent_db: D1Database;
}

/**
 * Resolves what the user may do in a project, or null if they have no access
 * (unknown project, not a member, or an inactive project for non-SuperAdmins).
 * Callers should answer null with 404 so projects cannot be probed.
 */
export async function resolveProjectAccess(
  env: AccessEnv,
  user: CurrentUser,
  projectId: string
): Promise<ProjectUser | null> {
  const db = env.whatsapp_greeting_agent_db;
  const project = await db
    .prepare('SELECT Id, IsActive FROM Projects WHERE Id = ?')
    .bind(projectId)
    .first<{ Id: string; IsActive: number }>();
  if (!project) return null;

  if (isSuperAdmin(user)) {
    return { ...user, projectId, projectRole: 'SUPERADMIN', canEdit: true };
  }
  if (project.IsActive !== 1) return null;

  const member = await db
    .prepare('SELECT Role FROM ProjectMembers WHERE ProjectId = ? AND UserId = ?')
    .bind(projectId, user.id)
    .first<{ Role: ProjectRole }>();
  if (!member) return null;

  return { ...user, projectId, projectRole: member.Role, canEdit: member.Role === 'ADMIN' };
}

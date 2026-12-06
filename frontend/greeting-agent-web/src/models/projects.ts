export type ProjectRole = 'ADMIN' | 'USER' | 'SUPERADMIN';

export interface Project {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  /** The caller's standing in this project. */
  role: ProjectRole;
  memberCount: number | null;
  createdAtUtc: string;
}

export interface ProjectMember {
  userId: string;
  email: string;
  displayName: string;
  isActive: boolean;
  role: 'ADMIN' | 'USER';
  addedAtUtc: string;
}

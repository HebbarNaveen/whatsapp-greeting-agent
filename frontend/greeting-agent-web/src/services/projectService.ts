import { api } from './api';
import type { Project, ProjectMember } from '../models/projects';

export const projectService = {
  list: () => api.get<{ projects: Project[] }>('/projects'),

  create: (name: string, description: string) =>
    api.post<{ id: string }, { name: string; description: string }>(
      '/projects', { name, description }),

  update: (id: string, name: string, description: string) =>
    api.put<void, { name: string; description: string }>(
      `/projects/${id}`, { name, description }),

  setActive: (id: string, isActive: boolean) =>
    api.post<{ id: string; isActive: boolean }, { isActive: boolean }>(
      `/projects/${id}/active`, { isActive }),

  members: (id: string) =>
    api.get<{ members: ProjectMember[] }>(`/projects/${id}/members`),

  addMember: (id: string, userId: string, role: 'ADMIN' | 'USER') =>
    api.post<{ userId: string; role: string }, { userId: string; role: string }>(
      `/projects/${id}/members`, { userId, role }),

  addByEmail: (id: string, email: string, role: 'ADMIN' | 'USER', displayName?: string) =>
    api.post<{ userId: string; role: string; temporaryPassword: string | null },
      { email: string; role: string; displayName?: string }>(
      `/projects/${id}/members`, { email, role, ...(displayName ? { displayName } : {}) }),

  setMemberRole: (id: string, userId: string, role: 'ADMIN' | 'USER') =>
    api.put<{ userId: string; role: string }, { role: string }>(
      `/projects/${id}/members/${userId}`, { role }),

  removeMember: (id: string, userId: string) =>
    api.delete<void>(`/projects/${id}/members/${userId}`),
};

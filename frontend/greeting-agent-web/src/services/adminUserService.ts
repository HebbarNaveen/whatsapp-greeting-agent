import { api } from './api';
import type {
  AdminUsersResponse,
  CreateUserResponse,
  TemporaryPasswordResponse,
} from '../models/admin';

export const adminUserService = {
  getUsers(page = 1, pageSize = 20): Promise<AdminUsersResponse> {
    return api.get<AdminUsersResponse>(
      `/admin/users?page=${page}&pageSize=${pageSize}`
    );
  },

  create(
    email: string,
    displayName: string,
    role: string,
    project?: { projectId: string; projectRole: 'ADMIN' | 'USER' }
  ): Promise<CreateUserResponse> {
    return api.post<CreateUserResponse, Record<string, string>>('/admin/users', {
      email, displayName, role, ...(project ?? {}),
    });
  },

  resetPassword(id: string): Promise<TemporaryPasswordResponse> {
    return api.post<TemporaryPasswordResponse, Record<string, never>>(
      `/admin/users/${id}/reset-password`,
      {}
    );
  },

  update(
    id: string,
    input: { displayName: string; email: string; role?: string }
  ): Promise<{ id: string }> {
    return api.put<{ id: string }, typeof input>(`/admin/users/${id}`, input);
  },

  remove(id: string): Promise<void> {
    return api.delete<void>(`/admin/users/${id}`);
  },

  setActive(id: string, isActive: boolean): Promise<void> {
    return api.post<void, { isActive: boolean }>(
      `/admin/users/${id}/active`,
      { isActive }
    );
  },
};

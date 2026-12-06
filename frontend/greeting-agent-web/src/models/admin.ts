export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAtUtc: string | null;
  createdAtUtc: string;
  createdBy: string | null;
  roles: string[];
  projects: { projectId: string; name: string; role: 'ADMIN' | 'USER' }[];
}

export interface Pagination {
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface AdminUsersResponse {
  users: AdminUser[];
  pagination: Pagination;
}

export interface TemporaryPasswordResponse {
  id: string;
  email: string;
  temporaryPassword: string;
}

export interface CreateUserResponse {
  id: string;
  email: string;
  displayName: string;
  role: string;
  temporaryPassword: string;
}

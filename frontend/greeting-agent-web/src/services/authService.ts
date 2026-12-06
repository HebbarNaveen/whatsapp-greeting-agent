
import { api, ApiError } from './api';
import { sessionService } from './sessionService';

import type {
  AuthSession,
  AuthUser,
  LoginRequest,
  LoginResponse,
} from '../models/auth';

export const authService = {
  async login(credentials: LoginRequest): Promise<LoginResponse> {
    const response = await api.post<LoginResponse, LoginRequest>(
      '/auth/login',
      credentials
    );

    sessionService.save({
      accessToken: response.accessToken,
      user: response.user,
    });

    return response;
  },

  /**
   * Validates the stored session against the server (/auth/me) and
   * refreshes the user details. Clears the session if it is rejected.
   * Returns null when there is no valid session.
   */
  async restoreSession(): Promise<AuthSession | null> {
    const stored = sessionService.get();

    if (!stored) {
      return null;
    }

    try {
      const me = await api.get<AuthUser & { isAuthenticated: boolean }>(
        '/auth/me'
      );

      const session: AuthSession = {
        accessToken: stored.accessToken,
        user: {
          id: me.id,
          email: me.email,
          displayName: me.displayName,
          roles: me.roles,
          mustChangePassword: me.mustChangePassword,
        },
      };

      sessionService.save(session);
      return session;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        sessionService.clear();
        return null;
      }

      // Network/server failure: do not trust the stored session.
      throw err;
    }
  },

  async changePassword(
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    await api.post<void, { currentPassword: string; newPassword: string }>(
      '/auth/change-password',
      { currentPassword, newPassword }
    );
  },

  logout(): void {
    sessionService.clear();
  },

  getCurrentSession() {
    return sessionService.get();
  },

  isAuthenticated(): boolean {
    return sessionService.isAuthenticated();
  },
};

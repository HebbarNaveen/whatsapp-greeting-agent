
import type { AuthSession } from '../models/auth';

const SESSION_KEY = 'greeting_agent_session';

export const sessionService = {
  save(session: AuthSession): void {
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify(session)
    );
  },

  get(): AuthSession | null {
    const stored = sessionStorage.getItem(SESSION_KEY);

    if (!stored) {
      return null;
    }

    try {
      return JSON.parse(stored) as AuthSession;
    } catch {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
  },

  getAccessToken(): string | null {
    return this.get()?.accessToken ?? null;
  },

  clear(): void {
    sessionStorage.removeItem(SESSION_KEY);
  },

  isAuthenticated(): boolean {
    return this.getAccessToken() !== null;
  },
};

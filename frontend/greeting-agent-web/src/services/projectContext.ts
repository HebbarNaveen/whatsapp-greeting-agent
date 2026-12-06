const KEY = 'greeting.currentProject';

let current: string | null = null;
try { current = localStorage.getItem(KEY); } catch { /* storage unavailable */ }

/** The project the user is working in; every project-scoped call uses it. */
export const projectContext = {
  get: () => current,
  set(id: string | null) {
    current = id;
    try {
      if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY);
    } catch { /* ignore */ }
  },
};

export function scoped(path: string): string {
  if (!current) throw new Error('No project selected.');
  return `/projects/${current}${path}`;
}

export interface DashboardSummary {
  recipients: number;
  optedIn: number;
  groups: number;
  plans: Partial<Record<'Draft' | 'Active' | 'Paused', number>>;
  messages: Partial<Record<'Pending' | 'Generating' | 'AudioReady' | 'Skipped' | 'Failed', number>>;
  upcomingBirthdays: {
    id: string;
    name: string;
    place: string | null;
    date: string; // MM-DD
    daysAway: number;
  }[];
}

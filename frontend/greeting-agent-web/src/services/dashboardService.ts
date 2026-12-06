import { api } from './api';
import type { DashboardSummary } from '../models/dashboard';

export const dashboardService = {
  summary: () => api.get<DashboardSummary>('/dashboard/summary'),
};

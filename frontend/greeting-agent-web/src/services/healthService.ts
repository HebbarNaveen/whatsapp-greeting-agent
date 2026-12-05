
import { api } from './api';
import type { HealthResponse } from '../models/health';

export const healthService = {
  check: () => api.get<HealthResponse>('/health'),
};

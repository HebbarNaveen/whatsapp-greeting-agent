import { api } from './api';
import { scoped } from './projectContext';

/** Same as `api`, but every path is relative to the selected project. */
export const projectApi = {
  get: <T>(path: string) => api.get<T>(scoped(path)),
  post: <R, B>(path: string, body: B) => api.post<R, B>(scoped(path), body),
  put: <R, B>(path: string, body: B) => api.put<R, B>(scoped(path), body),
  delete: <T>(path: string) => api.delete<T>(scoped(path)),
  postForBlob: <B>(path: string, body: B) => api.postForBlob(scoped(path), body),
  getBlob: (path: string) => api.getBlob(scoped(path)),
  upload: <T>(path: string, file: Blob, headers: Record<string, string>) =>
    api.upload<T>(scoped(path), file, headers),
};


import { sessionService } from './sessionService';

const API_BASE_URL = '/api';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type UnauthorizedHandler = () => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;

/** Registers a callback invoked when an authenticated request returns 401. */
function onUnauthorized(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

async function send(
  endpoint: string,
  options: RequestInit = {}
): Promise<Response> {
  const token = sessionService.getAccessToken();

  const headers = new Headers(options.headers);

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(
    `${API_BASE_URL}${endpoint}`,
    {
      ...options,
      headers,
    }
  );

  if (!response.ok) {
    let message = `API request failed: ${response.status} ${response.statusText}`;

    try {
      const errorBody = await response.json() as {
        message?: string;
        error?: string;
      };

      message = errorBody.message ?? errorBody.error ?? message;
    } catch {
      // Retain the default HTTP error message.
    }

    // A 401 on a request that carried a token means the session is no
    // longer valid (expired, revoked, user deactivated).
    if (response.status === 401 && token) {
      sessionService.clear();
      unauthorizedHandler?.();
    }

    throw new ApiError(message, response.status);
  }

  return response;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await send(endpoint, options);

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

async function get<T>(endpoint: string): Promise<T> {
  return request<T>(endpoint, {
    method: 'GET',
  });
}

/** POST JSON and receive a binary body (e.g. audio). */
async function postForBlob<TBody>(
  endpoint: string,
  body: TBody
): Promise<Blob> {
  const response = await send(endpoint, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return response.blob();
}

async function getBlob(endpoint: string): Promise<Blob> {
  const response = await send(endpoint, { method: 'GET' });
  return response.blob();
}

/** Upload a file as the raw request body. */
async function upload<T>(
  endpoint: string,
  file: Blob,
  headers: Record<string, string>
): Promise<T> {
  return request<T>(endpoint, {
    method: 'POST',
    body: file,
    headers,
  });
}

async function put<TResponse, TBody>(
  endpoint: string,
  body: TBody
): Promise<TResponse> {
  return request<TResponse>(endpoint, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

async function del<T>(endpoint: string): Promise<T> {
  return request<T>(endpoint, { method: 'DELETE' });
}

async function post<TResponse, TBody>(
  endpoint: string,
  body: TBody
): Promise<TResponse> {
  return request<TResponse>(endpoint, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export const api = {
  get,
  post,
  put,
  postForBlob,
  getBlob,
  upload,
  delete: del,
  onUnauthorized,
};

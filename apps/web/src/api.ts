import type {
  Clip,
  ClipListResponse,
  DashboardResponse,
  Project,
  ProjectDetailResponse,
  ProjectListResponse,
  SessionInfo,
} from './types';

export class ApiFailure extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiFailure';
  }
}

async function readError(response: Response): Promise<ApiFailure> {
  let code = 'request_failed';
  let message = `Request failed (${response.status}). Please try again.`;
  try {
    // Accept both the app envelope `{ error: { code, message } }` and flat
    // Fastify-style error bodies so the owner always sees a useful reason.
    const data = (await response.json()) as {
      error?: { code?: string; message?: string } | string;
      code?: string;
      message?: string;
    };
    if (data && typeof data.error === 'object' && data.error !== null) {
      if (data.error.message) message = data.error.message;
      if (data.error.code) code = data.error.code;
    } else {
      if (typeof data?.message === 'string' && data.message) message = data.message;
      if (typeof data?.code === 'string' && data.code) code = data.code;
    }
  } catch {
    /* non-JSON error body */
  }
  return new ApiFailure(response.status, code, message);
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  let response: Response;
  try {
    response = await fetch(path, { credentials: 'same-origin', ...init, headers });
  } catch {
    throw new ApiFailure(0, 'network_error', 'Cannot reach the server. Check your connection and try again.');
  }
  if (!response.ok) throw await readError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const getSession = () => api<SessionInfo>('/api/auth/session');

export const login = (password: string, email: string) =>
  api<{ authenticated: boolean; ownerEmail: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password, email: email || undefined }),
  });

export const logout = () => api<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });

export const getDashboard = () => api<DashboardResponse>('/api/dashboard');

export const listProjects = (status = 'all') =>
  api<ProjectListResponse>(`/api/projects?status=${encodeURIComponent(status)}&limit=60`);

export const getProject = (id: string) => api<ProjectDetailResponse>(`/api/projects/${encodeURIComponent(id)}`);

export const renameProject = (id: string, title: string) =>
  api<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });

export const deleteProject = (id: string) =>
  api<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const retryProject = (id: string) =>
  api<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}/retry`, { method: 'POST' });

export const submitUrl = (url: string) =>
  api<{ project: Project }>('/api/projects/url', { method: 'POST', body: JSON.stringify({ url }) });

export const listClips = (projectId?: string) =>
  api<ClipListResponse>(
    `/api/clips?limit=120${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''}`,
  );

export const updateClip = (
  id: string,
  patch: { title?: string; caption?: string; description?: string; hashtags?: string[]; platform?: string },
) =>
  api<{ clip: Clip }>(`/api/clips/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });

export const deleteClip = (id: string) =>
  api<{ ok: boolean }>(`/api/clips/${encodeURIComponent(id)}`, { method: 'DELETE' });

export interface UploadHandle {
  promise: Promise<{ project: Project }>;
  abort: () => void;
}

/** Multipart upload via XHR so the UI can show real byte-level upload progress. */
export function uploadVideo(file: File, onProgress: (percent: number) => void): UploadHandle {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<{ project: Project }>((resolve, reject) => {
    xhr.open('POST', '/api/projects/upload');
    xhr.withCredentials = true;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      let payload: { project?: Project; error?: { code?: string; message?: string } } = {};
      try {
        payload = JSON.parse(xhr.responseText || '{}');
      } catch {
        /* ignore parse failure */
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload.project) {
        onProgress(100);
        resolve({ project: payload.project });
      } else {
        reject(
          new ApiFailure(
            xhr.status,
            payload.error?.code ?? 'upload_failed',
            payload.error?.message ?? 'The upload failed. Please try again.',
          ),
        );
      }
    };
    xhr.onerror = () => reject(new ApiFailure(0, 'network_error', 'The upload was interrupted. Check your connection.'));
    xhr.onabort = () => reject(new ApiFailure(0, 'aborted', 'Upload cancelled.'));
    const form = new FormData();
    form.append('file', file, file.name);
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}

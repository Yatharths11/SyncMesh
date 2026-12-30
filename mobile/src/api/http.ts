import type { ErrorBody } from './types';

/** The server answered with an error status. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The request never got an answer: offline, DNS, timeout. Safe to retry later. */
export class NetworkError extends Error {
  constructor(message = 'No connection') {
    super(message);
    this.name = 'NetworkError';
  }
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface HttpRequest {
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  token?: string | null;
  timeoutMs?: number;
}

/** Thin fetch wrapper: JSON in/out, timeouts, and one error type per failure kind. */
export class HttpClient {
  constructor(
    readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
  ) {}

  async request<T>(method: HttpMethod, path: string, req: HttpRequest = {}): Promise<T> {
    const url = this.baseUrl + '/api' + path + toQueryString(req.query);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (req.body !== undefined) headers['Content-Type'] = 'application/json';
    if (req.token) headers.Authorization = `Bearer ${req.token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? 15_000);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers,
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        signal: controller.signal,
      });
    } catch {
      throw new NetworkError();
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const data = text ? safeJson(text) : undefined;
    if (!res.ok) {
      const body = (data ?? {}) as Partial<ErrorBody>;
      const messages = Array.isArray(body.message)
        ? body.message
        : [body.message ?? res.statusText ?? 'Request failed'];
      throw new ApiError(res.status, humanize(res.status, messages[0]), messages);
    }
    return data as T;
  }
}

function toQueryString(query?: Record<string, string | number | undefined>): string {
  if (!query) return '';
  const parts = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function humanize(status: number, message: string): string {
  if (status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
  if (status >= 500) return 'Something went wrong on our side. Please try again.';
  return message;
}

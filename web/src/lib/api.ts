export const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export interface ApiErrorShape {
  error: { code: string; message: string; requestId: string };
}

export async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('fincore_access_token') : null;
  const headers = new Headers(opts.headers);
  if (!headers.has('Content-Type') && opts.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...opts, headers });
  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as ApiErrorShape;
      if (data?.error?.message) errMsg = `${data.error.code}: ${data.error.message}`;
    } catch {
      // ignore parse error
    }
    throw new Error(errMsg);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('text/csv')) {
    return (await res.text()) as unknown as T;
  }
  return (await res.json()) as T;
}

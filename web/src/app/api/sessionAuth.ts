import type { AxiosInstance } from 'axios';

export function attachSessionAuth(client: AxiosInstance, apiBase: string, getSession: () => string | undefined, isCurrent: () => boolean) {
  const apiOrigin = new URL(apiBase).origin;
  client.interceptors.request.use(request => {
    const destination = new URL(client.getUri(request), window.location.href);
    if (destination.origin === apiOrigin) {
      if (!isCurrent()) {
        request.signal = AbortSignal.abort();
        return request;
      }
      if (request.headers.has('X-Embedded-Client-Protocol')) {
        request.headers.delete('Authorization');
        return request;
      }
      const token = getSession();
      if (token) request.headers.set('Authorization', `Bearer ${token}`);
    }
    return request;
  }, undefined, { synchronous: true });
}

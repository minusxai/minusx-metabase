import type { AxiosInstance } from 'axios';

export function attachSessionAuth(client: AxiosInstance, apiBase: string, getSession: () => string | undefined) {
  const apiOrigin = new URL(apiBase).origin;
  client.interceptors.request.use(request => {
    const destination = new URL(client.getUri(request), window.location.href);
    if (destination.origin === apiOrigin) {
      const token = getSession();
      if (token) request.headers.set('Authorization', `Bearer ${token}`);
    }
    return request;
  }, undefined, { synchronous: true });
}

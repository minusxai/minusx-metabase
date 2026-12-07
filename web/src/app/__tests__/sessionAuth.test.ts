import axios from 'axios';
import { afterEach, expect, it, vi } from 'vitest';
import { attachSessionAuth } from '../api/sessionAuth';

afterEach(() => vi.unstubAllGlobals());

it('limits each request to the current session and the configured API origin', async () => {
  vi.stubGlobal('window', { location: { href: 'https://sidebar.example.test/' } });
  const api = 'https://api.example.test';
  const client = axios.create({
    adapter: async config => ({
      config, data: config.headers.get('Authorization') ?? null,
      headers: {}, status: 200, statusText: 'OK',
    }),
  });
  let session: string | undefined = 'first-user';
  let current = true;
  attachSessionAuth(client, api, () => session, () => current);
  const first = client.post(api + '/planner');
  session = 'second-user';
  expect((await first).data).toBe('Bearer first-user');
  const exchange = await client.post(api + '/auth/embed', {}, {
    headers: { 'X-Embedded-Client-Protocol': '1', Authorization: 'Bearer stale' },
  });
  expect(exchange.data).toBeNull();

  expect((await client.put('https://storage.example.test/upload')).data).toBeNull();
  expect((await client.get('http://api.example.test/path')).data).toBeNull();
  expect((await client.get('/resource')).data).toBeNull();
  session = undefined;
  expect((await client.get('/profile', { baseURL: api })).data).toBeNull();
  session = 'second-user';
  expect((await client.get('/profile', { baseURL: api })).data).toBe('Bearer second-user');
  current = false;
  await expect(client.post('/profile', { synthetic: true }, {baseURL: api})).rejects.toMatchObject({code: 'ERR_CANCELED'});
  expect(client.defaults.headers.common.Authorization).toBeUndefined();
});

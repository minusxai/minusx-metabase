import { expect, it, vi } from 'vitest';
import axios from 'axios';
import auth from '../api/auth';

vi.mock('../toast', () => ({ toast: vi.fn() }));

it('marks every browser token issuance call without changing global headers', async () => {
  const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
  try {
    await auth.register();
    await auth.verifyEmail('person@example.test');
    await auth.login('synthetic-challenge', '123456', 'synthetic-session');
    await auth.refresh();
    await auth.embedAuth('synthetic-embed');
    expect(post.mock.calls.map(([url]) => url.split('/').pop())).toEqual(
      ['register', 'verify_email', 'login', 'refresh', 'embed']
    );
    for (const [url, , config] of post.mock.calls) {
      expect(config?.headers?.['X-Client-Auth-Protocol']).toBe('2');
      expect(config?.headers?.['X-Embedded-Client-Protocol']).toBe(url.endsWith('/embed') ? '1' : undefined);
    }
    expect(axios.defaults.headers.common['X-Client-Auth-Protocol']).toBeUndefined();
  } finally {
    post.mockRestore();
  }
});

import { expect, it, vi } from 'vitest';
import { initEventListener } from '../../tracking/init';

const { listen, capture } = vi.hoisted(() => ({ listen: vi.fn(), capture: vi.fn() }));
vi.mock('../../state/store', () => ({
  eventListener: { startListening: { withTypes: () => listen } },
  getState: () => ({ settings: { uploadLogs: true } }),
}));
vi.mock('../../tracking', () => ({
  captureEvent: capture, startEventCapture: vi.fn(), stopEventCapture: vi.fn(),
}));
vi.mock('../../tracking/posthog', () => ({ initPosthog: vi.fn(), resetPosthog: vi.fn() }));
vi.mock('../../tracking/custom', () => ({ initCustomEventCapture: vi.fn() }));

it('emits authentication action names without their credential payloads', async () => {
  initEventListener();
  const { effect } = listen.mock.calls[0][0];
  await effect({ type: 'auth/register', payload: 'synthetic-guest-session' });
  await effect({ type: 'auth/login', payload: { session_jwt: 'synthetic-user-session' } });
  expect(capture.mock.calls).toEqual([['auth/register'], ['auth/login']]);
});

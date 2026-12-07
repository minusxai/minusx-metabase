import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { observeEmbeddedSession } from '../api/embeddedSession'

function assertion(account: string, ttl = 60) {
  return 'fixture.' + btoa(JSON.stringify({ account, exp: Date.now() / 1000 + ttl })) + '.fixture'
}
function session(account: string, ttl = 60) {
  return { profile_id: account, email: account + '@example.test', session_jwt: assertion(account, ttl) }
}
const flush = () => vi.advanceTimersByTimeAsync(0)
const now = 10000
let stop: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(now * 1000)
  vi.stubGlobal('window', new EventTarget())
})
afterEach(() => {
  stop?.()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('clears the verified account if the host changes, disappears, or the session expires', async () => {
  let source: string | null = assertion('a')
  const clear = vi.fn(), accept = vi.fn()
  const exchange = vi.fn(async () => session(source === assertion('a') ? 'a' : 'b', 2))
  stop = observeEmbeddedSession(async () => source, exchange, clear, accept)
  await flush()
  expect(accept.mock.lastCall?.[0].profile_id).toBe('a')
  source = assertion('b')
  window.dispatchEvent(new Event('focus'))
  await flush()
  expect(accept.mock.lastCall?.[0].profile_id).toBe('b')
  await vi.advanceTimersByTimeAsync(2000)
  expect(clear).toHaveBeenLastCalledWith('unavailable')
  source = null
  await vi.advanceTimersByTimeAsync(1000)
  expect(accept).toHaveBeenCalledTimes(2)
})

it('discards a delayed exchange if the parent changes during issuance', async () => {
  let source = assertion('a')
  let first!: (result: ReturnType<typeof session>) => void
  const clear = vi.fn(), accept = vi.fn()
  const exchange = vi.fn().mockImplementationOnce(() => new Promise(r => { first = r }))
    .mockResolvedValueOnce(session('b'))
  stop = observeEmbeddedSession(async () => source, exchange, clear, accept)
  await flush()
  source = assertion('b')
  first(session('a'))
  await flush()
  expect(accept).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1000)
  expect(accept).toHaveBeenCalledTimes(1)
  expect(accept.mock.lastCall?.[0].profile_id).toBe('b')
})

it('rejects missing, expired and refused assertions and ignores replies after disposal', async () => {
  let source: string | null = null
  const clear = vi.fn(), accept = vi.fn()
  let finish!: (result: ReturnType<typeof session>) => void
  const exchange = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => new Promise(r => { finish = r }))
  stop = observeEmbeddedSession(async () => source, exchange, clear, accept)
  await flush()
  expect(clear).toHaveBeenLastCalledWith('unavailable')
  source = assertion('old', -1)
  await vi.advanceTimersByTimeAsync(1000)
  expect(exchange).not.toHaveBeenCalled()
  source = assertion('denied')
  await vi.advanceTimersByTimeAsync(2000)
  expect(exchange).toHaveBeenCalledTimes(1)
  expect(clear).toHaveBeenLastCalledWith('unavailable')
  source = assertion('pending')
  await vi.advanceTimersByTimeAsync(1000)
  stop()
  finish(session('pending'))
  await flush()
  expect(accept).not.toHaveBeenCalled()
})

function timed(claims: Record<string, unknown>) {
  return 'fixture.' + btoa(JSON.stringify(claims)) + '.fixture'
}

it.each([
  ['issuance time only', { iat: now - 3598 }, 60],
  ['issuance time with a later expiry', { iat: now - 3598, exp: now + 60 }, 60],
  ['earlier explicit expiry', { iat: now, exp: now + 2 }, 60],
  ['expiry only', { exp: now + 2 }, 60],
  ['earlier server session expiry', { iat: now }, 2],
] as const)('uses the earliest signed deadline with %s', async (_name, host, sessionTTL) => {
  const clear = vi.fn(), accept = vi.fn()
  stop = observeEmbeddedSession(async () => timed(host), async () => session('a', sessionTTL), clear, accept)
  await flush()
  expect(accept).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1999)
  expect(clear).toHaveBeenLastCalledWith('checking')
  await vi.advanceTimersByTimeAsync(1)
  expect(clear).toHaveBeenLastCalledWith('unavailable')
})

it.each([
  {}, { nbf: now - 10 }, { iat: '1000' }, { iat: now, exp: null },
  { iat: now + 1 }, { iat: now - 3600 }, { exp: now }, { exp: now + 3601 },
  { iat: now, nbf: now + 1 }, { iat: now, exp: now - 1 }, { iat: now, nbf: '990' },
])('rejects unbounded, expired or invalid host timing %j', async host => {
  const exchange = vi.fn(), clear = vi.fn()
  stop = observeEmbeddedSession(async () => timed(host), exchange, clear, vi.fn())
  await flush()
  expect(exchange).not.toHaveBeenCalled()
  expect(clear).toHaveBeenLastCalledWith('unavailable')
})

it('requires an explicit expiry on the session returned by the server', async () => {
  const clear = vi.fn(), accept = vi.fn()
  const issued = { ...session('a'), session_jwt: timed({ iat: now }) }
  stop = observeEmbeddedSession(async () => timed({ iat: now }), async () => issued, clear, accept)
  await flush()
  expect(accept).not.toHaveBeenCalled()
  expect(clear).toHaveBeenLastCalledWith('unavailable')
})

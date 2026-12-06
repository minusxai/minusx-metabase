import axios from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import authReducer, { login, register } from '../../state/auth/reducer'
import { startSessionRefresh } from '../api/sessionRefresh'

vi.mock('../toast', () => ({ toast: vi.fn() }))

const alice = { session_jwt: 'session-a', profile_id: 'a', email: 'a@example.test' }
const bob = { session_jwt: 'session-b', profile_id: 'b', email: 'b@example.test' }
const renewed = { ...alice, session_jwt: 'renewed-a' }
const interval = 10 * 60 * 1000

function setup() {
  let current = authReducer(undefined, login(alice))
  const signIn = (session: typeof alice) => { current = authReducer(current, login(session)) }
  const signOut = () => { current = authReducer(undefined, { type: 'logout' }) }
  const expired = vi.fn(signOut)
  const changed = vi.fn(signIn)
  const post = vi.spyOn(axios, 'post')
  const defer = () => {
    let resolve!: (response: { data: object }) => void
    let reject!: (error: unknown) => void
    post.mockImplementationOnce(() => new Promise((yes, no) => { resolve = yes; reject = no }))
    return {
      renew: (session = renewed) => resolve({ data: { changed: true, ...session } }),
      fail: (status: number) => reject({ isAxiosError: true, response: { status } }),
    }
  }
  const first = defer()
  const stop = startSessionRefresh(() => current, expired, changed)
  return { first, defer, stop, post, expired, changed, signOut, signIn, current: () => current }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('sidebar session refresh', () => {
  it('keeps the authenticated token when an earlier anonymous registration finishes', () => {
    const initial = authReducer(undefined, { type: 'init' })
    const guest = authReducer(initial, register('guest-session'))
    expect(guest.session_jwt).toBe('guest-session')
    expect(authReducer(guest, register('second-guest-session'))).toBe(guest)
    const authenticated = authReducer(initial, login(alice))
    expect(authReducer(authenticated, register('late-guest-session'))).toBe(authenticated)
  })

  const transitions = ['logout', 'switch', 'same-account relogin', 'identical login'] as const
  for (const transition of transitions) {
    it.each(['renew', '401', '403'])('ignores a delayed %s after ' + transition, async outcome => {
      const s = setup()
      if (transition === 'logout' || transition === 'same-account relogin') s.signOut()
      if (transition === 'switch') s.signIn(bob)
      if (transition === 'same-account relogin' || transition === 'identical login') s.signIn(alice)
      const owner = s.current()
      if (outcome === 'renew') s.first.renew()
      else s.first.fail(Number(outcome))
      await vi.advanceTimersByTimeAsync(0)
      expect(s.current()).toBe(owner)
      expect(s.changed).not.toHaveBeenCalled()
      expect(s.expired).not.toHaveBeenCalled()
    })
  }

  it('renews the active session once while an earlier tick is pending', async () => {
    const s = setup()
    await vi.advanceTimersByTimeAsync(interval)
    expect(s.post).toHaveBeenCalledTimes(1)
    s.first.renew()
    await vi.advanceTimersByTimeAsync(0)
    expect(s.changed).toHaveBeenCalledExactlyOnceWith(renewed)
    expect(s.current()).toMatchObject({ ...renewed, is_authenticated: true })
    const next = s.defer()
    await vi.advanceTimersByTimeAsync(interval)
    next.fail(403)
    await vi.advanceTimersByTimeAsync(0)
    expect(s.current().is_authenticated).toBe(false)
    expect(s.expired).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(interval)
    expect(s.post).toHaveBeenCalledTimes(2)
  })

  it('allows the new session to refresh independently of an old pending request', async () => {
    const s = setup()
    s.signIn(bob)
    const second = s.defer()
    await vi.advanceTimersByTimeAsync(interval)
    s.first.fail(401)
    await vi.advanceTimersByTimeAsync(interval)
    expect(s.post).toHaveBeenCalledTimes(2)
    expect(s.expired).not.toHaveBeenCalled()
    const renewedBob = { ...bob, session_jwt: 'renewed-b' }
    second.renew(renewedBob)
    await vi.advanceTimersByTimeAsync(0)
    expect(s.changed).toHaveBeenCalledExactlyOnceWith(renewedBob)
  })

  it('discards a refresh for another profile and retries after a network failure', async () => {
    const s = setup()
    s.first.renew(bob)
    await vi.advanceTimersByTimeAsync(0)
    const second = s.defer()
    await vi.advanceTimersByTimeAsync(interval)
    second.fail(503)
    await vi.advanceTimersByTimeAsync(0)
    expect(s.current()).toMatchObject(alice)
    expect(s.expired).not.toHaveBeenCalled()
    expect(s.changed).not.toHaveBeenCalled()
    const third = s.defer()
    await vi.advanceTimersByTimeAsync(interval)
    third.renew()
    await vi.advanceTimersByTimeAsync(0)
    expect(s.changed).toHaveBeenCalledExactlyOnceWith(renewed)
  })

  it('ignores an outstanding response and clears the timer on unmount', async () => {
    const s = setup()
    s.stop()
    s.first.renew()
    await vi.advanceTimersByTimeAsync(interval)
    expect(s.post).toHaveBeenCalledTimes(1)
    expect(s.changed).not.toHaveBeenCalled()
  })
})

import axios from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadBillingInfo } from '../api/billing'
import notifications from '../api/notifications'
import { startNotificationPolling } from '../../services/notificationService'
import { markAsDelivered, setNotifications } from '../../state/notifications/reducer'
import { setBillingInfo } from '../../state/billing/reducer'
import type { Notification, NotificationsResponse } from '../../types/notifications'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(yes => { resolve = yes })
  return { promise, resolve }
}

const item = (profile_id: string): Notification => ({
  id: 'item-' + profile_id, profile_id, delivered_at: null, executed_at: null,
  content: { type: 'TOAST', message: 'Synthetic notification' }, created_at: '', updated_at: '',
})

beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('account-specific sidebar responses', () => {
  it('drops billing from the previous account and preserves the current account response and telemetry', async () => {
    const first = deferred<{ data: object }>()
    const get = vi.spyOn(axios, 'get').mockImplementationOnce(() => first.promise)
    const dispatch = vi.fn()
    const loaded = vi.fn()
    let account = 'a'
    const old = loadBillingInfo(() => account === 'a', dispatch, loaded)
    account = 'b'
    get.mockResolvedValueOnce({ data: { credits: 2, subscribed: true, stripe_customer_id: 'current' } })
    await loadBillingInfo(() => account === 'b', dispatch, loaded)
    first.resolve({ data: { credits: 1, subscribed: false, stripe_customer_id: 'prior' } })
    await old
    expect(dispatch).toHaveBeenCalledExactlyOnceWith(setBillingInfo({
      credits: 2, isSubscribed: true, isEnterpriseCustomer: false, stripeCustomerId: 'current', infoLoaded: true,
    }))
    expect(loaded).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('discards an old notification fetch before delivering or displaying it', async () => {
    const first = deferred<NotificationsResponse>()
    vi.spyOn(notifications, 'getNotifications').mockReturnValueOnce(first.promise)
    const delivered = vi.spyOn(notifications, 'markDelivered')
    const dispatch = vi.fn()
    let current = true
    const stop = startNotificationPolling(dispatch, 'a', () => current)
    current = false
    first.resolve({ success: true, notifications: [item('a')] })
    await vi.advanceTimersByTimeAsync(0)
    expect(dispatch).not.toHaveBeenCalled()
    expect(delivered).not.toHaveBeenCalled()
    stop()
  })

  it('keeps acknowledgments and notification contents scoped to their polling session', async () => {
    const ack = deferred<{ success: boolean }>()
    const fetch = vi.spyOn(notifications, 'getNotifications')
    fetch.mockResolvedValueOnce({ success: true, notifications: [item('a')] })
    const delivered = vi.spyOn(notifications, 'markDelivered').mockReturnValueOnce(ack.promise)
    const dispatch = vi.fn()
    const stop = startNotificationPolling(dispatch, 'a', () => true)
    await vi.advanceTimersByTimeAsync(0)
    expect(dispatch).toHaveBeenCalledExactlyOnceWith(setNotifications([item('a')]))
    stop()
    dispatch.mockClear()
    fetch.mockResolvedValueOnce({ success: true, notifications: [item('a'), item('b')] })
    delivered.mockResolvedValueOnce({ success: true })
    const nextStop = startNotificationPolling(dispatch, 'b', () => true)
    ack.resolve({ success: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(dispatch.mock.calls.map(call => call[0])).toEqual([
      setNotifications([item('b')]), markAsDelivered(item('b').id),
    ])
    expect(delivered.mock.calls.map(call => call[0])).toEqual([item('a').id, item('b').id])
    nextStop()
  })
})

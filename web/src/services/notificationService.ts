import type { AppDispatch } from '../state/store'
import { setNotifications, markAsDelivered } from '../state/notifications/reducer'
import notificationsAPI from '../app/api/notifications'

export function startNotificationPolling(
  dispatch: AppDispatch,
  profileId: string,
  isCurrent: () => boolean,
) {
  let active = true
  const ownsPoll = () => active && isCurrent()
  const poll = async () => {
    if (!ownsPoll()) return
    try {
      const response = await notificationsAPI.getNotifications()
      if (!ownsPoll() || !response.success) return
      const notifications = response.notifications.filter(item => item.profile_id === profileId)
      if (!notifications.length) return
      dispatch(setNotifications(notifications))
      await Promise.all(notifications.map(async item => {
        if (item.delivered_at || !ownsPoll()) return
        await notificationsAPI.markDelivered(item.id)
        if (ownsPoll()) dispatch(markAsDelivered(item.id))
      }))
    } catch {
      if (ownsPoll()) console.warn('Unable to load or acknowledge notifications')
    }
  }

  void poll()
  const interval = setInterval(poll, 5 * 60 * 1000)
  return () => {
    active = false
    clearInterval(interval)
  }
}

import type { AuthState } from '../../state/auth/reducer'
import auth from './auth'

type RenewedSession = Required<Pick<AuthState, 'session_jwt' | 'profile_id' | 'email'>>

export function startSessionRefresh(
  getAuth: () => AuthState,
  onExpired: () => void,
  onRenewed: (session: RenewedSession) => void,
) {
  let active = true
  let pending: AuthState | undefined

  const refresh = async () => {
    const owner = getAuth()
    if (!owner.is_authenticated || !owner.session_jwt || pending === owner) return
    pending = owner
    try {
      const response = await auth.refresh()
      // Read Redux directly: logout and another login can both happen before React rerenders.
      if (!active || getAuth() !== owner) return
      if (response.expired) {
        onExpired()
      } else if (response.changed && response.profile_id === owner.profile_id && response.session_jwt) {
        const { session_jwt, profile_id, email } = response
        onRenewed({ session_jwt, profile_id, email })
      }
    } finally {
      if (pending === owner) pending = undefined
    }
  }

  const timer = setInterval(refresh, 10 * 60 * 1000)
  void refresh()
  return () => {
    active = false
    clearInterval(timer)
  }
}

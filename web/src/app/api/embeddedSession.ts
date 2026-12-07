type EmbedLogin = { session_jwt: string; profile_id: string; email: string }
type EmbedPhase = 'checking' | 'unavailable' | 'ready'

function claims(token: string) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(payload))
  } catch {
    return null
  }
}

function expiresAt(token: string): number {
  const expiry = claims(token)?.exp
  return Number.isSafeInteger(expiry) ? expiry * 1000 : 0
}

export function previouslyEmbedded(session?: string): boolean {
  if (!session) return false
  const payload = claims(session)
  return payload?.isEmbedded === true || payload?.device_id === 'embedded'
}

// Only the server verifies signatures. Expiry is used locally to hide a session on time.
export function observeEmbeddedSession(
  readToken: () => Promise<string | null>,
  exchange: (token: string, signal: AbortSignal) => Promise<EmbedLogin | undefined>,
  clear: (phase: 'checking' | 'unavailable') => void,
  accept: (session: EmbedLogin) => void,
) {
  let active = true
  let checking = false
  let owner: string | null = null
  let phase: EmbedPhase = 'checking'
  let controller: AbortController | undefined
  let expiryTimer: ReturnType<typeof setTimeout> | undefined

  const reset = (next: 'checking' | 'unavailable') => {
    controller?.abort()
    clearTimeout(expiryTimer)
    phase = next
    clear(next)
  }
  const start = async (token: string) => {
    reset('checking')
    const request = new AbortController()
    controller = request
    try {
      const result = await exchange(token, request.signal)
      if (!active || request.signal.aborted) return
      if (!result?.session_jwt || !result.profile_id || !result.email) throw Error()
      // The host may change account while the HTTP exchange is in flight.
      const latest = await readToken()
      if (!active || request.signal.aborted) return
      if (latest !== token) {
        owner = null
        reset('unavailable')
        return
      }
      const remaining = Math.min(expiresAt(token), expiresAt(result.session_jwt)) - Date.now()
      if (remaining <= 0) throw Error()
      phase = 'ready'
      accept(result)
      expiryTimer = setTimeout(() => reset('unavailable'), Math.min(remaining, 2147483647))
    } catch {
      if (active && !request.signal.aborted) reset('unavailable')
    }
  }
  const check = async () => {
    if (!active || checking) return
    checking = true
    try {
      const token = await readToken()
      if (!active) return
      if (!token || expiresAt(token) <= Date.now()) {
        owner = null
        if (phase !== 'unavailable') reset('unavailable')
      } else if (token !== owner) {
        owner = token
        void start(token)
      }
    } catch {
      if (active) {
        owner = null
        if (phase !== 'unavailable') reset('unavailable')
      }
    } finally {
      checking = false
    }
  }
  void check()
  const timer = setInterval(check, 1000)
  window.addEventListener('focus', check)
  window.addEventListener('pageshow', check)
  return () => {
    active = false
    controller?.abort()
    clearTimeout(expiryTimer)
    clearInterval(timer)
    window.removeEventListener('focus', check)
    window.removeEventListener('pageshow', check)
  }
}

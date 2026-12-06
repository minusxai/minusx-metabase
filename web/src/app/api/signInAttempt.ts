// Each request belongs to one version of the form and one Redux auth session.
export function createSignInAttempt(getSession: () => object) {
  let active: AbortController | undefined
  const cancel = () => {
    active?.abort()
    active = undefined
  }
  const begin = () => {
    cancel()
    const owner = getSession()
    const request = new AbortController()
    active = request
    return {
      signal: request.signal,
      isCurrent: () => !request.signal.aborted && getSession() === owner,
    }
  }
  return { begin, cancel }
}

import type { Middleware } from '@reduxjs/toolkit'
import type { AuthState } from './auth/reducer'

const generationKey = 'sidebar:session-generation'
const rootKey = 'persist:root'
const initial = 'initial'
type BrowserStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function createSessionPersistence(disk: BrowserStorage | undefined, invalidate: () => void, omitted: string[]) {
  const readGeneration = () => disk?.getItem(generationKey) || initial
  let generation = readGeneration()
  let invalid = false
  const dataKey = () => rootKey + ':' + generation
  const isCurrent = () => {
    if (!invalid && generation !== readGeneration()) {
      invalid = true
      invalidate()
    }
    return !invalid
  }

  const storage = {
    async getItem(_key: string) {
      if (!disk || !isCurrent()) return null
      let value = disk.getItem(dataKey())
      // Existing installations used a single shared key. Old tabs may keep writing it.
      if (value === null && generation === initial) {
        value = disk.getItem(rootKey)
        try {
          disk.setItem(dataKey(), value ?? '{}')
        } catch (error) {
          if (value === null) throw error
          // A large legacy snapshot may fit only once in this storage partition.
          disk.removeItem(rootKey)
          try {
            disk.setItem(dataKey(), value)
          } catch (migrationError) {
            disk.setItem(rootKey, value)
            throw migrationError
          }
        }
        if (value !== null) disk.removeItem(rootKey)
      }
      return isCurrent() ? value : null
    },
    async setItem(_key: string, value: string) {
      if (disk && isCurrent()) disk.setItem(dataKey(), value)
    },
    async removeItem(_key: string) {
      if (disk && isCurrent()) disk.removeItem(dataKey())
    },
  }

  const middleware: Middleware = api => next => action => {
    if (!disk) return next(action)
    const type = (action as { type?: string }).type
    if (!isCurrent()) return
    if (type !== 'logout' && type !== 'auth/login' && type !== 'upload_state') return next(action)
    const prior = api.getState().auth as AuthState
    const result = next(action)
    const state = api.getState()
    const current = state.auth as AuthState
    if (type !== 'logout' && prior.is_authenticated === current.is_authenticated &&
        prior.profile_id === current.profile_id && prior.session_jwt === current.session_jwt) return result
    if (!isCurrent()) return result

    // Persist an immediate snapshot so reloads between dispatch and redux-persist's
    // deferred flush see a consistent session. Older tabs only know their own data key.
    const old = dataKey()
    const fresh = crypto.randomUUID()
    const serialized: Record<string, string> = {}
    for (const key of Object.keys(state)) {
      if (!omitted.includes(key)) serialized[key] = JSON.stringify(state[key])
    }
    const newKey = rootKey + ':' + fresh
    try {
      disk.setItem(newKey, JSON.stringify(serialized))
    } catch {
      // A full browser storage can hold only one copy. Preserve enough for a
      // consistent reload even when the historical chat no longer fits.
      disk.removeItem(old)
      disk.removeItem(rootKey)
      disk.setItem(newKey, JSON.stringify({ auth: serialized.auth, _persist: serialized._persist }))
    }
    if (!isCurrent()) {
      disk.removeItem(newKey)
      return result
    }
    try {
      disk.setItem(generationKey, fresh)
    } catch {
      disk.removeItem(old)
      disk.setItem(generationKey, fresh)
    }
    generation = fresh
    disk.removeItem(old)
    disk.removeItem(rootKey)
    return result
  }
  return { storage, middleware, isCurrent }
}

export function availableStorage(): Storage | undefined {
  try {
    const storage = window.localStorage
    storage.getItem(generationKey)
    if (!storage.length) {
      // Some browser privacy modes expose an always-empty, read-only Storage.
      const probe = 'sidebar:storage-probe'
      storage.setItem(probe, '1')
      storage.removeItem(probe)
    }
    return storage
  } catch {
    // Sandboxed or storage-blocked frames can still use an in-memory session.
    return undefined
  }
}

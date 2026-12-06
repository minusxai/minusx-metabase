import { configureStore } from '@reduxjs/toolkit'
import { persistReducer, persistStore } from 'redux-persist'
import { describe, expect, it, vi } from 'vitest'
import { createSessionPersistence } from '../../state/sessionPersistence'

const guest = { is_authenticated: false, profile_id: '', session_jwt: '' }
const a = { is_authenticated: true, profile_id: 'a', session_jwt: 'session-a' }
const b = { is_authenticated: true, profile_id: 'b', session_jwt: 'session-b' }
const initial = { auth: guest, chat: '', setting: 0 }
const legacy = JSON.stringify({
  auth: JSON.stringify(a), chat: JSON.stringify('a-chat'), setting: '0',
  _persist: JSON.stringify({ version: 71, rehydrated: true }),
})

function setup() {
  const values = new Map<string, string>([['persist:root', legacy]])
  const disk = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, value: string) => { values.set(k, value) },
    removeItem: (k: string) => { values.delete(k) },
  }
  const open = () => {
    const invalidate = vi.fn()
    const guard = createSessionPersistence(disk, invalidate, [])
    const reducer = (state = initial, action: { type: string }) => {
      if (action.type === 'logout') return initial
      if (action.type === 'auth/login') return { ...initial, auth: b }
      if (action.type === 'edit') return { ...state, setting: state.setting + 1 }
      return state
    }
    const store = configureStore({
      reducer: persistReducer({key: 'root', version: 71, storage: guard.storage}, reducer),
      middleware: get => get({ serializableCheck: false }).concat(guard.middleware),
    })
    let ready!: () => void
    const hydrated = new Promise<void>(resolve => { ready = resolve })
    const persistor = persistStore(store, undefined, ready)
    return { store, guard, invalidate, persistor, hydrated }
  }
  return { open, disk }
}

describe('sidebar browser storage shared by multiple tabs', () => {
  for (const boundary of ['auth/login', 'logout']) {
    it('preserves the current account after ' + boundary + ' and obsolete queued writes', async () => {
      const { open, disk } = setup()
      const first = open(), second = open()
      await Promise.all([first.hydrated, second.hydrated])
      expect(second.store.getState().auth).toEqual(a)
      expect(second.store.getState().chat).toBe('a-chat')
      second.store.dispatch({type: 'edit'}) // write queued, storage event has not arrived
      first.store.dispatch({type: boundary})
      const immediate = open()
      await immediate.hydrated
      expect(immediate.store.getState().auth).toEqual(boundary === 'logout' ? guest : b)
      await second.persistor.flush()
      expect(second.invalidate).toHaveBeenCalledOnce()
      second.store.dispatch({type: 'auth/login'})
      // A pre-update tab still writes the legacy key after the authenticated boundary.
      disk.setItem('persist:root', legacy)
      first.store.dispatch({type: 'edit'})
      await first.persistor.flush()
      const later = open()
      await later.hydrated
      expect(later.store.getState()).toMatchObject({
        auth: boundary === 'logout' ? guest : b, chat: '', setting: 1,
      })
    })
  }

  it('rejects obsolete rehydration between an asynchronous read and reducer application', async () => {
    const { open } = setup()
    const first = open()
    await first.hydrated
    const loading = open()
    first.store.dispatch({type: 'logout'})
    await loading.hydrated
    expect(loading.invalidate).toHaveBeenCalledOnce()
    expect(loading.store.getState().auth).toEqual(guest)
    expect(loading.store.getState().chat).toBe('')
  })
})

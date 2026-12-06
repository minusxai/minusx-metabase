import { beforeEach, describe, expect, it, vi } from 'vitest'
import { intelligentThreadStart } from '../../helpers/threadHistory'
import { dispatch } from '../../state/dispatch'
import type { RootState } from '../../state/store'
import { queryURL } from '../rpc'

vi.mock('../rpc', () => ({ queryURL: vi.fn() }))
vi.mock('../../state/dispatch', () => ({ dispatch: vi.fn() }))
vi.mock('../../state/chat/reducer', () => ({
  startNewThread: () => ({ type: 'start' }),
  cloneThreadFromHistory: () => ({ type: 'clone' }),
}))

beforeEach(() => vi.clearAllMocks())

describe('startup thread selection', () => {
  for (const change of ['account', 'thread', 'first message', 'none']) {
    for (const outcome of ['success', 'failure']) {
      it(`handles ${outcome} after ${change}`, async () => {
        const initial = { id: 'first', messages: [] as string[] }
        const second = { id: 'second', messages: [] as string[] }
        let state = { auth: { profile_id: 'a' }, chat: { activeThread: 0, threads: [initial, second] } }
        let settle!: () => void
        vi.mocked(queryURL).mockImplementationOnce(() => new Promise((resolve, reject) => {
          settle = () => outcome === 'success'
            ? resolve('https://example.test/#' + btoa(JSON.stringify({ dataset_query: { native: { query: 'sample' } } })))
            : reject(new Error('fixture lookup failed'))
        }))
        const startup = intelligentThreadStart(() => state as unknown as RootState)
        if (change === 'account') state = { ...state, auth: { profile_id: 'b' } }
        if (change === 'thread') state = { ...state, chat: { ...state.chat, activeThread: 1 } }
        if (change === 'first message') {
          state = { ...state, chat: { ...state.chat, threads: [{ ...initial, messages: ['hello'] }, second] } }
        }
        settle()
        expect(await startup).toEqual({ restored: false })
        expect(dispatch).toHaveBeenCalledTimes(change === 'none' ? 1 : 0)
        if (change === 'none') expect(dispatch).toHaveBeenCalledWith({ type: 'start' })
      })
    }
  }
})

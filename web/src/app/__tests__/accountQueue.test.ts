import { configureStore } from '@reduxjs/toolkit'
import { createApi } from '@reduxjs/toolkit/query'
import { describe, expect, it, vi } from 'vitest'
import axios from 'axios'
import authReducer, { login } from '../../state/auth/reducer'
import { createConcurrencyBaseQuery } from '../api/concurrency'

vi.mock('axios', () => ({ default: vi.fn() }))

describe('authenticated API queue', () => {
  it.each(['different account', 'identical login'])(
    'drops a queued write and an in-flight response after a %s', async transition => {
      const query = createApi({
        baseQuery: createConcurrencyBaseQuery('https://api.example.test', 1),
        endpoints: build => ({
          save: build.mutation<string, string>({ query: body => ({ url: 'item', method: 'POST', body }) }),
        }),
      })
      const store = configureStore({
        reducer: { auth: authReducer, [query.reducerPath]: query.reducer },
        middleware: getDefault => getDefault().concat(query.middleware),
      })
      const signIn = (id: string) => store.dispatch(login({ profile_id: id, session_jwt: 'token-' + id }))
      const send = (data: string) => store.dispatch(query.endpoints.save.initiate(data)).unwrap()
      signIn('a')
      const transport = vi.mocked(axios)
      transport.mockReset()
      let started!: () => void
      const launched = new Promise<void>(resolve => { started = resolve })
      let finish!: (value: { data: string }) => void
      transport.mockImplementationOnce(() => {
        started()
        return new Promise(resolve => { finish = resolve })
      })
      const first = send('in-flight old value')
      await launched
      const queued = send('queued old value')
      signIn(transition === 'different account' ? 'b' : 'a')
      transport.mockResolvedValueOnce({ data: 'current response' })
      const current = send('current value')
      finish({ data: 'old response' })
      const results = await Promise.allSettled([first, queued, current])
      expect(results).toMatchObject([
        { status: 'rejected', reason: { status: 'CANCELLED' } },
        { status: 'rejected', reason: { status: 'CANCELLED' } },
        { status: 'fulfilled', value: 'current response' },
      ])
      expect(transport).toHaveBeenCalledTimes(2)
      expect(transport).toHaveBeenNthCalledWith(1, expect.objectContaining({ data: 'in-flight old value' }))
      expect(transport).toHaveBeenNthCalledWith(2, expect.objectContaining({ data: 'current value' }))
      store.dispatch(query.util.resetApiState())
    },
  )
})

import type { BaseQueryFn } from '@reduxjs/toolkit/query'
import pLimit from 'p-limit'
import axios from 'axios'
import type { RootState } from '../../state/store'

const limiters = new Map<string, ReturnType<typeof pLimit>>()

export function createConcurrencyBaseQuery(
  baseUrl: string,
  concurrency?: number,
): BaseQueryFn<any, unknown, unknown> {
  const key = `${baseUrl}_${concurrency}`
  if (concurrency && !limiters.has(key)) limiters.set(key, pLimit(concurrency))
  const limiter = limiters.get(key)

  return async ({ url, method = 'GET', body, params, idempotencyKey }, api) => {
    const getAuth = () => (api.getState() as RootState).auth
    const owner = getAuth()
    const isCurrent = () => owner.is_authenticated && getAuth() === owner && !api.signal.aborted
    const discarded = { error: { status: 'CANCELLED', data: 'Session changed or request cancelled' } }
    const request = async () => {
      // The limiter can release an old write after a different user has signed in.
      if (!isCurrent()) return discarded
      try {
        const result = await axios({
          url: `${baseUrl}/${url}`, method, data: body, params, signal: api.signal,
          headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        })
        return isCurrent() ? { data: result.data } : discarded
      } catch (error: any) {
        if (!isCurrent()) return discarded
        return { error: { status: error.response?.status, data: error.response?.data || error.message } }
      }
    }
    return limiter ? limiter(request) : request()
  }
}

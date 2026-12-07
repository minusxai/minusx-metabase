import { configureStore } from '@reduxjs/toolkit'
import axios from 'axios'
import { expect, it, vi } from 'vitest'
import { atlasApi } from '../api/atlasApi'

vi.mock('axios', () => ({ default: vi.fn() }))
vi.mock('../../constants', () => ({ configs: { ATLAS_BASE_URL: 'https://example.invalid/atlas' } }))

it('preserves an action key on transport and never retries an ambiguous write', async () => {
  const session = { is_authenticated: true }
  const store = configureStore({
    reducer: { auth: () => session, [atlasApi.reducerPath]: atlasApi.reducer },
    middleware: getDefault => getDefault().concat(atlasApi.middleware),
  })
  const transport = vi.mocked(axios)
  transport.mockResolvedValue({ data: {} })
  try {
    const first = crypto.randomUUID()
    const execute = { assetIds: ['fixture'], isForced: true, idempotencyKey: first }
    await store.dispatch(atlasApi.endpoints.executeJob.initiate(execute)).unwrap()
    await store.dispatch(atlasApi.endpoints.executeJob.initiate(execute)).unwrap()
    for (const invocation of [1, 2]) {
      expect(transport).toHaveBeenNthCalledWith(invocation, expect.objectContaining({
        method: 'POST', headers: { 'Idempotency-Key': first },
      }))
    }
    const next = crypto.randomUUID()
    await store.dispatch(atlasApi.endpoints.executeJob.initiate({ ...execute, idempotencyKey: next })).unwrap()
    expect(transport).toHaveBeenLastCalledWith(expect.objectContaining({ headers: { 'Idempotency-Key': next } }))

    for (const status of [409, 502]) {
      const send = { runId: 7, idempotencyKey: crypto.randomUUID() }
      transport.mockRejectedValueOnce({ response: { status, data: 'Confirm the outcome' } })
      await expect(store.dispatch(atlasApi.endpoints.sendJobEmail.initiate(send)).unwrap())
        .rejects.toMatchObject({ status })
      expect(transport).toHaveBeenLastCalledWith(expect.objectContaining({
        method: 'POST', url: 'https://example.invalid/atlas/../jobs/7/send_email',
        headers: { 'Idempotency-Key': send.idempotencyKey },
      }))
    }
    expect(transport).toHaveBeenCalledTimes(5)
  } finally {
    store.dispatch(atlasApi.util.resetApiState())
  }
})

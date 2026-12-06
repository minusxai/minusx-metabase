import { describe, expect, it, vi } from 'vitest'
import { createAPI } from '../../../../apps/src/metabase/helpers/metabaseAPIConcurrency'

const { fetchData } = vi.hoisted(() => ({ fetchData: vi.fn() }))
vi.mock('web', () => ({ RPCs: { fetchData }, processMetadata: vi.fn() }))

describe('BI session reads', () => {
  it('reads the same object again across account changes, including overlapping requests', async () => {
    const read = createAPI<{ id: number }>('/api/example/{{id}}')
    let finishFirst!: (value: string) => void
    fetchData.mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve }))
    fetchData.mockResolvedValueOnce('second user').mockResolvedValueOnce('new permissions')

    const first = read({ id: 1 })
    await expect(read({ id: 1 })).resolves.toBe('second user')
    finishFirst('first user')
    await expect(first).resolves.toBe('first user')
    await expect(read.refresh({ id: 1 })).resolves.toBe('new permissions')
    expect(fetchData).toHaveBeenCalledTimes(3)
  })
})

it('drops a cancelled tool request while it is waiting for a host request slot', async () => {
  fetchData.mockClear()
  const write = createAPI<{ id: number }>('/api/fixture/{{id}}', 'PUT', { max_concurrency: 1 })
  let release!: () => void
  fetchData.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve }))
  const inFlight = write({ id: 1 })
  const controller = new AbortController()
  const queued = write({ id: 2 }, controller.signal)
  controller.abort()
  release()
  await inFlight
  await expect(queued).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetchData).toHaveBeenCalledTimes(1)
})

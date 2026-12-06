import { afterEach, expect, it, vi } from 'vitest'
import { isDevelopmentTurn, isParentMessage } from '../parentBridge'
import { sendMessage } from '../sendMessage'

vi.mock('../../helpers/origin', () => ({ getOrigin: () => 'https://application.example.test' }))
vi.mock('../../tracking', () => ({ captureEvent: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

it.each([
  ['https://host.example.test', 'https://host.example.test', 'https://host.example.test'],
  ['https://bridge.example.test', 'https://bridge.example.test', 'https://bridge.example.test'],
  ['null', 'null', '*'],
  [undefined, 'https://host.example.test', '*'],
])('accepts typed replies from the actual host (%s)', async (known, origin, target) => {
  const parent = { postMessage: vi.fn() }
  const sidebar = { parent, location: { ancestorOrigins: known ? [known] : undefined },
    addEventListener: vi.fn(), removeEventListener: vi.fn() }
  vi.stubGlobal('window', sidebar)
  const pending = sendMessage('queryURL', [])
  const [request, destination] = parent.postMessage.mock.calls[0]
  expect(destination).toBe(target)
  const handler = sidebar.addEventListener.mock.calls[0][1]
  const response = { id: request.id, type: 'success', response: 'synthetic' }

  handler({ source: {}, origin, data: response })
  if (known) handler({ source: parent, origin: 'https://other.example.test', data: response })
  handler({ source: parent, origin, data: { ...response, id: request.id + 1 } })
  handler({ source: parent, origin, data: { ...response, type: 'STATE_SYNC' } })
  expect(sidebar.removeEventListener).not.toHaveBeenCalled()

  handler({ source: parent, origin, data: response })
  await expect(pending).resolves.toEqual(response)
  expect(sidebar.removeEventListener).toHaveBeenCalledWith('message', handler)
})

it('accepts the parent’s error and ignores messages to a top-level sidebar', async () => {
  const parent = { postMessage: vi.fn() }
  const sidebar = { parent, location: { ancestorOrigins: [] }, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  vi.stubGlobal('window', sidebar)
  const pending = sendMessage('queryURL', [])
  const response = { id: parent.postMessage.mock.calls[0][0].id, type: 'error', error: { message: 'synthetic' } }
  sidebar.addEventListener.mock.calls[0][1]({ source: parent, origin: 'null', data: response })
  await expect(pending).resolves.toEqual(response)
  vi.stubGlobal('window', { ...sidebar, get parent() { return this } })
  expect(isParentMessage(new MessageEvent('message'))).toBe(false)
})

it('reserves incoming external turns for a development parent', () => {
  const host = 'https://host.example.test'
  const parent = new EventTarget()
  vi.stubGlobal('window', { parent, location: { ancestorOrigins: [host] } })
  const event = new MessageEvent('message', {
    data: { type: 'CROSS_TAB_REQUEST', message: 'synthetic', uuid: 'test' }, origin: host,
  })
  Object.defineProperty(event, 'source', { value: parent })
  expect(isDevelopmentTurn(event, false)).toBe(false)
  expect(isDevelopmentTurn(event, true)).toBe(true)
  expect(isDevelopmentTurn(new MessageEvent('message', { data: event.data, origin: host }), true)).toBe(false)
})

import { beforeEach, expect, it, vi } from 'vitest'
import { useAppFromExternal } from '../sidechat'

const { dispatch, getState, subscribe, image, text } = vi.hoisted(() => ({
  dispatch: vi.fn(), getState: vi.fn(), subscribe: vi.fn(), image: vi.fn(), text: vi.fn(),
}))
vi.mock('../../state/dispatch', () => ({ dispatch }))
vi.mock('../../state/chat/reducer', () => ({ addUserMessage: (message: unknown) => message }))
vi.mock('../../state/store', () => ({ getState, store: { subscribe } }))
vi.mock('../../helpers/app', () => ({ getApp: () => ({ actionController: { getOutputAsImage: image, getOutputAsText: text } }) }))

beforeEach(() => vi.resetAllMocks())

function setup() {
  const messages: {role: string, content: object}[] = []
  const thread = { messages, id: 'first', status: 'PLANNING', interrupted: false }
  const state = { auth: { is_authenticated: true }, chat: { activeThread: 0, threads: [thread] } }
  getState.mockReturnValue(state)
  dispatch.mockImplementation(({content}) => messages.push({ role: 'user', content }))
  const unsubscribe = vi.fn()
  subscribe.mockReturnValue(unsubscribe)
  const reply = vi.fn()
  useAppFromExternal({text: 'synthetic'}, reply)
  const change = () => subscribe.mock.calls[0][0]()
  return { state, thread, reply, change, unsubscribe }
}

it('delivers only the finished initiating turn to its requester', async () => {
  const { thread, reply, change, unsubscribe } = setup()
  expect(image).not.toHaveBeenCalled()
  image.mockResolvedValue(null)
  text.mockResolvedValue('synthetic output')
  thread.status = 'FINISHED'
  change()
  await vi.waitFor(() => expect(reply).toHaveBeenCalledWith({type: 'DEFAULT', text: 'synthetic output', images: []}))
  expect(unsubscribe).toHaveBeenCalledOnce()
})

it.each(['account', 'thread', 'turn', 'abort'])('drops the pending image on %s changes', async boundary => {
  let finish!: (v: string) => void
  image.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const { state, thread, reply, change, unsubscribe } = setup()
  thread.status = 'FINISHED'
  change()
  if (boundary === 'account') state.auth = { ...state.auth }
  if (boundary === 'thread') state.chat.activeThread = 1
  if (boundary === 'turn') thread.messages.push({role: 'user', content: {}})
  if (boundary === 'abort') thread.interrupted = true
  change()
  expect(reply).toHaveBeenCalledWith(null)
  finish('stale')
  await Promise.resolve()
  expect(text).not.toHaveBeenCalled()
  expect(reply).toHaveBeenCalledOnce()
  expect(unsubscribe).toHaveBeenCalledOnce()
})

it('drops a late text read across a temporary thread switch', async () => {
  let finish!: (v: string) => void
  image.mockResolvedValue(null)
  text.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const { state, thread, reply, change } = setup()
  thread.status = 'FINISHED'
  change()
  await Promise.resolve()
  state.chat.activeThread = 1
  change()
  state.chat.activeThread = 0
  finish('stale')
  await Promise.resolve()
  expect(reply.mock.calls).toEqual([[null]])
})

import { configureStore, type UnknownAction } from '@reduxjs/toolkit'
import { beforeEach, expect, it, vi } from 'vitest'
import chat, { abortPlan, addUserMessage, startNewThread, switchToThread } from '../../state/chat/reducer'
import auth, { login } from '../../state/auth/reducer'
import { plannerListener } from '../../planner/planner'

const io = vi.hoisted(() => {
  vi.stubGlobal('window', {})
  return {
    getState: vi.fn(), dispatch: vi.fn(), planner: vi.fn(), runAction: vi.fn(),
    config: vi.fn(), toast: vi.fn(), post: vi.fn(),
  }
})
vi.mock('../../state/store', () => ({ getState: io.getState }))
vi.mock('../../state/dispatch', () => ({ dispatch: io.dispatch }))
vi.mock('../../state/settings/reducer', () => ({ usesV2Planner: () => true }))
vi.mock('../../helpers/utils', () => ({ getUniqueString: () => 'synthetic', sleep: (ms: number) => new Promise(resolve => setTimeout(resolve, ms)) }))
vi.mock('../../helpers/origin', () => ({ getParsedIframeInfo: () => ({ r: 'test' }) }))
vi.mock('../../constants', () => ({ configs: {} }))
vi.mock('../../helpers/app', () => ({ getApp: () => ({
  getState: async () => ({}), getPlannerConfig: io.config, actionController: { runAction: io.runAction },
}) }))
vi.mock('../../planner/utils', () => ({ getLLMContextFromState: () => ({ context: [], meta: {} }) }))
vi.mock('../../helpers/LLM', () => ({ planActions: vi.fn() }))
vi.mock('../../helpers/LLM/remote', () => ({ planActionsRemoteV2: io.planner }))
vi.mock('../toast', () => ({ toast: io.toast }))
vi.mock('axios', () => ({ default: { post: io.post }, isAxiosError: () => false }))

function makeStore() {
  const reduce = (state: {chat: ReturnType<typeof chat>, auth: ReturnType<typeof auth>, settings: {}} | undefined, action: UnknownAction) => {
    if (action.type === 'logout' || action.type === 'embed/session-cleared') state = undefined
    return { chat: chat(state?.chat, action), auth: auth(state?.auth, action), settings: {} }
  }
  const store = configureStore({ reducer: reduce, middleware: defaults => defaults().prepend(plannerListener.middleware) })
  io.getState.mockImplementation(store.getState)
  io.dispatch.mockImplementation(store.dispatch)
  return store
}
function deferred<T>() {
  let resolve!: (x: T) => void
  let reject!: (x: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const message = () => addUserMessage({ content: { type: 'DEFAULT', text: 'synthetic', images: [] }, debug: {} })
const turn = (profile_id: string) => login({ profile_id, session_jwt: 'synthetic' })
const tool = (id: string) => ({ id, type: 'function', function: { name: 'fixture', arguments: '{}' } })
const pending = { pending_tool_calls: [tool('one'), tool('two')], tasks_id: 'old-request' }
const completed = { completed_tool_calls: [[[tool('done'), { tool_call_id: 'done', content: 'synthetic' }]]] }
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
  vi.resetAllMocks()
  io.config.mockResolvedValue({ type: 'simple' })
  io.runAction.mockResolvedValue({ type: 'BLANK', content: 'result' })
})

it.each(['thread', 'account', 'same-account relogin', 'direct profile change', 'embedded identity cleared', 'abort'])(
  'drops a delayed planner reply across %s and leaves the next turn usable', async transition => {
    const store = makeStore()
    store.dispatch(turn('a'))
    const first = deferred<object>()
    const next = deferred<object>()
    io.planner.mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise)
    store.dispatch(message())
    await vi.waitFor(() => expect(io.planner).toHaveBeenCalledTimes(1))
    if (transition === 'thread') {
      store.dispatch(startNewThread())
      store.dispatch(switchToThread(0))
    } else if (transition === 'abort') {
      store.dispatch(abortPlan())
    } else if (transition === 'direct profile change') {
      store.dispatch(turn('b'))
    } else if (transition === 'embedded identity cleared') {
      store.dispatch({ type: 'embed/session-cleared' })
      store.dispatch(turn('b'))
    } else {
      store.dispatch({ type: 'logout' })
      store.dispatch(turn(transition === 'account' ? 'b' : 'a'))
    }
    expect(io.planner.mock.calls[0][0].signal.aborted).toBe(true)
    expect(store.getState().chat.threads[0].status).toBe('FINISHED')
    store.dispatch(message())
    await vi.waitFor(() => expect(io.planner).toHaveBeenCalledTimes(2))
    first.resolve(pending)
    await flush()
    expect(store.getState().chat.threads[0].status).toBe('PLANNING')
    expect(JSON.stringify(store.getState().chat)).not.toContain('old-request')
    expect(io.runAction).not.toHaveBeenCalled()
    expect(io.toast).not.toHaveBeenCalled()
    expect(io.post).not.toHaveBeenCalled()
    next.resolve(completed)
    await vi.waitFor(() => expect(store.getState().chat.threads[0].status).toBe('FINISHED'))
    expect(store.getState().chat.threads[0].messages.at(-1)?.role).toBe('tool')
  }
)

it.each(['resolve', 'reject'])('discards a pending tool on %s without executing its sibling or advancing the planner', async mode => {
  const store = makeStore()
  store.dispatch(turn('a'))
  const result = deferred<object>()
  io.runAction.mockReturnValueOnce(result.promise)
  io.planner.mockResolvedValueOnce(pending)
  store.dispatch(message())
  await vi.waitFor(() => expect(io.runAction).toHaveBeenCalledTimes(1))
  store.dispatch(startNewThread())
  if (mode === 'resolve') result.resolve({ type: 'BLANK', content: 'old-tool-result' })
  else result.reject(new Error('synthetic stale failure'))
  await flush()
  const [oldThread, newThread] = store.getState().chat.threads
  expect(oldThread.status).toBe('FINISHED')
  expect(newThread.status).toBe('FINISHED')
  expect(newThread.messages).toEqual([])
  expect(oldThread.messages.filter(m => m.role === 'tool').map(m => m.action.status)).toEqual(['INTERRUPTED', 'INTERRUPTED'])
  expect(JSON.stringify(oldThread)).not.toContain('old-tool-result')
  expect(io.runAction).toHaveBeenCalledTimes(1)
  expect(io.planner).toHaveBeenCalledTimes(1)
  expect(io.toast).not.toHaveBeenCalled()
  expect(io.post).not.toHaveBeenCalled()
})

it('stops before starting the first planner request when configuration resolves after logout', async () => {
  const store = makeStore()
  const config = deferred<object>()
  io.config.mockReturnValueOnce(config.promise)
  store.dispatch(turn('a'))
  store.dispatch(message())
  store.dispatch({ type: 'logout' })
  config.resolve({ type: 'simple' })
  await flush()
  expect(io.planner).not.toHaveBeenCalled()
  expect(store.getState().chat.threads[0].status).toBe('FINISHED')
})

it('completes tools and their continuation across a same-profile token renewal', async () => {
  const store = makeStore()
  const result = deferred<object>()
  store.dispatch(turn('a'))
  io.planner.mockResolvedValueOnce(pending).mockResolvedValueOnce(completed)
  io.runAction.mockReturnValueOnce(result.promise)
  store.dispatch(message())
  await vi.waitFor(() => expect(io.runAction).toHaveBeenCalledTimes(1))
  store.dispatch(login({ profile_id: 'a', session_jwt: 'renewed' }))
  result.resolve({ type: 'BLANK', content: 'synthetic tool output' })
  await vi.waitFor(() => expect(store.getState().chat.threads[0].status).toBe('FINISHED'))
  expect(io.runAction).toHaveBeenCalledTimes(2)
  expect(io.planner).toHaveBeenCalledTimes(2)
  expect(store.getState().chat.threads[0].messages.filter(m => m.role === 'tool').map(m => m.action.status)).toEqual(['SUCCESS', 'SUCCESS', 'SUCCESS'])
})

it('does not repost tool results when a V2 continuation returns no further tools', async () => {
  const store = makeStore()
  store.dispatch(turn('a'))
  io.planner.mockResolvedValueOnce(pending).mockResolvedValue({})

  store.dispatch(message())
  await vi.waitFor(() => expect(store.getState().chat.threads[0].status).toBe('FINISHED'))

  expect(io.runAction).toHaveBeenCalledTimes(2)
  expect(io.planner).toHaveBeenCalledTimes(2)
})

it('cancels confirmation and clarification without accepting or closing prompts in a new thread', async () => {
  const { getUserConfirmation } = await import('../userConfirmation')
  const { clarify } = await import('../clarification')
  const { getConversationSignal } = await import('../../planner/conversationSignal')
  const { toggleUserConfirmation, toggleClarification } = await import('../../state/chat/reducer')
  const store = makeStore()
  store.dispatch(turn('a'))
  const config = deferred<object>()
  io.config.mockReturnValueOnce(config.promise)
  store.dispatch(message())
  const signal = getConversationSignal()
  const question = { question: 'synthetic question', options: ['yes'] }
  const prompt = { content: 'synthetic', contentTitle: 'Confirm', oldContent: undefined, override: true }
  const approval = getUserConfirmation(prompt, signal)
  const clarification = clarify({ questions: [question] }, signal)
  const results = Promise.allSettled([approval, clarification])
  store.dispatch(startNewThread())
  store.dispatch(toggleUserConfirmation({ show: true, ...prompt }))
  store.dispatch(toggleClarification({ show: true, questions: [question] }))
  config.resolve({ type: 'simple' })
  expect((await results).map(result => result.status)).toEqual(['rejected', 'rejected'])
  const [oldThread, newThread] = store.getState().chat.threads
  expect(oldThread.userConfirmation.show || oldThread.clarification.show).toBe(false)
  expect(newThread.userConfirmation.show && newThread.clarification.show).toBe(true)
})

it('only displays socket previews for the active planning conversation and rejects late events after cancellation', async () => {
  const { appendStreamingContent } = await import('../../state/chat/reducer')
  const store = makeStore()
  store.dispatch(turn('a'))
  const seen = () => store.getState().chat.threads[0].streamingContents
  const firstId = store.getState().chat.threads[0].id
  const stream = () => store.dispatch(appendStreamingContent({ conversationID: firstId, id: 'tool', chunk: 'preview', seq: 0 }))
  const first = deferred<object>()
  const second = deferred<object>()
  io.planner.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  store.dispatch(message())
  await vi.waitFor(() => expect(io.planner).toHaveBeenCalledTimes(1))
  stream()
  expect(seen()?.[0].chunks[0].text).toBe('preview')
  store.dispatch(startNewThread())
  stream()
  expect(seen()).toBeUndefined()
  store.dispatch(switchToThread(0))
  store.dispatch(message())
  stream()
  expect(seen()).toBeUndefined()
  await vi.waitFor(() => expect(io.planner).toHaveBeenCalledTimes(2))
  first.resolve(pending)
  second.resolve(completed)
  await vi.waitFor(() => expect(store.getState().chat.threads[0].status).toBe('FINISHED'))
  store.dispatch({ type: 'logout' })
  expect(store.getState().chat.threads[0].id).not.toBe(firstId)
})

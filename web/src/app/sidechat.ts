import { dispatch } from '../state/dispatch'
import { addUserMessage } from '../state/chat/reducer'
import type { DefaultMessageContent } from '../state/chat/types'
import { getState, store } from '../state/store'
import { getApp } from '../helpers/app'

type ExternalTurnOutput = { type: 'DEFAULT', text: string, images: string[][] }

export function useAppFromExternal({text}: {text: string}, reply: (output: ExternalTurnOutput | null) => void) {
  const auth = getState().auth
  if (!auth.is_authenticated) return reply(null)

  const content: DefaultMessageContent = { type: 'DEFAULT', text, images: [] }
  dispatch(addUserMessage({ content, debug: {} }))
  const { activeThread, threads } = getState().chat
  const thread = threads[activeThread]
  const index = thread.messages.findIndex(message => message.content === content)
  if (index < 0) return reply(null)

  let finished = false
  let reading = false
  const unsubscribe = store.subscribe(check)

  function finish(output: ExternalTurnOutput | null) {
    if (finished) return
    finished = true
    unsubscribe()
    reply(output)
  }

  async function readOutput() {
    const controller = getApp().actionController
    if (!('getOutputAsImage' in controller && 'getOutputAsText' in controller)) return finish(null)
    const image = await controller.getOutputAsImage()
    if (finished) return
    const text = await controller.getOutputAsText()
    if (!finished) finish({ type: 'DEFAULT', text: text || '', images: image ? [image] : [] })
  }

  function check() {
    const state = getState()
    const current = state.chat.threads[state.chat.activeThread]
    if (state.auth !== auth || state.chat.activeThread !== activeThread || current?.id !== thread.id ||
        current.interrupted || current.messages[index]?.content !== content ||
        current.messages.slice(index + 1).some(message => message.role === 'user')) {
      return finish(null)
    }
    if (!reading && current.status === 'FINISHED') {
      reading = true
      void readOutput().catch(() => finish(null))
    }
  }

  check()
}

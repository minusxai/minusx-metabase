// Manual tools and multi-turn plans can outlive one planner listener invocation.
let conversation = new AbortController()

export function getConversationSignal() {
  return conversation.signal
}

export function cancelConversationWork() {
  const previous = conversation
  conversation = new AbortController()
  previous.abort()
}

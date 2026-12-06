import chat from "../chat/chat";
import { DefaultMessageContent } from '../state/chat/types'
import { getState, RootState } from "../state/store"
import { sleep } from "../helpers/utils"
import _, { isEmpty } from "lodash"
import { getMetaPlan } from "../helpers/LLM/remote";
import { ChatMessage } from "../state/chat/reducer";

const getMessageHistory = () => {
  const state = getState()
  const thread = state.chat.activeThread
  const messageHistory = JSON.stringify(
    state.chat.threads[thread].messages.map((msg: ChatMessage) => ({
      role: msg.role,
      content: msg.content
    }))
  )
  console.log('Message history is', messageHistory)
  return messageHistory
}

import { getConversationSignal } from './conversationSignal'

export async function metaPlanner({text}: {text: string}) {
  
  const signal = getConversationSignal()
  const requestSteps = async (steps: string[]) => {
    try {
      return await getMetaPlan(text, steps, getMessageHistory(), signal)
    } catch (error) {
      if (signal.aborted) return []
      throw error
    }
  }
  let steps = await requestSteps([])
  console.log('Initial steps are', steps)

  while (!signal.aborted && !isEmpty(steps)) {
    const step = steps.shift()
    const content: DefaultMessageContent = {
      type: "DEFAULT",
      //@ts-ignore
      text: step, 
      images: []
    }
    chat.addUserMessage({content})
    let shouldContinue = true
    while (true) {
      await sleep(500)
      if (signal.aborted) return
      const state = getState()
      const thread = state.chat.activeThread
      const threadStatus = state.chat.threads[thread].status
      const isInterrupted = state.chat.threads[thread].interrupted
      if (isInterrupted) {
        shouldContinue = false
        break;
      }
      if (threadStatus === "FINISHED") {
        console.log("Thread finished!")
        break;
      }
      console.log(threadStatus)
    }
    if (!shouldContinue) {
      break;
    }
    
    const newSteps = await requestSteps(steps)
    if (!isEmpty(newSteps)) {
      steps = newSteps
    }
    console.log('New steps are', steps)
  }
}
import { createListenerMiddleware, TaskAbortError } from '@reduxjs/toolkit'
import { addUserMessage, setActiveThreadStatus, cancelThreadTurn, abortPlan } from '../state/chat/reducer';
import { usesV2Planner } from '../state/settings/reducer';
import { simplePlan } from './simplePlan';
import { cotPlan } from './cotPlan';
import type { RootState, AppDispatch } from '../state/store';
import { toast } from '../app/toast';
import { isAxiosError } from 'axios';
import { getApp } from '../helpers/app';
import { ToolPlannerConfig } from 'apps/types';
import { cancelConversationWork } from './conversationSignal';
import { performActions } from './plannerActions';
export const plannerListener = createListenerMiddleware();
function shouldContinue(getState: () => RootState) {
  const state = getState()
  const thread = state.chat.activeThread
  const activeThread = state.chat.threads[thread]
  const messageHistory = activeThread.messages
  const lastMessage = messageHistory[messageHistory.length - 1]

  // For V2 API: check if should continue
  if (usesV2Planner(state.settings)) {
    // Check if there are any unfinished tool messages (TODO status)
    const hasUnfinishedTools = messageHistory.some(
      (msg) => msg.role === 'tool' && !msg.action.finished
    )

    // If there are unfinished tools, continue to execute them
    if (hasUnfinishedTools) {
      return true
    }

    // Find the last assistant message to check its source
    const lastAssistantMsg = messageHistory.findLast(
      (msg) => msg.role === 'assistant' && msg.content.type === 'ACTIONS'
    )

    if (lastAssistantMsg && lastAssistantMsg.role === 'assistant' && lastAssistantMsg.content.type === 'ACTIONS') {
      // If tools came from pending (we executed them), send results back to server
      if (lastAssistantMsg.content.source === 'pending') {
        return true
      }
      // If tools came from completed (server sent them), stop (no more work)
      if (lastAssistantMsg.content.source === 'completed') {
        return false
      }
    }

    // Default: stop
    return false
  }

  // For V1 API: existing logic
  // check if there are 0 tool calls in the last assistant message. if so, we don't continue
  if (lastMessage.role == 'assistant' && lastMessage.content.toolCalls.length == 0) {
    return false
  }
  // check if the last tool was respondToUser and check what its params were
  if (lastMessage.role == 'tool' && (lastMessage.action.function.name == 'markTaskDone' || lastMessage.action.function.name == 'UpdateTaskStatus')) {
    return false;
  } else {
    // if last tool was not respondToUser, we continue anyway. not sure if we should keep it this way?
    return true
  }
}

async function plan(signal: AbortSignal, plannerConfig: ToolPlannerConfig) {
  if (plannerConfig.type == 'simple') {
    return simplePlan(signal, plannerConfig)
  } else {
    return cotPlan(signal, plannerConfig)
  }
}

const startListening = plannerListener.startListening.withTypes<
  RootState,
  AppDispatch
>();

startListening({
  predicate: (action, current, previous) => (
    (addUserMessage.match(action) && current.chat !== previous.chat) || abortPlan.match(action) ||
    ['logout', 'reset', 'embed/session-cleared', 'upload_state', 'persist/REHYDRATE'].includes(action.type) ||
    current.auth.is_authenticated !== previous.auth.is_authenticated ||
    current.auth.profile_id !== previous.auth.profile_id ||
    current.chat.activeThread !== previous.chat.activeThread ||
    current.chat.threads[current.chat.activeThread]?.id !== previous.chat.threads[previous.chat.activeThread]?.id
  ),
  effect: async (action, listenerApi) => {
    const { dispatch, getState, signal } = listenerApi
    if (!addUserMessage.match(action)) cancelConversationWork()
    listenerApi.cancelActiveListeners()
    const previous = listenerApi.getOriginalState()
    const previousThread = previous.chat.threads[previous.chat.activeThread]
    if (previousThread && previousThread.status !== 'FINISHED') {
      const chat = getState().chat
      // A new turn appends a message; navigation retains the old thread's messages.
      const index = addUserMessage.match(action) ? chat.activeThread
        : chat.threads.findIndex(thread => thread.messages === previousThread.messages)
      if (index >= 0) dispatch(cancelThreadTurn({ index, id: chat.threads[index].id }))
    }
    if (addUserMessage.match(action) && getState().auth.is_authenticated) {
      try {
        dispatch(setActiveThreadStatus('PLANNING'));
        const plannerConfig = await listenerApi.pause(getApp().getPlannerConfig())
        const maxPlannerRequests = 13
        for (let step = 0; step < maxPlannerRequests; step++) {
          signal.throwIfAborted()
          dispatch(setActiveThreadStatus('PLANNING'));
          const hasPendingToolCalls = await listenerApi.pause(plan(signal, plannerConfig));
          signal.throwIfAborted()
          dispatch(setActiveThreadStatus('EXECUTING'));
          await listenerApi.pause(performActions(signal));
          // A V2 continuation follows fresh pending tools, never an earlier plan.
          if (!(hasPendingToolCalls ?? shouldContinue(getState))) break
        }
      } catch (err) {
        if (signal.aborted || err instanceof TaskAbortError) {
          // don't do toast stuff. this happens when the user aborts the planner so not really an error
          return
        }
        let description = String(err)
        if (isAxiosError(err)) {
          description += ";" + String(err.response?.data?.error || err.message)
        } else if (err instanceof Error) {
          description += ";" + String(err.message)
        }
        
        // shorten it if it's too long
        description = description.length > 1000 ? description.substring(0, 1000) + '...' : description
        // log it
        console.warn("Planner error", description)

        toast({
          title: 'Planner Error',
          description,
          status: 'error',
          duration: 5000,
          isClosable: true,
          position: 'bottom-right',
        })
        // TODO(@arpit): fix state here in case of abort.
        // eg. if tool uses are pending, set them to cancelled or something
        // Vivek: Have handled in the respective tool call (sets it to failure for now)
      } finally {
        if (!signal.aborted) dispatch(setActiveThreadStatus('FINISHED'));
      }
    }
  }
});

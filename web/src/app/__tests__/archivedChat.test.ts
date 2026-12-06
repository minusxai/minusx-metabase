import { expect, it, vi } from 'vitest'
import chat, { addUserMessage, finishArchivedTurns, setActiveThreadStatus } from '../../state/chat/reducer'

vi.mock('../../helpers/utils', () => ({ getUniqueString: () => 'fixture' }))
vi.mock('../../helpers/origin', () => ({ getParsedIframeInfo: () => ({ r: 'fixture' }) }))

it('preserves saved messages and finishes an interrupted turn without resuming it', () => {
  const initial = chat(undefined, { type: 'init' })
  const withMessage = chat(initial, addUserMessage({
    content: { type: 'DEFAULT', text: 'Historical question', images: [] }, debug: {},
  }))
  const pending = chat(withMessage, setActiveThreadStatus('PLANNING'))
  const archived = finishArchivedTurns(pending)
  expect(archived.threads[0].messages).toEqual(withMessage.threads[0].messages)
  expect(archived.threads[0].status).toBe('FINISHED')
  expect(archived.threads[0].userConfirmation.show).toBe(false)
  expect(finishArchivedTurns(archived)).toBe(archived)
})

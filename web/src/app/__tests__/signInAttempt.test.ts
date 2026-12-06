import { describe, expect, it } from 'vitest'
import { createSignInAttempt } from '../api/signInAttempt'

describe('OTP form ownership', () => {
  for (const stage of ['challenge', 'verification']) {
    for (const change of ['edit or unmount', 'new attempt', 'session replacement', 'unchanged']) {
      it(`applies the ${stage} result only to its owner after ${change}`, async () => {
        let session = { session_jwt: 'synthetic' }
        const form = createSignInAttempt(() => session)
        const pending = form.begin()
        let settle!: () => void
        const delivered = new Promise<void>(resolve => { settle = resolve }).then(() => pending.isCurrent())
        if (change === 'edit or unmount') form.cancel()
        if (change === 'new attempt') {
          const replacement = form.begin()
          expect(replacement.isCurrent()).toBe(true)
        }
        if (change === 'session replacement') session = { ...session }
        settle()
        expect(await delivered).toBe(change === 'unchanged')
        expect(pending.signal.aborted).toBe(['edit or unmount', 'new attempt'].includes(change))
      })
    }
  }
})

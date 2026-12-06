import { expect, it, vi } from 'vitest'
import config from '../../../vite.config'

it('exposes only explicitly named browser settings', () => {
  vi.stubEnv('AUTH_PATH', '/test-auth')
  vi.stubEnv('AUTH_PATH_PRIVATE', 'synthetic-private-value')
  vi.stubEnv('BUILD_ONLY_TOKEN', 'synthetic-build-token')
  try {
    const { define } = config({ mode: 'test' })
    expect(define?.['process.env.AUTH_PATH']).toBe(JSON.stringify('/test-auth'))
    expect(define).not.toHaveProperty(['process.env'])
    expect(JSON.stringify(define)).not.toContain('synthetic-private-value')
    expect(JSON.stringify(define)).not.toContain('synthetic-build-token')
  } finally {
    vi.unstubAllEnvs()
  }
})

import { expect, it, vi } from 'vitest'
import { getSelectedDbId } from '../../../../apps/src/metabase/helpers/metabaseStateAPI'

const { getMetabaseState } = vi.hoisted(() => ({ getMetabaseState: vi.fn() }))
vi.mock('web', () => ({
  RPCs: { getMetabaseState, queryURL: async () => 'https://fixture.example.test/question/1' },
}))
vi.mock('../../../../apps/src/metabase/helpers/utils', () => ({ getCardProp: vi.fn() }))

it.each([
  { label: 'empty catalog', catalog: {}, expected: undefined },
  { label: 'multiple sample databases', catalog: { a: { id: 1, is_sample: true }, b: { id: 2, is_sample: true } }, expected: undefined },
  { label: 'one database', catalog: { a: { id: 1, is_sample: true } }, expected: 1 },
  { label: 'one non-sample database', catalog: { a: { id: 1, is_sample: true }, b: { id: 2 } }, expected: 2 },
  { label: 'ambiguous catalog', catalog: { a: { id: 1 }, b: { id: 2 } }, expected: undefined },
])('resolves a selected database with $label', async ({ catalog, expected }) => {
  getMetabaseState.mockImplementation((key: string) => key === 'entities.databases' ? catalog : undefined)
  await expect(getSelectedDbId()).resolves.toBe(expected)
})

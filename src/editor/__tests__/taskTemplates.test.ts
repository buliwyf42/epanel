import { expect, it } from 'vitest'
import { DEVICE_TYPES, LOCALES } from '@/domain/model'
import { templateFor } from '../taskTemplates'

it('offers every maintenance task in every language of the app', () => {
  const tasks = new Set(DEVICE_TYPES.flatMap((t) => templateFor(t) ?? []))
  expect(tasks.size).toBeGreaterThan(0)
  for (const t of tasks) for (const text of [t.title, t.howTo]) expect(Object.keys(text).sort(), t.id).toEqual([...LOCALES].sort())
})

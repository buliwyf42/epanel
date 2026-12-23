import { expect, it } from 'vitest'
import { bundleFromUnknown, makeBundle, parseText, toJson, toYaml } from '../bundle'

const file = (extra: object = {}) => ({
  format: 'panel-bundle',
  version: 1,
  data: {
    meta: { title: 'x', later: 1 },
    supply: {},
    rows: [{ id: 'r', modules: 12, items: ['Q1', { blank: 2, note: 'spare' }] }],
    devices: [{ id: 'Q1', type: 'mcb', terminals: [{ id: '1' }, { id: '2', torque: { nm: 2 } }] }],
    future: [{ a: 1 }],
  },
  ...extra,
})

it('hands on fields it does not know, through a save as JSON or YAML', async () => {
  const first = bundleFromUnknown(file())
  if (first.kind !== 'bundle') throw new Error(first.kind)
  for (const text of [toJson(first.bundle), await toYaml(first.bundle)]) {
    const again = await parseText(text)
    if (again.kind !== 'bundle') throw new Error(again.kind)
    expect(again.bundle.data).toMatchObject({
      meta: { later: 1 },
      rows: [{ items: ['Q1', { blank: 2, note: 'spare' }] }],
      devices: [{ poles: 1, terminals: [{ id: '1', role: 'in' }, { id: '2', torque: { nm: 2 } }] }],
      future: [{ a: 1 }],
    })
  }
})

it('adds nothing to a file it knows completely', () => {
  const known = makeBundle({ meta: { title: 'x' }, supply: {}, devices: [{ id: 'Q1', type: 'mcb' }] })
  expect(bundleFromUnknown(structuredClone(known))).toEqual({ kind: 'bundle', bundle: known })
})

it('does not let a file reach the prototype', () => {
  const r = bundleFromUnknown(JSON.parse('{"meta":{"title":"x","__proto__":{"bad":1}},"supply":{}}'))
  if (r.kind !== 'bundle') throw new Error(r.kind)
  expect('bad' in r.bundle.data.meta).toBe(false)
})

it('refuses a newer format instead of guessing', () => {
  expect(bundleFromUnknown(file({ version: 2 }))).toMatchObject({ kind: 'invalid', newer: true })
  expect(bundleFromUnknown({ format: 'panel-enc', version: 2 })).toMatchObject({ kind: 'invalid', newer: true })
  expect(bundleFromUnknown({ nonsense: 1 })).not.toHaveProperty('newer')
})

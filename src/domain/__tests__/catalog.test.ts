import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { applyCatalog, CATALOG, catalogEntry, catalogGroups } from '../catalog'
import { DEVICE_TYPES } from '../model'
import { Device, Terminal } from '../schema'

const Entry = z.strictObject({
  id: z.string().regex(/^[a-z0-9.-]+$/),
  type: z.enum(DEVICE_TYPES),
  brand: z.string().min(1),
  model: z.string().min(1),
  orderNo: z.string().optional(),
  poles: z.number().int().min(1).max(4),
  width: z.number().positive().max(12).optional(),
  rating: z.number().positive().optional(),
  curve: z.enum(['B', 'C', 'D', 'K', 'Z']).optional(),
  leakage: z.number().positive().optional(),
  rcdClass: z.enum(['AC', 'A', 'F', 'B']).optional(),
  datasheet: z.string().url(),
  note: z.string().optional(),
  terminals: z.array(Terminal).optional(),
})

describe('device catalog', () => {
  it('matches the schema, with unique ids and terminal ids', () => {
    for (const e of CATALOG) {
      expect(() => Entry.parse(e), e.id).not.toThrow()
      const ids = (e.terminals ?? []).map((t) => t.id)
      expect(new Set(ids).size, e.id).toBe(ids.length)
    }
    expect(new Set(CATALOG.map((e) => e.id)).size).toBe(CATALOG.length)
  })

  it('loads every maker file and groups a type by maker', () => {
    expect(new Set(CATALOG.map((e) => e.brand))).toEqual(new Set(['ABB', 'DEHN', 'Doepke', 'ETI', 'Fronius', 'Pollmann', 'Shelly']))
    const mcb = catalogGroups('mcb')
    expect(mcb.map((g) => g.brand)).toEqual(['ABB', 'Doepke', 'ETI', 'Shelly'])
    expect(mcb.find((g) => g.brand === 'Shelly')!.entries.slice(0, 2).map((e) => e.model)).toEqual(['Pro 1CB C10', 'Pro 1CB C16'])
  })

  it('copies the maker data and keeps the links of terminals with the same id', () => {
    const d = Device.parse({ id: 'FI1', type: 'rcd', model: 'old', terminals: [{ id: '1/2', role: 'in', to: 'XB.A1', crossSection: 10 }, { id: 'x', role: 'in' }] })
    applyCatalog(d, catalogEntry('abb-f204-a-40-0.03')!)
    expect(d).toMatchObject({ catalog: 'abb-f204-a-40-0.03', brand: 'ABB', model: 'F204 A-40/0,03', poles: 4, width: 4, rating: 40, leakage: 30 })
    expect(d.terminals.map((t) => t.id)).toEqual(['1/2', '3/4', '5/6', '7/8/N', '2/1', '4/3', '6/5', '8/7/N'])
    expect(d.terminals[0]).toMatchObject({ to: 'XB.A1', crossSection: 10 })
  })

  it('leaves terminals and unset fields alone when the entry has none', () => {
    const d = Device.parse({ id: 'F1', type: 'mcb', width: 2, terminals: [{ id: 'a', role: 'in' }] })
    applyCatalog(d, { id: 't', type: 'mcb', brand: 'B', model: 'M', poles: 1 })
    expect(d.width).toBe(2)
    expect(d.terminals.map((t) => t.id)).toEqual(['a'])
  })
})

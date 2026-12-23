import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { CATALOG } from '@/catalog'
import { applyCatalog, catalogEntry, catalogGroups, orderNoFor } from '../catalog'
import { BUS_SYSTEMS, DEVICE_TYPES } from '../model'
import { runChecks } from '../checks'
import { buildGraph } from '../graph'
import { PanelData } from '../schema'
import { Device, Terminal } from '../schema'

const Entry = z.strictObject({
  id: z.string().regex(/^[a-z0-9.-]+$/),
  type: z.enum(DEVICE_TYPES),
  brand: z.string().min(1),
  model: z.string().min(1),
  orderNo: z.string().optional(),
  poles: z.number().int().min(1).max(4).optional(),
  width: z.number().positive().max(12).optional(),
  rating: z.number().positive().optional(),
  curve: z.enum(['B', 'C', 'D', 'K', 'Z']).optional(),
  leakage: z.number().positive().optional(),
  rcdClass: z.enum(['AC', 'A', 'F', 'B']).optional(),
  datasheet: z.string().url().optional(),
  note: z.string().optional(),
  breaking: z.number().positive().optional(),
  terminals: z.array(Terminal).optional(),
  bus: z.enum(BUS_SYSTEMS).optional(),
  series: z
    .strictObject({
      poles: z.array(z.number().int().min(1).max(4)).optional(),
      curves: z.array(z.enum(['B', 'C', 'D', 'K', 'Z'])).optional(),
      ratings: z.array(z.number().positive()).optional(),
      leakages: z.array(z.number().positive()).optional(),
      rcdClasses: z.array(z.enum(['AC', 'A', 'F', 'B'])).optional(),
      widthPerPole: z.number().positive().optional(),
      widthByPoles: z.record(z.string(), z.number().positive()).optional(),
      terminalsByPoles: z.record(z.string(), z.array(Terminal)).optional(),
      modelPattern: z.string().optional(),
      orderNos: z.record(z.string(), z.string()).optional(),
      models: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
})

describe('device catalog', () => {
  it('matches the schema, with unique ids and terminal ids', () => {
    for (const e of CATALOG) {
      expect(() => Entry.parse(e), e.id).not.toThrow()
      for (const ts of [e.terminals ?? [], ...Object.values(e.series?.terminalsByPoles ?? {})]) {
        const ids = ts.map((t) => t.id)
        expect(new Set(ids).size, e.id).toBe(ids.length)
      }
      // terminals only from a maker document: no datasheet, no terminals
      if (!e.datasheet) expect(e.terminals ?? e.series?.terminalsByPoles, e.id).toBeUndefined()
      // a fixed entry names its poles, a series offers them
      expect(e.poles ?? e.series?.poles, e.id).toBeTruthy()
    }
    expect(new Set(CATALOG.map((e) => e.id)).size).toBe(CATALOG.length)
  })

  it('loads every maker file and groups a type by maker', () => {
    expect(new Set(CATALOG.map((e) => e.brand))).toEqual(new Set(['ABB', 'Condor', 'DEHN', 'Doepke', 'ETI', 'Fronius', 'Hager', 'Kopp', 'Pollmann', 'Shelly', 'Siemens']))
    const mcb = catalogGroups(CATALOG, 'mcb')
    expect(mcb.map((g) => g.brand)).toEqual(['ABB', 'Doepke', 'ETI', 'Hager', 'Kopp', 'Shelly', 'Siemens'])
    expect(mcb.find((g) => g.brand === 'Shelly')!.entries.map((e) => e.model)).toEqual(['Pro CB'])
  })

  it('copies the maker data and keeps the links of terminals with the same id', () => {
    const d = Device.parse({ id: 'FI1', type: 'rcd', model: 'old', poles: 4, rating: 40, leakage: 30, rcdClass: 'A', terminals: [{ id: '1/2', role: 'in', to: 'XB.A1', crossSection: 10 }, { id: 'x', role: 'in' }] })
    const e = catalogEntry(CATALOG, 'abb-f200')!
    applyCatalog(d, e)
    expect(d).toMatchObject({ catalog: 'abb-f200', brand: 'ABB', model: 'F204 A-40/0,03', poles: 4, width: 4, rating: 40, leakage: 30 })
    expect(orderNoFor(d, e)).toBe('2CSF204101R1400')
    expect(d.terminals.map((t) => t.id)).toEqual(['1/2', '3/4', '5/6', '7/8/N', '2/1', '4/3', '6/5', '8/7/N'])
    expect(d.terminals[0]).toMatchObject({ to: 'XB.A1', crossSection: 10 })
  })

  it('leaves terminals and unset fields alone when the entry has none', () => {
    const d = Device.parse({ id: 'F1', type: 'mcb', width: 2, terminals: [{ id: 'a', role: 'in' }] })
    applyCatalog(d, { id: 't', type: 'mcb', brand: 'B', model: 'M', poles: 1 })
    expect(d.width).toBe(2)
    expect(d.terminals.map((t) => t.id)).toEqual(['a'])
  })

  it('fits a device into a series and derives model, width, terminals and order number', () => {
    const e = catalogEntry(CATALOG, 'shelly-pro-cb')!
    const d = Device.parse({ id: 'Q1', type: 'mcb', poles: 3, rating: 20, terminals: [{ id: '2', side: 'bottom', role: 'out', to: 'X.1' }] })
    applyCatalog(d, e)
    // 20 A is not in the range: the first rating is taken, poles and curve fit
    expect(d).toMatchObject({ brand: 'Shelly', model: 'Pro 3CB C10', poles: 3, curve: 'C', rating: 10, width: 4 })
    expect(d.terminals.find((t) => t.id === '2')?.to).toBe('X.1')
    expect(orderNoFor(d, e)).toBe(e.series!.orderNos!['3-C-10'])
  })

  it('names Doepke and Hager variants as the makers do', () => {
    const fit = (id: string, v: object) => {
      const d = Device.parse({ id: 'X', type: 'mcb', ...v })
      applyCatalog(d, catalogEntry(CATALOG, id)!)
      return { model: d.model, orderNo: orderNoFor(d, catalogEntry(CATALOG, id)!), width: d.width }
    }
    expect(fit('doepke-dls-6h', { poles: 3, curve: 'C', rating: 25 })).toEqual({ model: 'DLS 6h C25-3', orderNo: '09914295', width: 3 })
    expect(fit('abb-s200', { poles: 1, curve: 'B', rating: 16 })).toEqual({ model: 'S201-B16', orderNo: '2CDS251001R1165', width: 1 })
    expect(fit('hager-mbn', { poles: 1, curve: 'B', rating: 16 })).toEqual({ model: 'MBN116', orderNo: 'MBN116', width: 1 })
    expect(fit('siemens-5sl6', { poles: 3, curve: 'B', rating: 16 })).toEqual({ model: '5SL6316-6', orderNo: '5SL6316-6', width: 3 })
  })

  it('gives a Shelly its bus, so it does not ask for a KNX power supply', () => {
    const panel = (dev: object) => PanelData.parse({ meta: { title: 't' }, supply: {}, devices: [dev] })
    const codes = (p: PanelData) => runChecks(p, buildGraph(p)).map((c) => c.code)
    // counter-check: an actuator without a bus is taken for KNX and the check fires
    expect(codes(panel({ id: 'KM1', type: 'actuator' }))).toContain('bus-no-psu')
    const d = Device.parse({ id: 'KM1', type: 'actuator' })
    applyCatalog(d, catalogEntry(CATALOG, 'shelly-pro-4pm-v1')!)
    expect(d.smart?.system).toBe('wifi')
    expect(codes(panel(d))).not.toContain('bus-no-psu')
  })
})

import { describe, expect, it } from 'vitest'
import { removeDevice, renameDevice } from '@/editor/ops'
import { runChecks } from '../checks'
import { defaultSpan, orientUnderCombs, placeCombs, type OrientMemory } from '../combs'
import { CATALOG } from '@/catalog'
import { applyCatalog, catalogEntry } from '../catalog'
import { buildGraph } from '../graph'
import { createIsolation } from '../isolation'
import { layoutPanel } from '../layout'
import { whatToSwitchOff } from '../lookup'
import { referenceIssues } from '../model'
import { tiny } from './fixture'

const mcb = (id: string) => ({ id, type: 'mcb' as const, terminals: [{ id: '1', side: 'top' as const, role: 'in' as const, clamps: 2 }, { id: '2', side: 'bottom' as const, role: 'out' as const, clamps: 2 }] })

// FI → comb K1 (3-phase, over F1–F3 with a blank between F2 and F3) → F1, F2, F3
function panel() {
  return tiny({
    rows: [{ id: 'r1', modules: 12, items: ['FI', 'F1', 'F2', { blank: 1 }, 'F3'], combs: [{ id: 'K1', first: 'F1', last: 'F3', conductors: ['L1', 'L2', 'L3'], feed: 'FI.2' }] }],
    points: [],
    devices: [{ id: 'FI', type: 'rcd', poles: 2, terminals: [{ id: '2', side: 'bottom', role: 'out' }] }, mcb('F1'), mcb('F2'), mcb('F3')],
  })
}

describe('comb busbar', () => {
  it('feeds the covered devices from its feed, the phases following the modules under the teeth', () => {
    const d = panel()
    const g = buildGraph(d)
    expect(['F1', 'F2', 'F3'].map((id) => g.upstreamOf(id))).toEqual(['K1', 'K1', 'K1'])
    expect(g.upstreamOf('K1')).toBe('FI')
    // F3 sits one blank module further: its tooth is on the fourth module, which is L1 again
    expect(placeCombs(d)[0]!.teeth.map((t) => t.conductor)).toEqual(['L1', 'L2', 'L1'])
    expect(createIsolation(g).simulate(new Set()).fed('F2')).toBe('live')
    expect(createIsolation(g).simulate(new Set(['FI'])).fed('F2')).toBe('dead')
    expect(referenceIssues(d)).toEqual([])
  })

  it('takes a clamping point, so one more conductor there is still fine and two are too many', () => {
    const d = panel()
    const f1 = d.devices.find((x) => x.id === 'F1')!
    f1.terminals[0]!.to = 'FI.2'
    expect(runChecks(d, buildGraph(d)).map((r) => r.code)).not.toContain('clamps-exceeded')
    f1.terminals[0]!.clamps = 1
    expect(runChecks(d, buildGraph(d)).map((r) => r.code)).toContain('clamps-exceeded')
  })

  it('follows renames and goes away with an end device', () => {
    const d = panel()
    expect(renameDevice(d, 'F3', 'F9')).toBe(true)
    expect(renameDevice(d, 'FI', 'Q1')).toBe(true)
    expect(d.rows[0]!.combs[0]).toMatchObject({ last: 'F9', feed: 'Q1.2' })
    expect(referenceIssues(d)).toEqual([])
    removeDevice(d, 'F1')
    expect(d.rows[0]!.combs).toEqual([])
  })

  it('reports a comb whose end is not on its rail and an id taken by a device', () => {
    const d = panel()
    d.rows[0]!.combs[0]!.last = 'XX'
    d.rows[0]!.combs[0]!.id = 'F2'
    expect(referenceIssues(d).map((i) => i.message)).toEqual(['duplicate id F2', 'comb F2 ends at XX, which is not on this rail'])
  })

  it('below the devices: orienting makes the bottom terminals inputs, and a catalog change keeps that', () => {
    const d = panel()
    d.rows[0]!.combs[0]!.side = 'bottom'
    d.devices.find((x) => x.id === 'FI')!.terminals[0]!.side = 'top'
    // before orienting the comb's teeth meet outputs and feed nothing
    expect(buildGraph(d).upstreamOf('F2')).toBeUndefined()
    orientUnderCombs(d)
    const f2 = d.devices.find((x) => x.id === 'F2')!
    expect(f2.terminals.map((t) => `${t.id}:${t.role}`)).toEqual(['1:out', '2:in'])
    expect(buildGraph(d).upstreamOf('F2')).toBe('K1')
    // picking a series value again must not turn the terminals back
    Object.assign(f2, { poles: 1, curve: 'B', rating: 16 })
    applyCatalog(f2, catalogEntry(CATALOG, 'abb-s200')!)
    expect(f2.terminals.map((t) => `${t.id}:${t.role}`)).toEqual(['1:out', '2:in'])
    expect(buildGraph(d).upstreamOf('F2')).toBe('K1')
  })
})

// Q0 → block XB → { FI → comb → F1–F3, socket XS ahead of the RCD }
function rcdLed(firstUnderComb: string, linked = true) {
  return tiny({
    rows: [
      { id: 'r1', modules: 12, items: ['FI', 'F1', 'F2', 'F3'], combs: [{ id: 'K1', first: firstUnderComb, last: 'F3', side: 'bottom', conductors: ['L1'] }] },
      { id: 'r2', modules: 12, items: ['Q0', 'XB', 'XS'] },
    ],
    points: [{ id: 'xs', kind: 'socket', device: 'XS', x: 0, y: 0 }],
    devices: [
      { id: 'Q0', type: 'switch' },
      { id: 'XB', type: 'distribution-block', upstream: 'Q0', terminals: [{ id: '1', role: 'bus' }, { id: '2', role: 'bus' }] },
      { id: 'FI', type: 'rcd', leakage: 30, terminals: [{ id: '1', side: 'top', role: 'in', ...(linked ? { to: 'XB.1' } : {}) }, { id: '2', side: 'bottom', role: 'out' }] },
      mcb('F1'), mcb('F2'), mcb('F3'),
      { id: 'XS', type: 'din-socket', terminals: [{ id: '1', role: 'in', to: 'XB.2' }] },
    ],
  })
}
const roles = (d: ReturnType<typeof tiny>, id: string) => d.devices.find((x) => x.id === id)!.terminals.map((t) => `${t.id}:${t.role}`)

describe('comb over a leading RCD', () => {
  it('leaves the RCD as it is wired, so the switch-off answer stays on the device that really cuts', () => {
    const d = rcdLed('FI')
    const named = () => JSON.stringify(whatToSwitchOff(buildGraph(d), layoutPanel(d), d.points[0]!))
    expect(named()).toContain('"id":"Q0"')
    orientUnderCombs(d)
    expect(roles(d, 'FI')).toEqual(['1:in', '2:out'])
    expect(roles(d, 'F1')).toEqual(['1:out', '2:in'])
    const g = buildGraph(d)
    expect(g.upstreamOf('XB')).toBe('Q0')
    expect(createIsolation(g).simulate(new Set(['FI'])).fed('XS')).toBe('live')
    expect(named()).toContain('"id":"Q0"')
    expect(named()).not.toContain('"id":"FI"')
  })

  it('also when the RCD is not linked yet and gets its link after the comb', () => {
    const d = rcdLed('FI', false)
    orientUnderCombs(d)
    d.devices.find((x) => x.id === 'FI')!.terminals[0]!.to = 'XB.1'
    expect(buildGraph(d).upstreamOf('XB')).toBe('Q0')
  })

  it('reports what it turned and what it left alone', () => {
    expect(orientUnderCombs(rcdLed('FI'))).toEqual({ turned: ['F1', 'F2', 'F3'], kept: ['FI'] })
  })

  it('starts a new comb behind the RCD or main switch, whichever end of the rail it is on', () => {
    const d = rcdLed('F1')
    const row = (...ids: string[]) => ids.map((id) => d.devices.find((x) => x.id === id)!)
    expect(defaultSpan(row('FI', 'F1', 'F2'))).toEqual({ first: 'F1', last: 'F2' })
    expect(defaultSpan(row('F1', 'F2', 'FI'))).toEqual({ first: 'F1', last: 'F2' })
    expect(defaultSpan(row('Q0', 'FI'))).toEqual({ first: 'Q0', last: 'FI' })
    expect(defaultSpan([])).toBeUndefined()
  })

  it('gives a device its own roles back when it leaves the comb, but not over a change by hand', () => {
    const d = rcdLed('F1')
    const memory: OrientMemory = new Map()
    orientUnderCombs(d, memory)
    d.devices.find((x) => x.id === 'F2')!.terminals[0]!.role = 'bus'
    d.rows[0]!.combs = []
    orientUnderCombs(d, memory)
    expect(roles(d, 'F1')).toEqual(['1:in', '2:out'])
    expect(roles(d, 'F2')).toEqual(['1:bus', '2:out'])
  })

  it('calls a file saved with a swapped RCD unclear instead of naming the RCD as enough', () => {
    const d = rcdLed('F1')
    const fi = d.devices.find((x) => x.id === 'FI')!
    fi.terminals[0]!.role = 'out'
    fi.terminals[1]!.role = 'in'
    const g = buildGraph(d)
    const a = whatToSwitchOff(g, layoutPanel(d), d.points[0]!)!
    expect(a.unclear).toContainEqual({ code: 'conflict', device: 'XB', other: 'Q0' })
    expect(a.required.map((r) => r.device.id)).toEqual(['FI', 'Q0'])
    expect(runChecks(d, g)).toContainEqual({ level: 'warn', code: 'upstream-conflict', device: 'XB', params: { upstream: 'Q0', feeders: 'FI' } })
  })

  it('leaves devices alone whose links already run the other way, in any order', () => {
    const d = rcdLed('F1')
    // F1 feeds F3 from below: neither can be a load of a comb down there
    d.devices.find((x) => x.id === 'F1')!.terminals[1]!.to = 'F3.1'
    expect(orientUnderCombs(d)).toEqual({ turned: ['F2'], kept: ['F1', 'F3'] })
    expect(buildGraph(d).upstreamOf('F3')).toBe('F1')
  })
})

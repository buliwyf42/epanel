import { describe, expect, it } from 'vitest'
import { removeDevice, renameDevice } from '@/editor/ops'
import { runChecks } from '../checks'
import { orientUnderCombs, placeCombs } from '../combs'
import { applyCatalog, catalogEntry } from '../catalog'
import { buildGraph } from '../graph'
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
    expect(g.isFed('F2', new Set())).toBe(true)
    expect(g.isFed('F2', new Set(['FI']))).toBe(false)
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
    applyCatalog(f2, catalogEntry('abb-s200')!)
    expect(f2.terminals.map((t) => `${t.id}:${t.role}`)).toEqual(['1:out', '2:in'])
    expect(buildGraph(d).upstreamOf('F2')).toBe('K1')
  })
})

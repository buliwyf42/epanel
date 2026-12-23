import { describe, expect, it } from 'vitest'
import { runChecks } from '../checks'
import { buildGraph } from '../graph'
import type { PanelInput } from '../schema'
import { tiny } from './fixture'

type Dev = NonNullable<PanelInput['devices']>[number]
type Term = NonNullable<Dev['terminals']>[number]
const term = (id: string, role: Term['role'], to?: string | string[], rest: Partial<Term> = {}): Term => ({ id, role, ...(to ? { to } : {}), ...rest })
const dev = (id: string, type: Dev['type'], upstream?: string, terminals: Term[] = [], rest: Partial<Dev> = {}): Dev => ({ id, type, terminals, ...(upstream ? { upstream } : {}), ...rest })
const rcd = (id: string, upstream: string | undefined, to?: string, rest: Partial<Dev> = {}): Dev => dev(id, 'rcd', upstream, [term('1', 'in'), term('2', 'out', to)], { leakage: 30, ...rest })
const mcb = (id: string, upstream: string | undefined, to?: string, rest: Partial<Dev> = {}): Dev => dev(id, 'mcb', upstream, [term('1', 'in'), term('2', 'out', to)], rest)

// one socket in the wet room and one in a dry room, both on `on`
function run(devices: Dev[], on = 'X', profile?: 'washer') {
  const d = tiny({
    rows: [],
    devices,
    points: [
      { id: 'wet', kind: 'light', device: on, room: 'bath', x: 0, y: 0 },
      { id: 'dry', kind: 'socket', device: on, x: 0, y: 0, ...(profile ? { profile } : {}) },
    ],
  })
  return runChecks(d, buildGraph(d)).filter((r) => r.level !== 'info')
}
const codes = (...a: Parameters<typeof run>) => run(...a).map((r) => `${r.code}:${r.point ?? r.device}`)
const NONE = ['wet-no-rcd:wet', 'socket-no-rcd:dry']
const ups = (rs: ReturnType<typeof run>, code: string) => rs.filter((r) => r.code === code).map((r) => r.params.upstream).sort()

const Q0 = dev('Q0', 'switch')
const x = (...ids: string[]) => dev('X', 'mcb', undefined, ids.map((i) => term(i, 'in')))
// in either terminal order the answer has to be the same
const orders = [x('1', '3'), x('3', '1')]

describe('RCD protection over all feeders', () => {
  it('is missing when a second feeder bypasses the RCD, in any order', () => {
    for (const load of orders) expect(codes([Q0, rcd('D1', 'Q0', 'X.1'), mcb('B', 'Q0', 'X.3'), load])).toEqual(NONE)
  })

  it('is missing when the bypass sits further up', () => {
    const m = dev('M', 'distribution-block', undefined, [term('1', 'in'), term('3', 'in'), term('4', 'bus', 'X.1')])
    expect(codes([Q0, rcd('D1', 'Q0', 'M.1'), mcb('B', 'Q0', 'M.3'), m, x('1')])).toEqual(NONE)
  })

  it('holds when every feeder passes an RCD, also a different one each', () => {
    for (const load of orders) expect(codes([Q0, rcd('D1', 'Q0', 'X.1'), rcd('D2', 'Q0', 'X.3'), load])).toEqual([])
  })

  it('takes the weakest feeder', () => {
    for (const load of orders) expect(codes([Q0, rcd('D1', 'Q0', 'X.1'), rcd('D2', 'Q0', 'X.3', { leakage: 300 }), load])).toEqual(NONE)
  })

  it('does not count a neutral from before the RCD as a feeder', () => {
    const load = dev('X', 'mcb', undefined, [term('N', 'in', undefined, { conductor: 'N' }), term('1', 'in')])
    expect(codes([Q0, dev('N1', 'bus', 'Q0', [term('1', 'bus', 'X.N')]), rcd('D1', 'Q0', 'X.1'), load])).toEqual([])
  })

  it('needs both inputs of a transfer switch protected, whatever its position', () => {
    const ats = (position?: string) => dev('X', 'ats', undefined, [term('a', 'in', undefined, { group: 'I' }), term('b', 'in', undefined, { group: 'II' })], position ? { position } : {})
    for (const p of [undefined, 'I', 'II', '0']) {
      expect(codes([Q0, rcd('D1', 'Q0', 'X.a'), mcb('B', 'Q0', 'X.b'), ats(p)])).toEqual(NONE)
      expect(codes([Q0, rcd('D1', 'Q0', 'X.a'), rcd('D2', 'Q0', 'X.b'), ats(p)])).toEqual([])
    }
  })

  it('is missing when a parallel feeder reaches the circuit from behind', () => {
    const m = dev('M', 'terminal', undefined, [term('1', 'bus'), term('2', 'bus')])
    const parts = [Q0, rcd('D1', 'Q0', 'X.1'), x('1'), m, mcb('B', 'Q0', 'M.2')]
    expect(codes(parts)).toEqual([])
    parts[1] = { ...parts[1]!, terminals: [term('1', 'in'), term('2', 'out', ['X.1', 'M.1'])] }
    expect(codes(parts)).toEqual(NONE)
  })

  it('is not assumed where the data has a gap', () => {
    // contradiction between the hand-set feeder and the links
    expect(codes([Q0, rcd('D1', 'Q0', 'X.1'), mcb('B', 'Q0'), { ...x('1'), upstream: 'B' }])).toEqual(expect.arrayContaining(NONE))
    // a second input without a documented source
    const ats = dev('X', 'ats', undefined, [term('a', 'in', undefined, { group: 'I' }), term('b', 'in', undefined, { group: 'II' })], { position: 'I' })
    expect(codes([Q0, rcd('D1', 'Q0', 'X.a'), ats])).toEqual(NONE)
    // an RCD whose residual current is not entered
    expect(codes([Q0, rcd('D1', 'Q0', 'X.1', { leakage: undefined }), x('1')])).toEqual(NONE)
    // an RCD that feeds itself, by hand-set feeders or bridged by the wiring
    expect(codes([rcd('D1', 'X'), mcb('X', 'D1')])).toEqual(expect.arrayContaining(NONE))
    expect(codes([dev('K', 'terminal', undefined, [term('1', 'bus', ['D1.1', 'X.1'])]), rcd('D1', undefined, 'X.1'), x('1')])).toEqual(NONE)
    // but a gap above the RCD does not matter
    expect(codes([rcd('D1', 'gone', 'X.1'), x('1')])).toEqual([])
  })
})

describe('checks against every upstream device', () => {
  it('warns about a type AC RCD on any feeder', () => {
    for (const load of orders) {
      const r = run([Q0, rcd('D1', 'Q0', 'X.1', { rcdClass: 'A' }), rcd('D2', 'Q0', 'X.3', { rcdClass: 'AC' }), load], 'X', 'washer')
      expect(r.map((c) => `${c.code}:${c.device}`)).toEqual(['rcd-class:D2'])
    }
  })

  it('compares ratings with the nearest breaker on every feeder', () => {
    for (const load of orders) {
      const r = run([Q0, rcd('D0', 'Q0'), mcb('A', 'D0', 'X.1', { rating: 25 }), mcb('B', 'D0', 'X.3', { rating: 10 }), mcb('C', 'D0', 'X.3', { rating: 16 }), { ...load, rating: 16 }])
      expect(ups(r, 'selectivity-over')).toEqual(['B'])
      expect(ups(r, 'selectivity-equal')).toEqual(['C'])
    }
  })

  it('finds a cascade and an underrated RCD on the second feeder', () => {
    for (const ins of [['1', '3'], ['3', '1']]) {
      const d1 = dev('D1', 'rcd', undefined, [...ins.map((i) => term(i, 'in')), term('2', 'out', 'X.3')], { leakage: 30, rating: 25 })
      // X hangs on D1 with its second terminal only
      const r = run([Q0, mcb('A', 'Q0', 'D1.1', { rating: 25 }), mcb('F', 'Q0', undefined, { rating: 63 }), rcd('D0', 'F', 'D1.3'), rcd('D2', 'Q0', 'X.1'), d1, { ...x('1', '3'), rating: 32 }])
      expect(ups(r, 'rcd-cascade')).toEqual(['D0'])
      expect(ups(r, 'rcd-underrated')).toEqual(['F'])
    }
  })
})

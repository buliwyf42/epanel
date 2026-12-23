import { describe, expect, it } from 'vitest'
import { buildGraph } from '../graph'
import { createIsolation } from '../isolation'
import type { PanelInput } from '../schema'
import { tiny } from './fixture'

type Dev = NonNullable<PanelInput['devices']>[number]
type Term = NonNullable<Dev['terminals']>[number]
const term = (id: string, role: Term['role'], to?: string | string[], rest: Partial<Term> = {}): Term => ({ id, role, ...(to ? { to } : {}), ...rest })
const dev = (id: string, type: Dev['type'], upstream?: string, terminals: Term[] = []): Dev => ({ id, type, terminals, ...(upstream ? { upstream } : {}) })
const breaker = (id: string, to: string | undefined, upstream?: string) => dev(id, 'mcb', upstream, [term('1', 'in'), term('2', 'out', to)])

function isolate(devices: Dev[], id = 'X') {
  const d = tiny({ rows: [], points: [], devices })
  const r = createIsolation(buildGraph(d)).isolate(id)
  return { off: r.required.map((x) => x.id).sort(), also: r.alternatives.map((x) => x.id), unclear: r.unclear.map((u) => `${u.code}:${u.device}`) }
}

describe('what has to be off', () => {
  it('names one breaker per phase, and as an alternative only what cuts all of them', () => {
    const x = dev('X', 'terminal', undefined, [term('1', 'in'), term('2', 'in'), term('3', 'in')])
    const common = [dev('Q0', 'switch'), dev('D1', 'rcd', 'Q0'), breaker('A', 'X.1', 'D1'), breaker('B', 'X.2', 'D1'), breaker('C', 'X.3', 'Q0'), x]
    expect(isolate(common)).toEqual({ off: ['A', 'B', 'C'], also: ['Q0'], unclear: [] })
  })

  it('follows the feeders behind a block in between', () => {
    const r = isolate([breaker('A', 'M.1'), breaker('B', 'M.2'), dev('M', 'distribution-block', undefined, [term('1', 'in'), term('2', 'in'), term('3', 'bus')]), dev('X', 'contactor', undefined, [term('1', 'in', 'M.3')])])
    expect(r).toEqual({ off: ['A', 'B'], also: [], unclear: [] })
  })

  it('does not count N and PE as a supply', () => {
    const r = isolate([breaker('A', 'X.1'), dev('N', 'bus', undefined, [term('1', 'bus')]), dev('NB', 'distribution-block', undefined, [term('1', 'bus', undefined, { conductor: 'N' })]), dev('X', 'actuator', undefined, [term('1', 'in'), term('n', 'in', ['N.1', 'NB.1'])])])
    expect(r).toEqual({ off: ['A'], also: [], unclear: [] })
  })

  it('names both sources of a transfer switch, whatever its position', () => {
    const ats = (position?: string) => ({ ...dev('X', 'ats', undefined, [term('a', 'in', undefined, { group: 'I' }), term('b', 'in', undefined, { group: 'II' })]), position })
    for (const p of [undefined, 'I', 'II', '0']) expect(isolate([breaker('A', 'X.a'), breaker('B', 'X.b'), ats(p)]).off).toEqual(['A', 'B'])
    expect(isolate([breaker('A', 'X.a'), ats('I')])).toEqual({ off: ['A'], also: [], unclear: ['open-input:X'] })
  })

  it('takes bridged blocks as one, so the feed of either side counts', () => {
    const x = (to?: string) => dev('X', 'terminal', undefined, [term('1', 'in'), term('2', 'bus', to)])
    const y = dev('Y', 'terminal', undefined, [term('1', 'in'), term('2', 'bus')])
    expect(isolate([breaker('A', 'X.1'), breaker('B', 'Y.1'), x('Y.2'), y]).off).toEqual(['A', 'B'])
    // the bridged block without a feed of its own is no gap
    expect(isolate([breaker('A', 'X.1'), x('Y.2'), y])).toEqual({ off: ['A'], also: [], unclear: [] })
  })

  it('needs only the upper one when a feeder sits above the others', () => {
    const d1 = dev('D1', 'rcd', undefined, [term('1', 'in'), term('2', 'out', ['X.2', 'A.1'])])
    expect(isolate([d1, breaker('A', 'X.1'), dev('X', 'contactor', undefined, [term('1', 'in'), term('2', 'in')])])).toEqual({ off: ['D1'], also: [], unclear: [] })
  })

  it('says what is missing instead of guessing', () => {
    expect(isolate([dev('X', 'terminal')])).toEqual({ off: [], also: [], unclear: ['no-source:X'] })
    expect(isolate([dev('X', 'terminal', 'Y'), dev('Y', 'terminal', 'X')])).toMatchObject({ off: [], unclear: ['loop:X'] })
    // two breakers on one output wire: with one off the other still feeds it
    expect(isolate([breaker('X', 'B.2'), breaker('B', undefined)])).toMatchObject({ off: ['X'], unclear: ['tied-output:X'] })
  })
})

describe('the whole panel', () => {
  const all = (devices: Dev[], points: string[], input?: string) => {
    const d = tiny({ rows: [], devices, points: points.map((device, i) => ({ id: `p${i}`, kind: 'socket' as const, device, x: 0, y: 0 })), supply: { phases: 1, voltage: 230, maxPowerKw: 5, input } })
    const r = createIsolation(buildGraph(d)).isolateAll(d)
    return { off: r.required.map((x) => x.id), unclear: r.unclear.map((u) => `${u.code}:${u.device}`) }
  }
  const grid = [dev('M', 'meter'), dev('Q0', 'switch', 'M'), dev('A', 'mcb', 'Q0')]

  it('is the main switch alone when it cuts every circuit, with or without being named', () => {
    expect(all(grid, ['A'], 'Q0')).toEqual({ off: ['Q0'], unclear: [] })
    expect(all(grid, ['A'])).toEqual({ off: ['Q0'], unclear: [] })
  })

  it('adds the top of a circuit the main switch does not cut', () => {
    expect(all([...grid, dev('G', 'switch'), dev('B', 'mcb', 'G')], ['A', 'B'], 'Q0')).toEqual({ off: ['Q0', 'G'], unclear: [] })
  })

  it('does not take a terminal block for a main switch', () => {
    expect(all([dev('XB', 'distribution-block'), dev('D', 'rcd', 'XB'), dev('A', 'mcb', 'D')], ['A'], 'XB').off).toEqual(['D'])
  })

  it('reports a second input without a source', () => {
    const ats = dev('T', 'ats', undefined, [term('a', 'in', 'Q0.2', { group: 'I' }), term('b', 'in', undefined, { group: 'II' })])
    const r = all([dev('Q0', 'switch', undefined, [term('1', 'in'), term('2', 'out')]), ats, dev('A', 'mcb', 'T')], ['A'], 'Q0')
    expect(r).toEqual({ off: ['Q0'], unclear: ['open-input:T'] })
  })
})

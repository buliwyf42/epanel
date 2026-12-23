import { describe, expect, it } from 'vitest'
import { buildGraph } from '../graph'
import { createIsolation } from '../isolation'
import type { PanelInput } from '../schema'
import { tiny } from './fixture'

type Dev = NonNullable<PanelInput['devices']>[number]
type Term = NonNullable<Dev['terminals']>[number]
const term = (id: string, role: Term['role'], to?: string | string[], rest: Partial<Term> = {}): Term => ({ id, role, ...(to ? { to } : {}), ...rest })
const dev = (id: string, type: Dev['type'], upstream?: string, terminals: Term[] = []): Dev => ({ id, type, terminals, ...(upstream ? { upstream } : {}) })
const breaker = (id: string, to?: string | string[], upstream?: string) => dev(id, 'mcb', upstream, [term('1', 'in'), term('2', 'out', to)])
const block = (id: string, ...terms: Term[]) => dev(id, 'distribution-block', undefined, [term('1', 'in'), term('2', 'in'), term('3', 'bus'), ...terms])
const wiring = (devices: Dev[]) => createIsolation(buildGraph(tiny({ rows: [], points: [], devices })))

describe('two feeders', () => {
  const w = wiring([breaker('A', 'X.1'), breaker('B', 'X.2'), block('X'), dev('L', 'contactor', undefined, [term('1', 'in', 'X.3')])])

  it('stays live while one of them is on, in any order', () => {
    for (const off of ['A', 'B']) {
      const s = w.simulate(new Set([off]))
      expect([s.fed('X'), s.fed('L'), s.powered('L')]).toEqual(['live', 'live', 'live'])
    }
  })

  it('is dead with both off', () => {
    const s = w.simulate(new Set(['A', 'B']))
    expect([s.fed('X'), s.fed('L'), s.powered('L'), s.powered('A')]).toEqual(['dead', 'dead', 'dead', 'dead'])
  })

  it('takes a neutral neither as a supply that is missing nor as one that is left', () => {
    const n = wiring([breaker('A', 'X.1'), breaker('B', 'X.n'), dev('X', 'actuator', undefined, [term('1', 'in'), term('n', 'in', undefined, { conductor: 'N' })])])
    expect(n.simulate(new Set(['B'])).fed('X')).toBe('live')
    expect(n.simulate(new Set(['A'])).fed('X')).toBe('dead')
  })

  it('counts the feed of a bridged block and of a jumper between two inputs', () => {
    const bridged = wiring([breaker('A', 'X.1'), breaker('B', 'Y.1'), block('X', term('4', 'bus', 'Y.4')), block('Y', term('4', 'bus'))])
    expect(bridged.simulate(new Set(['A'])).fed('X')).toBe('live')
    expect(bridged.simulate(new Set(['A', 'B'])).fed('X')).toBe('dead')
    // F1 takes its supply from the clamp of F3
    const jumper = wiring([breaker('Q', 'F3.1'), breaker('F3'), dev('F1', 'rcd', undefined, [term('1', 'in', 'F3.1'), term('2', 'out')])])
    expect(jumper.simulate(new Set(['F3'])).fed('F1')).toBe('live')
    expect(jumper.simulate(new Set(['Q'])).fed('F1')).toBe('dead')
    const byHand = wiring([dev('Q', 'mcb'), breaker('F3', undefined, 'Q'), dev('F1', 'rcd', undefined, [term('1', 'in', 'F3.1')])])
    expect(byHand.simulate(new Set(['Q'])).fed('F1')).toBe('dead')
  })
})

describe('back-feed through a parallel feeder', () => {
  // Q1 → A ┐
  //    └ K ├ X
  // Q2 → B ┘
  const net = (conductors: Partial<Record<'A' | 'B', Term['conductor']>> = {}) => {
    const x = dev('X', 'distribution-block', undefined, [term('1', 'in', undefined, { conductor: conductors.A }), term('2', 'in', undefined, { conductor: conductors.B })])
    return wiring([dev('Q1', 'mcb'), dev('Q2', 'mcb'), breaker('A', 'X.1', 'Q1'), breaker('B', 'X.2', 'Q2'), dev('K', 'contactor', 'Q1'), x])
  }

  it('is unclear for everything the live feeder can reach from behind', () => {
    const s = net().simulate(new Set(['Q1']))
    expect([s.fed('X'), s.fed('A'), s.powered('A'), s.fed('K')]).toEqual(['live', 'unclear', 'unclear', 'unclear'])
    // A open: only its own output is reached
    const open = net().simulate(new Set(['Q1', 'A']))
    expect([open.fed('A'), open.powered('A'), open.fed('K')]).toEqual(['unclear', 'unclear', 'dead'])
  })

  it('makes the switch-off answer say so too', () => {
    expect(net().isolate('K')).toMatchObject({ required: [{ id: 'Q1' }], unclear: [{ code: 'back-feed' }] })
  })

  it('is checked for the whole panel as well', () => {
    // the load on A gets power from K through the block, and only A has a point
    const devices = [breaker('A', 'X.1'), dev('K', 'contactor', undefined, [term('1', 'in'), term('2', 'out', 'X.2')]), block('X')]
    const w = createIsolation(buildGraph(tiny({ rows: [], devices, points: [{ id: 'p', kind: 'socket', device: 'A', x: 0, y: 0 }] })))
    expect(w.isolateAll({ supply: {} as never })).toMatchObject({ required: [{ id: 'A' }], unclear: [{ code: 'back-feed', device: 'A' }] })
  })

  it('does not cross between known, different phases or from a common main switch', () => {
    expect(net({ A: 'L1', B: 'L2' }).simulate(new Set(['Q1'])).fed('K')).toBe('dead')
    const common = wiring([dev('Q', 'mcb'), breaker('A', 'X.1', 'Q'), breaker('B', 'X.2', 'Q'), block('X')]).simulate(new Set(['Q']))
    expect([common.fed('A'), common.fed('X')]).toEqual(['dead', 'dead'])
  })
})

describe('transfer switch', () => {
  const net = (position?: string, second = true) => {
    const ats = { ...dev('S', 'ats', undefined, [term('a', 'in', undefined, { group: 'I' }), term('b', 'in', undefined, { group: 'II' }), term('2', 'out', 'X.1')]), position }
    return wiring([breaker('A', 'S.a'), breaker('B', second ? 'S.b' : undefined), ats, dev('X', 'terminal', undefined, [term('1', 'in')])])
  }
  const at = (position: string | undefined, off: string[], second = true) => {
    const s = net(position, second).simulate(new Set(off))
    return { switch: s.fed('S'), load: s.fed('X'), note: s.byPosition.map((d) => d.id) }
  }

  it('follows the selected position for the load, while the switch itself keeps its other input', () => {
    expect(at('I', ['A'])).toEqual({ switch: 'live', load: 'dead', note: ['S'] })
    expect(at('I', ['B'])).toEqual({ switch: 'live', load: 'live', note: [] })
    expect(at('II', ['A'])).toEqual({ switch: 'live', load: 'live', note: [] })
    expect(at('0', [])).toEqual({ switch: 'live', load: 'dead', note: ['S'] })
    expect(at('I', ['A', 'B'])).toEqual({ switch: 'dead', load: 'dead', note: [] })
  })

  it('does not guess a position that is not entered', () => {
    for (const p of [undefined, 'III']) {
      expect(at(p, []).load).toBe('live')
      expect(at(p, ['A']).load).toBe('unclear')
      expect(at(p, ['A', 'B']).load).toBe('dead')
    }
  })

  it('takes an input entered as N or PE for no missing supply', () => {
    const second = (conductor?: Term['conductor']) => {
      const ats = { ...dev('S', 'ats', 'A', [term('a', 'in', undefined, { group: 'I', conductor: 'L1' }), term('b', 'in', undefined, { group: 'II', conductor }), term('2', 'out', 'X.1')]), position: 'I' }
      return wiring([dev('A', 'mcb'), ats, dev('X', 'terminal', undefined, [term('1', 'in')])])
    }
    expect(second('PE').simulate(new Set(['A'])).fed('X')).toBe('dead')
    expect(second('PE').isolate('X')).toMatchObject({ required: [{ id: 'A' }], unclear: [] })
    expect(second().simulate(new Set(['A'])).fed('X')).toBe('unclear')
  })

  it('is never dead with an input whose source is not documented', () => {
    for (const p of ['I', '0', undefined]) expect(at(p, ['A'], false)).toMatchObject({ switch: 'unclear', load: 'unclear' })
    expect(at('II', ['A'], false).load).toBe('unclear')
  })
})

describe('devices that feed each other', () => {
  // Y → X → Y: where the power really comes in is missing from the data, so switching one of them off proves nothing
  const loop = wiring([dev('X', 'terminal', 'Y'), dev('Y', 'mcb', 'X'), dev('Z', 'contactor', 'X')])

  it('are never dead, whichever of them is off', () => {
    for (const off of [[], ['Y'], ['X'], ['X', 'Y']]) {
      const s = loop.simulate(new Set(off))
      expect([s.fed('X'), s.fed('Y'), s.fed('Z')]).toEqual(['unclear', 'unclear', 'unclear'])
    }
  })

  it('leave the switch-off answer open, for the circuit and for the whole panel', () => {
    for (const id of ['X', 'Y', 'Z']) expect(loop.isolate(id).unclear).toContainEqual({ code: 'loop', device: 'Y' })
    for (const input of ['Y', undefined]) expect(loop.isolateAll({ supply: { input } as never }).unclear).toContainEqual({ code: 'loop', device: 'Y' })
  })

  it('reach the output of the one that is off, and what else hangs on that wire', () => {
    const w = wiring([breaker('Y', ['X.1', 'Z.1']), block('X', term('4', 'out', 'Y.1')), dev('Z', 'contactor', undefined, [term('1', 'in')])])
    const s = w.simulate(new Set(['Y']))
    expect([s.powered('Y'), s.fed('X'), s.fed('Z')]).toEqual(['unclear', 'unclear', 'unclear'])
  })

  it('are found through a bridged block', () => {
    const w = wiring([breaker('F', 'X.1'), block('X', term('4', 'bus', 'Y.4')), block('Y', term('4', 'bus'), term('5', 'out', 'F.1'))])
    const s = w.simulate(new Set(['F']))
    expect([s.fed('X'), s.fed('Y')]).toEqual(['unclear', 'unclear'])
  })

  it('do not touch circuits outside', () => {
    const w = wiring([dev('X', 'terminal', 'Y'), dev('Y', 'mcb', 'X'), dev('A', 'mcb'), dev('B', 'terminal', 'A')])
    expect(w.simulate(new Set(['A'])).fed('B')).toBe('dead')
    expect(w.isolate('B')).toMatchObject({ required: [{ id: 'A' }], unclear: [] })
  })
})

describe('gaps in the data', () => {
  it('are unclear, never dead', () => {
    // unknown feeder
    expect(wiring([dev('A', 'mcb'), dev('X', 'terminal', 'gone')]).simulate(new Set(['A'])).fed('X')).toBe('unclear')
    // a device that is not in the data
    expect(wiring([dev('A', 'mcb')]).simulate(new Set(['A'])).fed('gone')).toBe('unclear')
    // the hand-set feeder and the links disagree
    const conflict = wiring([breaker('A', 'X.1'), dev('B', 'mcb'), dev('X', 'contactor', 'B', [term('1', 'in')])])
    expect(conflict.simulate(new Set(['A'])).fed('X')).toBe('unclear')
    // two outputs on one wire
    const tied = wiring([breaker('A', 'B.2'), breaker('B'), dev('X', 'terminal', 'A')])
    expect(tied.simulate(new Set(['A'])).fed('X')).toBe('unclear')
    expect(tied.simulate(new Set(['A', 'B'])).fed('X')).toBe('dead')
  })

  it('a breaker with its own supply on its output is bypassed, not isolated', () => {
    const w = wiring([breaker('Q', ['A.1', 'A.2']), breaker('A', 'X.1'), dev('X', 'terminal', undefined, [term('1', 'in')])])
    const s = w.simulate(new Set(['A']))
    expect([s.powered('A'), s.fed('X')]).toEqual(['unclear', 'live'])
    expect(w.simulate(new Set(['Q'])).fed('X')).toBe('dead')
    expect(w.isolate('A').unclear.length).toBeGreaterThan(0)
  })

  it('a jumper that leads to an undocumented supply is a gap', () => {
    const f1 = dev('F1', 'rcd', undefined, [term('1', 'in', 'F3.1'), term('3', 'in')])
    expect(wiring([breaker('Q', 'F1.3'), breaker('F3'), f1]).simulate(new Set(['Q'])).fed('F1')).toBe('unclear')
  })

  it('a contactor that is off does not prove its load dead', () => {
    const w = wiring([dev('A', 'mcb'), dev('K', 'contactor', 'A'), dev('X', 'terminal', 'K')])
    expect(w.simulate(new Set(['K'])).fed('X')).toBe('unclear')
    expect(w.simulate(new Set(['K', 'A'])).fed('X')).toBe('dead')
  })
})

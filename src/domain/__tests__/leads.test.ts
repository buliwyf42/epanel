import { describe, expect, it } from 'vitest'
import { drawLeads } from '@/components/panel/leadPaths'
import { HEIGHT, MODULE } from '@/components/panel/geometry'
import { placeCombs } from '../combs'
import { buildGraph } from '../graph'
import { layoutPanel } from '../layout'
import { createLeads, routesFor } from '../leads'
import type { PanelInput } from '../schema'
import { tiny } from './fixture'

type Devices = NonNullable<PanelInput['devices']>
type Rows = NonNullable<PanelInput['rows']>

const breaker = (id: string, extra: Partial<Devices[number]> = {}, to?: string): Devices[number] => ({
  id,
  type: 'mcb',
  terminals: [
    { id: '1', side: 'top', role: 'in', conductor: 'L1', ...(to ? { to } : {}) },
    { id: '2', side: 'bottom', role: 'out', conductor: 'L1' },
  ],
  ...extra,
})

function setup(devices: Devices, rows: Rows = [{ id: 'r1', modules: 12, items: devices.map((d) => d.id) }]) {
  const data = tiny({ devices, rows, points: [] })
  const g = buildGraph(data)
  const { leadsOf } = createLeads(data, g)
  const frame = { x0: 0, x1: 12 * MODULE, rowY: (i: number) => 100 + i * 240 }
  return { data, leadsOf, draw: (id: string) => drawLeads(leadsOf(id), layoutPanel(data), placeCombs(data), frame) }
}
const short = (ls: ReturnType<ReturnType<typeof setup>['leadsOf']>) => ls.map((l) => `${l.target} ${l.conductor ?? '-'} ${l.flow ?? '-'}${l.byHand ? ' byHand' : ''}${l.doubt ? ` ${l.doubt}` : ''}`)

describe('the wires of a device', () => {
  it('finds a link from both ends, whichever one stores it', () => {
    const { leadsOf } = setup([breaker('Q1'), breaker('F1', {}, 'Q1.2')])
    expect(short(leadsOf('F1'))).toEqual(['Q1.2 L1 in'])
    expect(short(leadsOf('Q1'))).toEqual(['F1.1 L1 out'])
  })

  it('counts a link entered on both ends, and a jumper on the device itself, once', () => {
    const q = breaker('Q1')
    q.terminals![1]!.to = 'F1.1'
    const f = breaker('F1', {}, 'Q1.2')
    f.terminals!.push({ id: '3', to: 'F1.4' }, { id: '4' })
    expect(short(setup([q, f]).leadsOf('F1'))).toEqual(['Q1.2 L1 in', 'F1.4 - -'])
  })

  it('takes the conductor from the end that names it and gives N no direction', () => {
    const { leadsOf } = setup([
      { id: 'X', type: 'bus', terminals: [{ id: '1', role: 'bus', conductor: 'N' }] },
      { id: 'F1', type: 'rcbo', terminals: [{ id: 'N', role: 'in', to: 'X.1' }] },
    ])
    expect(short(leadsOf('F1'))).toEqual(['X.1 N -'])
  })

  it('leaves the conductor open when no end names it', () => {
    const { leadsOf } = setup([
      { id: 'A', type: 'mcb', terminals: [{ id: '2', role: 'out' }] },
      { id: 'B', type: 'mcb', terminals: [{ id: '1', role: 'in', to: 'A.2' }] },
    ])
    expect(short(leadsOf('B'))).toEqual(['A.2 - in'])
  })

  it('names only its own connections, not those further up', () => {
    const { leadsOf } = setup([breaker('Q1'), breaker('F1', {}, 'Q1.2'), breaker('F2', {}, 'F1.2')])
    expect(short(leadsOf('F2'))).toEqual(['F1.2 L1 in'])
  })

  it('shows a hand-set feeder from both ends, without a screw', () => {
    const { leadsOf } = setup([{ id: 'Q1', type: 'switch' }, { id: 'F1', type: 'mcb', upstream: 'Q1' }])
    expect(short(leadsOf('F1'))).toEqual(['Q1 - in byHand'])
    expect(short(leadsOf('Q1'))).toEqual(['F1 - out byHand'])
    expect(leadsOf('F1')[0]!.from.terminal).toBeUndefined()
  })

  it('draws no wire for a hand-set feeder that sits further up the linked chain', () => {
    const { leadsOf } = setup([breaker('Q1'), breaker('F1', {}, 'Q1.2'), breaker('F2', { upstream: 'Q1' }, 'F1.2')])
    expect(short(leadsOf('F2'))).toEqual(['F1.2 L1 in'])
    expect(short(leadsOf('Q1'))).toEqual(['F1.1 L1 out'])
  })

  it('has nothing to say about a device without connections', () => {
    expect(setup([breaker('F1')]).leadsOf('F1')).toEqual([])
    expect(setup([breaker('F1')]).leadsOf('nope')).toEqual([])
  })
})

describe('wires that are not certain', () => {
  it('marks both candidates when the hand-set feeder and the links disagree', () => {
    const { leadsOf } = setup([breaker('Q1'), breaker('Q2'), breaker('F1', { upstream: 'Q2' }, 'Q1.2')])
    expect(short(leadsOf('F1'))).toEqual(['Q1.2 L1 in conflict', 'Q2 - in byHand conflict'])
    expect(short(leadsOf('Q2'))).toEqual(['F1 - out byHand conflict'])
  })

  it('marks an end that does not exist', () => {
    const { leadsOf } = setup([breaker('F1', {}, 'Q9.2'), { id: 'F2', type: 'mcb', upstream: 'Q9' }])
    expect(short(leadsOf('F1'))).toEqual(['Q9.2 L1 - unknown-target'])
    expect(short(leadsOf('F2'))).toEqual(['Q9 - in byHand unknown-target'])
  })

  it('names no conductor when the ends contradict each other', () => {
    const f = breaker('F1', {}, 'Q1.2')
    f.terminals![0]!.conductor = 'L2'
    expect(short(setup([breaker('Q1'), f]).leadsOf('F1'))).toEqual(['Q1.2 - in conductor-mismatch'])
  })

  it('marks two outputs on one wire', () => {
    const f = breaker('F1')
    f.terminals![1]!.to = 'Q1.2'
    expect(short(setup([breaker('Q1'), f]).leadsOf('F1'))).toEqual(['Q1.2 L1 - direction'])
  })
})

describe('a comb busbar', () => {
  const devices = [breaker('Q1'), breaker('F1'), breaker('F2')]
  const rows: Rows = [{ id: 'r1', modules: 12, items: ['Q1', 'F1', 'F2'], combs: [{ id: 'K1', first: 'F1', last: 'F2', conductors: ['L2'], feed: 'Q1.2' }] }]

  it('belongs to the wires of a breaker under it, together with its feed', () => {
    const ls = setup(devices, rows).leadsOf('F2')
    // the conductor entered on the breaker wins over the one counted off along the comb
    expect(short(ls)).toEqual(['K1.2 L1 in', 'Q1.2 L1 in'])
    expect(ls[1]!.viaComb).toBe('K1')
  })

  it('leaves out the feeds of the phases the breaker does not use', () => {
    const q: Devices[number] = { id: 'Q1', type: 'switch', poles: 3, terminals: (['L1', 'L2', 'L3'] as const).map((conductor, i) => ({ id: String(2 * i + 2), side: 'bottom', role: 'out', conductor })) }
    const f = breaker('F1')
    f.terminals![0]!.conductor = 'L2'
    const three: Rows = [{ id: 'r1', modules: 12, items: ['Q1', 'F1'], combs: [{ id: 'K1', first: 'F1', last: 'F1', conductors: ['L1', 'L2', 'L3'], feed: ['Q1.2', 'Q1.4', 'Q1.6'] }] }]
    expect(short(setup([q, f], three).leadsOf('F1'))).toEqual(['K1.1 L2 in', 'Q1.4 L2 in'])
  })

  it('is one wire for the device that feeds it', () => {
    expect(short(setup(devices, rows).leadsOf('Q1'))).toEqual(['K1.feed L1 out'])
  })

  it('is drawn as the bar itself, with one wire to its feed', () => {
    const d = setup(devices, rows).draw('F2')
    expect([...d.combs]).toEqual(['K1'])
    expect(d.paths.filter((p) => p.points.length).map((p) => p.lead.target)).toEqual(['Q1.2'])
  })
})

describe('drawing the wires', () => {
  it('starts and ends on the screws and keeps to right angles', () => {
    const rows: Rows = [{ id: 'r1', modules: 12, items: ['Q1'] }, { id: 'r2', modules: 12, items: ['F1'] }, { id: 'r3', modules: 12, items: ['F2'] }]
    const { draw } = setup([breaker('Q1'), breaker('F1', {}, 'Q1.2'), breaker('F2', {}, 'Q1.2')], rows)
    for (const [id, row] of [['F1', 1], ['F2', 2]] as const) {
      const { points, screws } = draw(id).paths[0]!
      expect(points[0]).toEqual([MODULE / 2, 100 + row * 240 + 16])
      expect(points.at(-1)).toEqual([MODULE / 2, 100 + HEIGHT - 16])
      expect(screws).toEqual([points[0], points.at(-1)])
      points.slice(1).forEach(([x, y], i) => expect(x === points[i]![0] || y === points[i]![1]).toBe(true))
    }
  })

  it('gives every wire a lane of its own', () => {
    const { draw } = setup([breaker('Q1'), ...['F1', 'F2', 'F3'].map((id) => breaker(id, {}, 'Q1.2'))])
    const lanes = draw('Q1').paths.map((p) => p.points[1]![1])
    expect(new Set(lanes).size).toBe(3)
  })

  it('marks no screw for a hand-set feeder', () => {
    const p = setup([{ id: 'Q1', type: 'switch' }, { id: 'F1', type: 'mcb', upstream: 'Q1' }]).draw('F1').paths[0]!
    expect(p.points.length).toBeGreaterThan(0)
    expect(p.screws).toEqual([])
  })

  it('names an end outside the panel instead of drawing one', () => {
    const { draw } = setup([breaker('Z1'), breaker('F1', {}, 'Z1.2'), breaker('F2', {}, 'Q9.2')], [{ id: 'r1', modules: 12, items: ['F1', 'F2'] }])
    expect(draw('F1').tags).toMatchObject([{ text: '→ Z1.2', doubt: false }])
    expect(draw('F2').tags).toMatchObject([{ text: '? Q9.2', doubt: true }])
    expect(draw('Z1').tags).toMatchObject([{ text: '→ Z1' }])
  })
})

describe('entered cable runs', () => {
  const data = tiny({
    points: [
      { id: 'p1', kind: 'socket', device: 'A1', x: 0, y: 0 },
      { id: 'p2', kind: 'data', x: 500, y: 0 },
    ],
    routes: [
      { id: 'own', device: 'A1', points: [[0, 300], [0, 0]] },
      { id: 'other', device: 'A2', points: [[0, 300], [0, 0]] },
      { id: 'low', kind: 'low', points: [[500, 300], [500, 0]] },
    ],
  })
  const ids = (devices: string[], point?: string) => routesFor(data, new Set(devices), data.points.find((p) => p.id === point)).map((r) => r.id)

  it('are those of the circuit, not of another one ending at the same place', () => {
    expect(ids(['A1'], 'p1')).toEqual(['own'])
  })
  it('include a run without a device that ends at the point', () => {
    expect(ids([], 'p2')).toEqual(['low'])
    expect(ids(['A1'])).toEqual(['own'])
  })
})

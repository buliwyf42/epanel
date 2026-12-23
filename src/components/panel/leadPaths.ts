// Where the wires of one device are drawn over the enclosure. Screws are where DeviceModule draws them; the way between
// them is schematic: out of the device, along the gap between the rails, and at the edge from rail to rail.
import type { PlacedComb } from '@/domain/combs'
import type { Lead, LeadEnd } from '@/domain/leads'
import type { PlacedItem, RowLayout } from '@/domain/layout'
import { shownTerminals } from '@/domain/terminals'
import { HEIGHT, MODULE, RAIL_PAD } from './geometry'

export interface Frame {
  // left end of the rails
  x0: number
  // right end of the longest rail
  x1: number
  rowY(i: number): number
}

type Side = 'top' | 'bottom'
interface Anchor {
  x: number
  y: number
  row: number
  side: Side
}

export interface LeadPath {
  lead: Lead
  // corner points, from the device outwards
  points: [number, number][]
  // screws to mark; a lead without terminals has none
  screws: [number, number][]
}

export interface LeadTag {
  x: number
  y: number
  anchor: 'start' | 'end'
  text: string
  doubt: boolean
}

export interface LeadDrawing {
  paths: LeadPath[]
  // where a wire ends outside this drawing
  tags: LeadTag[]
  // combs that belong to the wiring
  combs: Set<string>
}

const LANES = 30
const TAG_NAMES = 3

function screw(item: PlacedItem, end: LeadEnd): { x: number; y: number; side: Side } | undefined {
  const d = item.device!
  const t = end.terminal
  if (!t) return undefined
  const W = item.width * MODULE
  if (d.type === 'bus') {
    const i = d.terminals.findIndex((o) => o.id === t.id)
    return { x: 6 + (i + 0.5) * ((W - 12) / d.terminals.length), y: 88, side: t.side }
  }
  const row = shownTerminals(d).filter((o) => o.side === t.side)
  const i = row.findIndex((o) => o.id === t.id)
  if (i < 0) return undefined
  const block = d.type === 'distribution-block'
  const inset = block ? 64 : d.type === 'terminal' ? 40 : 16
  const x = block ? 3 + (i + 0.5) * ((W - 6) / row.length) : (i + 0.5) * (W / row.length)
  return { x, y: t.side === 'top' ? inset : HEIGHT - inset, side: t.side }
}

export function drawLeads(leads: readonly Lead[], layout: readonly RowLayout[], placedCombs: readonly PlacedComb[], f: Frame): LeadDrawing {
  const items = new Map(layout.flatMap((r) => r.items.flatMap((i) => (i.device ? [[i.device.id, i] as const] : []))))
  const combs = new Map(placedCombs.map((c) => [c.comb.id, c]))
  const rowOf = (end?: LeadEnd) => (end ? (items.get(end.device.id)?.rowIndex ?? combs.get(end.device.id)?.rowIndex) : undefined)

  function anchor(end: LeadEnd, other: LeadEnd | undefined, nearX?: number): Anchor | undefined {
    const comb = combs.get(end.device.id)
    if (comb) {
      const a = f.x0 + comb.start * MODULE + 6
      const b = f.x0 + comb.end * MODULE - 6
      const side = comb.comb.side
      return { x: Math.min(b, Math.max(a, nearX ?? a)), y: f.rowY(comb.rowIndex) + (side === 'top' ? 4 : HEIGHT - 5), row: comb.rowIndex, side }
    }
    const item = items.get(end.device.id)
    if (!item) return undefined
    const x = f.x0 + item.start * MODULE
    const y = f.rowY(item.rowIndex)
    const s = screw(item, end)
    if (s) return { x: x + s.x, y: y + s.y, row: item.rowIndex, side: s.side }
    // no screw entered: the edge that faces the other device
    const below = (rowOf(other) ?? 0) > item.rowIndex
    return { x: x + (item.width * MODULE) / 2, y: below ? y + HEIGHT : y, row: item.rowIndex, side: below ? 'bottom' : 'top' }
  }

  const used = new Set<string>()
  const drawn: { lead: Lead; a: Anchor; b?: Anchor }[] = []
  for (const lead of leads) {
    const ends = [lead.from, lead.to].map((e) => (e && combs.has(e.device.id) ? e.device.id : undefined))
    for (const c of ends) if (c) used.add(c)
    const first = anchor(lead.from, lead.to)
    const b = lead.to && anchor(lead.to, lead.from, first?.x)
    // a comb end moves to where its partner is
    const a = ends[0] ? anchor(lead.from, lead.to, b?.x) : first
    if (a) drawn.push({ lead, a, b })
    else if (b) drawn.push({ lead: { ...lead, from: lead.to!, to: lead.from, target: lead.from.device.id }, a: b })
  }

  // a tooth sits on the screw itself: the bar is the wire
  const onTooth = ({ lead }: { lead: Lead }) => !!lead.to && !lead.byHand && [lead.from, lead.to].some((e) => combs.has(e.device.id) && e.terminal?.id !== 'feed')
  const wires = drawn.filter((d) => !onTooth(d))
  // where along the bar a comb takes its feed is not in the data
  const hasScrew = (e?: LeadEnd) => !!e?.terminal && !combs.has(e.device.id)

  const gapOf = (p: Anchor) => (p.side === 'top' ? p.row : p.row + 1)
  const lanes = new Map<number, number>()
  const total = new Map<number, number>()
  const gapsOf = (w: { a: Anchor; b?: Anchor }) => [...new Set([gapOf(w.a), ...(w.b ? [gapOf(w.b)] : [])])]
  for (const w of wires) for (const g of gapsOf(w)) total.set(g, (total.get(g) ?? 0) + 1)
  const across = wires.filter((w) => gapsOf(w).length > 1).length
  let edge = 0

  const paths: LeadPath[] = drawn.filter(onTooth).map(({ lead, a, b }) => ({ lead, points: [], screws: [combs.has(lead.from.device.id) ? b! : a].map((p) => [p.x, p.y]) }))
  const outside = new Map<string, { a: Anchor; y: number; names: string[]; doubt: boolean }>()
  for (const { lead, a, b } of wires) {
    const lane = new Map<number, number>()
    for (const g of gapsOf({ a, b })) {
      const n = lanes.get(g) ?? 0
      lanes.set(g, n + 1)
      lane.set(g, f.rowY(g) - LANES - 4 + ((n + 0.5) * LANES) / total.get(g)!)
    }
    const ya = lane.get(gapOf(a))!
    const screws = [a, ...(b ? [b] : [])].filter((_, i) => hasScrew(i ? lead.to : lead.from)).map((p): [number, number] => [p.x, p.y])
    if (!b) {
      const key = `${a.row}:${a.side}:${lead.from.device.id}`
      const o = outside.get(key) ?? { a, y: f.rowY(gapOf(a)) - 4 - LANES / 2, names: [], doubt: false }
      if (!o.names.includes(lead.target)) o.names.push(lead.target)
      o.doubt ||= !!lead.doubt
      outside.set(key, o)
      paths.push({ lead, points: [[a.x, a.y], [a.x, o.y]], screws })
      continue
    }
    const yb = lane.get(gapOf(b))!
    if (gapOf(a) === gapOf(b)) {
      paths.push({ lead, points: [[a.x, a.y], [a.x, ya], [b.x, ya], [b.x, b.y]], screws })
      continue
    }
    const left = a.x - f.x0 + (b.x - f.x0) <= f.x1 - a.x + (f.x1 - b.x)
    const off = 3 + ((edge++ + 0.5) * (RAIL_PAD - 4)) / across
    const x = left ? f.x0 - off : f.x1 + off
    paths.push({ lead, points: [[a.x, a.y], [a.x, ya], [x, ya], [x, yb], [b.x, yb], [b.x, b.y]], screws })
  }

  const middle = (f.x0 + f.x1) / 2
  const tags = [...outside.values()].map(({ a, y, names, doubt }): LeadTag => {
    const more = names.length > TAG_NAMES ? ` +${names.length - TAG_NAMES}` : ''
    // away from the nearer edge, so a long name stays inside the enclosure
    return { x: a.x, y, anchor: a.x < middle ? 'start' : 'end', text: `${doubt ? '? ' : '→ '}${names.slice(0, TAG_NAMES).join(', ')}${more}`, doubt }
  })
  return { paths, tags, combs: used }
}

// The wiring of one device, for drawing: every documented connection that ends on it, and nothing that is not in the data.
// The data knows which screws are joined and often the conductor, never the way the wire takes inside the enclosure.
import type { PowerGraph } from './graph'
import { createIsolation } from './isolation'
import { linksOf, resolveRef, type Device, type PanelData, type PlanPoint, type Route, type Terminal } from './model'
import { pointAt } from './routing'
import { isNeutral, refKey } from './terminals'

export interface LeadEnd {
  device: Device
  // missing when only the feeder is entered, not the screw
  terminal?: Terminal
}

export type LeadDoubt =
  // the other end is not in the data
  | 'unknown-target'
  // the two ends name different conductors
  | 'conductor-mismatch'
  // the hand-set feeder and the terminal links disagree
  | 'conflict'
  // two outputs on one wire: which one feeds the other is not known
  | 'direction'

export interface Lead {
  key: string
  from: LeadEnd
  to?: LeadEnd
  // the other end as entered, also when it does not exist
  target: string
  conductor?: Terminal['conductor']
  // seen from `from`; missing for N, PE and links without a direction
  flow?: 'in' | 'out'
  // from the "fed from" field alone, so the screws are unknown
  byHand: boolean
  doubt?: LeadDoubt
  // the comb this lead feeds, when it does not end on the device itself but on the comb over its screws
  viaComb?: string
}

type Wiring = Pick<PanelData, 'devices' | 'rows'>

export function createLeads(data: Wiring, g: PowerGraph) {
  const combs = new Set(data.rows.flatMap((r) => r.combs.map((c) => c.id)))
  const isolation = createIsolation(g)

  function linked(d: Device): Lead[] {
    const out = new Map<string, Lead>()
    for (const terminal of d.terminals) {
      const own = refKey(d.id, terminal.id)
      for (const o of g.terminals.links.get(own) ?? []) {
        const target = refKey(o.device.id, o.terminal.id)
        // a link entered on both ends, or from one screw of the device to another, is still one wire
        const key = [own, target].sort().join('|')
        if (out.has(key)) continue
        const toComb = combs.has(d.id) || combs.has(o.device.id)
        const a = terminal.conductor
        const b = o.terminal.conductor
        const neutral = isNeutral({ device: d, terminal }) || isNeutral(o)
        const same = o.device.id === d.id
        const roles = `${terminal.role}>${o.terminal.role}`
        const flow = neutral || same ? undefined : ['out>in', 'out>bus', 'bus>in'].includes(roles) ? 'out' : ['in>out', 'bus>out', 'in>bus'].includes(roles) ? 'in' : undefined
        // the conductor of a tooth is counted off along the rail, so the one entered on the device wins
        const doubt = a && b && a !== b && !toComb ? 'conductor-mismatch' : roles === 'out>out' && !neutral && !toComb && !same ? 'direction' : undefined
        out.set(key, { key, from: { device: d, terminal }, to: o, target, conductor: doubt === 'conductor-mismatch' ? undefined : combs.has(d.id) ? (b ?? a) : (a ?? b), flow, byHand: false, doubt })
      }
      for (const target of linksOf(terminal))
        if (!resolveRef(target, [...g.byId.values()])) out.set(`${own}|${target}`, { key: `${own}|${target}`, from: { device: d, terminal }, target, conductor: terminal.conductor, byHand: false, doubt: 'unknown-target' })
    }
    return [...out.values()]
  }

  const conflictOf = (d: Device) => isolation.conflicts(d.id).find((c) => c.device === d.id)?.other
  // the hand-set feeder counts where no terminal link names one, as everywhere else; against the links it is a contradiction
  function handSet(d: Device): { feeder: string; doubt?: LeadDoubt } | undefined {
    if (!d.upstream) return undefined
    if (conflictOf(d) === d.upstream) return { feeder: d.upstream, doubt: 'conflict' }
    if (!isolation.sources(d.id).inputs.some((i) => !i.at && i.from === d.upstream)) return undefined
    return { feeder: d.upstream, doubt: g.byId.has(d.upstream) ? undefined : 'unknown-target' }
  }

  function leadsOf(id: string): Lead[] {
    const d = g.byId.get(id)
    if (!d) return []
    const out = linked(d)
    const own = handSet(d)
    if (own) {
      const to = g.byId.get(own.feeder)
      out.push({ key: `${id}<${own.feeder}`, from: { device: d }, ...(to ? { to: { device: to } } : {}), target: own.feeder, flow: 'in', byHand: true, doubt: own.doubt })
      // which of the two is right only the wiring can tell
      if (own.doubt === 'conflict') for (const l of out) if (!l.byHand && l.flow === 'in') l.doubt ??= 'conflict'
    }
    for (const x of g.byId.values()) {
      const theirs = x.id === id ? undefined : handSet(x)
      if (theirs?.feeder !== id) continue
      out.push({ key: `${x.id}<${id}`, from: { device: d }, to: { device: x }, target: x.id, flow: 'out', byHand: true, doubt: theirs.doubt })
    }
    // a comb over the screws of the device is part of its wiring, and so is what that comb is fed from
    if (!combs.has(id)) {
      const over = new Map<Device, Lead['conductor'][]>()
      for (const l of out) if (l.to && l.flow !== 'out' && combs.has(l.to.device.id)) over.set(l.to.device, [...(over.get(l.to.device) ?? []), l.conductor])
      for (const [comb, used] of over)
        for (const l of linked(comb)) {
          // a comb on L1 L2 L3 has three feeds, a breaker on L2 only hangs on one of them
          const mine = !l.conductor || used.includes(undefined) || used.includes(l.conductor)
          if (l.from.terminal?.id === 'feed' && l.to?.device.id !== id && mine) out.push({ ...l, viaComb: comb.id })
        }
    }
    return out
  }

  return { leadsOf }
}

// the entered cable runs of some devices, plus those without a device of their own that end at `point`. The ends are
// matched to points the way the 3D view does it
export function routesFor(data: Pick<PanelData, 'routes' | 'points'>, devices: ReadonlySet<string>, point?: PlanPoint): Route[] {
  return data.routes.filter((r) => {
    if (r.device) return devices.has(r.device)
    return !!point && [r.points[0]!, r.points.at(-1)!].some(([x, y]) => pointAt(data.points, x, y)?.id === point.id)
  })
}

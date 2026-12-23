// Comb busbars. The graph sees each comb as a distribution block of its own: one terminal takes the comb's feed, one
// tooth per covered terminal links to it. Feeding, "what goes dark" and the clamp count then work without a special case.
import { layoutPanel } from './layout'
import { linksOf, resolveRef, type Comb, type Device, type PanelData, type Terminal } from './model'
import { buildTerminalIndex, isNeutral, refKey } from './terminals'

export interface CombTooth {
  device: Device
  terminal: Terminal
  conductor: Comb['conductors'][number]
  // modules from the left end of the rail, at the screw
  x: number
}

export interface PlacedComb {
  comb: Comb
  rowIndex: number
  // modules from the left end of the rail
  start: number
  end: number
  teeth: CombTooth[]
}

// the comb's span from the first to the last device; teeth go to the entered terminals on its side, at the same
// x as the screws are drawn. Devices without entered terminals get no tooth: there is nothing to link to.
export function placeCombs(data: Pick<PanelData, 'rows' | 'devices'>): PlacedComb[] {
  const layout = layoutPanel(data)
  const out: PlacedComb[] = []
  data.rows.forEach((row, rowIndex) => {
    for (const comb of row.combs ?? []) {
      const items = layout[rowIndex]?.items ?? []
      const a = items.findIndex((i) => i.device?.id === comb.first)
      const b = items.findIndex((i) => i.device?.id === comb.last)
      if (a < 0 || b < 0) continue
      const span = items.slice(Math.min(a, b), Math.max(a, b) + 1)
      const start = span[0]!.start
      const end = span.at(-1)!.start + span.at(-1)!.width
      const teeth: CombTooth[] = []
      for (const it of span) {
        if (!it.device) continue
        const ts = it.device.terminals.filter((t) => t.side === comb.side)
        ts.forEach((terminal, k) => {
          const x = it.start + (k + 0.5) * (it.width / ts.length)
          // ponytail: the conductor follows the module under the tooth, right for 1-TE poles; wider poles may need a manual check
          const conductor = comb.conductors[Math.floor(x - start) % comb.conductors.length]!
          teeth.push({ device: it.device!, terminal, conductor, x })
        })
      }
      out.push({ comb, rowIndex, start, end, teeth })
    }
  })
  return out
}

// devices that hand power on to a whole rail; under a comb they are its source at least as often as its load
const LEADING_TYPES: readonly Device['type'][] = ['rcd', 'switch']

// the usual comb covers the breakers and not the RCD or main switch at either end of the rail
export function defaultSpan(devices: readonly Device[]): { first: string; last: string } | undefined {
  const inner = devices.map((d) => !LEADING_TYPES.includes(d.type))
  const a = Math.max(inner.indexOf(true), 0)
  const b = inner.includes(true) ? inner.lastIndexOf(true) : devices.length - 1
  return devices.length ? { first: devices[a]!.id, last: devices[b]!.id } : undefined
}

type Roles = Record<string, { was: Terminal['role']; set: Terminal['role'] }>
// what orienting changed per device, so a device that leaves the comb gets its own roles back
export type OrientMemory = Map<string, Roles>

// a comb is a supply: on the devices under it the terminals on its side become inputs, the others outputs. Only plain
// in/out terminals are touched; bus terminals and devices without entered terminals stay as they are. So does a device
// that is not clearly a load of the comb: one that feeds it, one whose links already say otherwise, and an RCD or
// switch in a row of other devices. Turning those would make them the feeder of their own supply.
export function orientUnderCombs(data: Pick<PanelData, 'rows' | 'devices'>, memory: OrientMemory = new Map()) {
  const byId = new Map(data.devices.map((d) => [d.id, d]))
  const links = buildTerminalIndex(data.devices).links
  const kept = new Set<string>()
  const covered = new Set<string>()
  // decided for all devices before the first role changes: a link is read by the roles on both of its ends
  const plan = new Map<string, { device: Device; side: Comb['side'] }>()
  const wanted = (t: Terminal, side: Comb['side']): Terminal['role'] => (t.role === 'bus' ? 'bus' : t.side === side ? 'in' : 'out')

  // fed from the side away from the comb, or feeding something from the comb's side
  const wiredOtherwise = (d: Device, side: Comb['side']) =>
    d.terminals.some((t) => {
      if (isNeutral({ device: d, terminal: t })) return false
      const others = (links.get(refKey(d.id, t.id)) ?? []).filter((o) => o.device.id !== d.id && !isNeutral(o))
      if (t.side === side) return t.role === 'out' && others.some((o) => o.terminal.role !== 'out')
      return t.role === 'in' && others.some((o) => o.terminal.role !== 'in')
    })

  for (const row of data.rows) {
    const ids = row.items.filter((i): i is string => typeof i === 'string')
    for (const comb of row.combs ?? []) {
      const a = ids.indexOf(comb.first)
      const b = ids.indexOf(comb.last)
      if (a < 0 || b < 0) continue
      const span = ids.slice(Math.min(a, b), Math.max(a, b) + 1).flatMap((id) => byId.get(id) ?? [])
      const feeding = new Set(linksOf({ to: comb.feed }).map((f) => resolveRef(f, data.devices)?.device.id))
      const mixed = span.some((d) => !LEADING_TYPES.includes(d.type))
      for (const d of span) {
        covered.add(d.id)
        if (d.terminals.every((t) => t.role === wanted(t, comb.side))) continue
        if (feeding.has(d.id) || (mixed && LEADING_TYPES.includes(d.type)) || wiredOtherwise(d, comb.side)) kept.add(d.id)
        else plan.set(d.id, { device: d, side: comb.side })
      }
    }
  }

  for (const [id, { device, side }] of plan) {
    const roles = memory.get(id) ?? {}
    for (const t of device.terminals) {
      const set = wanted(t, side)
      if (t.role === set) continue
      roles[t.id] = { was: roles[t.id]?.was ?? t.role, set }
      t.role = set
    }
    memory.set(id, roles)
  }
  for (const [id, roles] of memory) {
    if (covered.has(id)) continue
    // a role changed by hand in the meantime is the owner's
    for (const t of byId.get(id)?.terminals ?? []) if (roles[t.id]?.set === t.role) t.role = roles[t.id]!.was
    memory.delete(id)
  }
  return { turned: [...plan.keys()], kept: [...kept] }
}

// the combs as devices for the graph; a tooth is an output, so it feeds a breaker's input on that side
export function combDevices(data: Pick<PanelData, 'rows' | 'devices'>): Device[] {
  return placeCombs(data).map(({ comb, teeth }) => ({
    id: comb.id,
    type: 'distribution-block',
    label: [comb.brand, comb.model].filter(Boolean).join(' '),
    poles: comb.conductors.length,
    brand: comb.brand,
    model: comb.model,
    terminals: [
      { id: 'feed', side: comb.side, role: 'in', ...(comb.feed ? { to: comb.feed } : {}) },
      ...teeth.map((t, i) => ({ id: String(i + 1), side: comb.side, role: 'out' as const, conductor: t.conductor, to: `${t.device.id}.${t.terminal.id}` })),
    ],
    tags: [],
    notes: [],
    photos: [],
  }))
}

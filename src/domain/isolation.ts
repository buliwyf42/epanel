// What has to be off before a circuit is dead. Unlike the tree (graph.ancestors), which follows one feeder per device,
// this walks every documented phase feeder, both inputs of a transfer switch, and says so when the data leaves a gap:
// a missing breaker in the answer is worse than no answer.
import type { PowerGraph } from './graph'
import { isolates, RCD_TYPES, type Device, type PanelData, type PointKind, type Terminal } from './model'
import { simulate, type Simulation } from './simulation'
import { feedGroups, isNeutral, refKey, type TerminalRef } from './terminals'

export type UnclearCode =
  // nothing feeds this device and it does not isolate
  | 'no-source'
  // the feeder named in the data is not in this panel
  | 'unknown-feeder'
  // the device feeds itself through others
  | 'loop'
  // a transfer switch whose other input has no documented source
  | 'open-input'
  // the hand-set feeder and the terminal links disagree
  | 'conflict'
  // its output is tied to another output, so it can be fed from behind
  | 'tied-output'
  // with everything named switched off, a parallel feeder elsewhere could still reach it from behind
  | 'back-feed'

export interface Unclear {
  code: UnclearCode
  device: string
  other?: string
}

export interface Isolation {
  // all of these have to be off, the nearest isolating device on every feeder
  required: Device[]
  // each of these cuts everything on its own, nearest first
  alternatives: Device[]
  // non-empty: the data does not prove that `required` is enough
  unclear: Unclear[]
}

// what hangs on a bus or data line needs no mains switched off
export const SELV_KINDS: readonly PointKind[] = ['panel', 'sensor', 'data', 'network']

// one way power gets into a device; without a terminal it is a hand-set feeder
export interface Input {
  from: string
  at?: TerminalRef
  source?: TerminalRef
}

export interface Sources {
  ids: string[]
  inputs: Input[]
  // the inputs of a transfer switch, N and PE left out
  groups: string[]
  unclear: Unclear[]
  // hand-set feeders that a link-derived one overrides, to be compared with the whole chain
  overridden: { device: string; upstream: string }[]
}

// what the simulation needs to know about the wiring, so both answers rest on the same feeders
export interface Wiring {
  g: PowerGraph
  sources(id: string): Sources
  conflicts(id: string): Unclear[]
  tiedOutputs(d: Device): Unclear[]
  // the feeders of a device that it feeds itself
  loopFeeders(id: string): string[]
}

export function createIsolation(g: PowerGraph) {
  // everything a phase link joins is one wire, also across a clamp that carries two of them: a feed clamped to any end of
  // it counts for all. N and PE are left out
  const wires = new Map<string, TerminalRef[]>()
  function wireOf(device: Device, terminal: Terminal): TerminalRef[] {
    const start = refKey(device.id, terminal.id)
    if (isNeutral({ device, terminal })) return []
    const hit = wires.get(start)
    if (hit) return hit
    const wire = new Map<string, TerminalRef>([[start, { device, terminal }]])
    for (const k of wire.keys()) for (const o of g.terminals.links.get(k) ?? []) if (!isNeutral(o)) wire.set(refKey(o.device.id, o.terminal.id), o)
    const all = [...wire.values()]
    for (const k of wire.keys()) wires.set(k, all)
    return all
  }

  // blocks bridged bus to bus are one node: the bridge has no direction, so a feed into one of them feeds all
  function bridged(id: string): Device[] {
    const out = new Map<string, Device>()
    const stack = [g.byId.get(id)]
    while (stack.length) {
      const d = stack.pop()
      if (!d || out.has(d.id)) continue
      out.set(d.id, d)
      for (const t of d.terminals) if (t.role === 'bus') for (const o of wireOf(d, t)) if (o.terminal.role === 'bus') stack.push(o.device)
    }
    return [...out.values()]
  }

  // the other outputs and busbars that feed an input or a busbar
  const feedsAt = (d: Device, t: Terminal) => wireOf(d, t).filter((o) => o.device.id !== d.id && (o.terminal.role === 'out' || (o.terminal.role === 'bus' && t.role === 'in')))
  const linkFed = (d: Device) => d.terminals.some((t) => t.role !== 'out' && feedsAt(d, t).length > 0)

  const sourceCache = new Map<string, Sources>()

  function sources(id: string): Sources {
    const hit = sourceCache.get(id)
    if (hit) return hit
    const members = bridged(id)
    const inside = new Set(members.map((m) => m.id))
    const inputs: Input[] = []
    const unclear: Unclear[] = []
    const overridden: Sources['overridden'] = []
    let groups: string[] = []
    for (const d of members) {
      let linked = false
      let openJumper = false
      const fedGroups = new Set<string>()
      for (const terminal of d.terminals) {
        if (terminal.role === 'out') continue
        const at = { device: d, terminal }
        const feeds = feedsAt(d, terminal)
        if (feeds.length) linked = true
        // a jumper from breaker to breaker: the hand-set feeder of the one is the feeder of the other
        const byHand = wireOf(d, terminal).flatMap(({ device: p, terminal: t }) => (p.id !== d.id && t.role === 'in' && terminal.role === 'in' && p.upstream && p.upstream !== d.id && !linkFed(p) ? [p.upstream] : []))
        if (!feeds.length && !byHand.length && terminal.role === 'in' && wireOf(d, terminal).some((o) => o.device.id !== d.id && o.terminal.role === 'in')) openJumper = true
        if (terminal.group && (feeds.length || byHand.length)) fedGroups.add(terminal.group)
        inputs.push(...feeds.map((source) => ({ from: source.device.id, at, source })), ...byHand.map((from) => ({ from, at })))
      }
      if (d.upstream) {
        if (!linked) inputs.push({ from: d.upstream })
        else if (!inside.has(d.upstream)) overridden.push({ device: d.id, upstream: d.upstream })
      }
      // both inputs count whatever the position says: a transfer switch can change over at any time
      // an input entered as N or PE throughout (a bridge in island mode) is documented and no supply
      const own = feedGroups(d).filter((x) => d.terminals.some((t) => t.group === x && t.role !== 'out' && !isNeutral({ device: d, terminal: t })))
      if ((d.type === 'ats' && feedGroups(d).length < 2) || (own.length > 1 && own.some((x) => !fedGroups.has(x))) || (linked && openJumper)) unclear.push({ code: 'open-input', device: d.id })
      if (d.id === id) groups = own
    }
    const outer = inputs.filter((i) => !inside.has(i.from))
    const s = { ids: [...new Set(outer.map((i) => i.from))], inputs: outer, groups, unclear, overridden }
    sourceCache.set(id, s)
    return s
  }

  // the device and everything that can feed it, nearest first
  function closure(id: string): string[] {
    const seen = new Set([id])
    for (const cur of seen) for (const s of sources(cur).ids) seen.add(s)
    return [...seen]
  }

  // devices that feed each other: where the power really comes in is missing from the data, and it may be at any of them.
  // Blocks bridged to the device count as the device
  const loopCache = new Map<string, string[]>()
  function loopFeeders(id: string): string[] {
    const hit = loopCache.get(id)
    if (hit) return hit
    const same = bridged(id).map((m) => m.id)
    const own = sources(id).ids.filter((x) => closure(x).some((y) => same.includes(y)))
    loopCache.set(id, own)
    return own
  }

  function conflicts(id: string): Unclear[] {
    return sources(id).overridden.flatMap(({ device, upstream }) => (closure(id).includes(upstream) ? [] : [{ code: 'conflict' as const, device, other: upstream }]))
  }

  // two outputs on one wire: with this one off, the other still feeds it. A tooth of a comb this device feeds is no such
  // case, but an isolating device with its own feeder, or its own input, on its output is bypassed
  function tiedOutputs(d: Device): Unclear[] {
    const cutsOff = isolates(d) || d.type === 'ats'
    const bypassed = cutsOff && d.terminals.some((t) => t.role === 'in' && wireOf(d, t).some((o) => o.device.id === d.id && o.terminal.role === 'out'))
    const out: Unclear[] = bypassed ? [{ code: 'loop', device: d.id }] : []
    for (const t of d.terminals)
      if (t.role === 'out' && !isNeutral({ device: d, terminal: t }))
        for (const o of g.terminals.links.get(refKey(d.id, t.id)) ?? []) {
          const x = o.device.id
          if (o.terminal.role === 'out' && x !== d.id && !isNeutral(o) && !sources(x).ids.includes(d.id) && (cutsOff || !sources(d.id).ids.includes(x))) out.push({ code: 'tied-output', device: d.id, other: x })
        }
    return out
  }

  const wiring: Wiring = { g, sources, conflicts, tiedOutputs, loopFeeders }

  // the switch-off answer has to hold whatever a transfer switch is set to, unlike the simulation
  const deadWithout = (id: string, off: readonly Device[]) => simulate(wiring, new Set(off.map((d) => d.id)), true).powered(id) === 'dead'

  // the doubts about one device; an isolating device cuts its own feed, so only what sits behind it matters
  const doubts = (d: Device): Unclear[] => (isolates(d) ? tiedOutputs(d) : [...tiedOutputs(d), ...sources(d.id).unclear, ...conflicts(d.id)])

  // whether switching off `cutter` alone leaves `id` dead: every way up has to pass it, with no gap in the data before it
  function cuts(id: string, cutter: string): boolean {
    const state = new Map<string, boolean>()
    const walk = (cur: string): boolean => {
      const known = state.get(cur)
      if (known !== undefined) return known
      // a loop meets its own unfinished entry and counts as not cut
      state.set(cur, false)
      const d = g.byId.get(cur)
      if (!d || tiedOutputs(d).length) return false
      if (cur === cutter) {
        state.set(cur, true)
        return true
      }
      const s = sources(cur)
      const ok = s.ids.length > 0 && !s.unclear.length && !conflicts(cur).length && s.ids.every(walk)
      state.set(cur, ok)
      return ok
    }
    return walk(id)
  }

  function isolate(id: string): Isolation {
    const required = new Map<string, Device>()
    const unclear = new Map<string, Unclear>()
    const note = (u: Unclear) => unclear.set(`${u.code}:${u.device}:${u.other ?? ''}`, u)
    const done = new Set<string>()
    const walk = (cur: string, path: ReadonlySet<string>, from: string) => {
      const d = g.byId.get(cur)
      if (!d) return note({ code: 'unknown-feeder', device: from, other: cur })
      if (path.has(cur)) return note({ code: 'loop', device: cur })
      if (done.has(cur)) return
      doubts(d).forEach(note)
      if (isolates(d)) required.set(cur, d)
      else {
        const s = sources(cur)
        if (!s.ids.length) note({ code: 'no-source', device: cur })
        const next = new Set(path).add(cur)
        // on a contradiction both candidates are named; which one is right only the wiring can tell
        for (const x of [...s.ids, ...conflicts(cur).flatMap((c) => c.other ?? [])]) walk(x, next, cur)
      }
      done.add(cur)
    }
    walk(id, new Set(), id)

    const above = closure(id).flatMap((x) => g.byId.get(x) ?? []).filter(isolates)
    // one of several feeders can sit above all the others; then it is the whole answer
    const sole = unclear.size ? undefined : [...required.values()].find((d) => cuts(id, d.id))
    const must = sole ? [sole] : [...required.values()]
    if (!unclear.size && !deadWithout(id, must)) {
      const looped = [...done].filter((x) => loopFeeders(x).length > 0)
      if (looped.length) for (const device of looped) note({ code: 'loop', device })
      else note({ code: 'back-feed', device: id })
    }
    return {
      required: must,
      alternatives: above.filter((d) => !must.includes(d) && !(sole && required.has(d.id)) && cuts(id, d.id) && deadWithout(id, [d])),
      unclear: [...unclear.values()],
    }
  }

  // what makes the whole panel dead: the main switch of the data, plus the topmost isolating device of every circuit it
  // does not cut. Circuits are devices with points of their own and breakers that feed something
  function isolateAll(data: Pick<PanelData, 'supply'>): Pick<Isolation, 'required' | 'unclear'> {
    const input = data.supply.input ? g.byId.get(data.supply.input) : undefined
    const main = input && isolates(input) ? input : undefined
    const required = new Map<string, Device>(main ? [[main.id, main]] : [])
    const unclear = new Map<string, Unclear>()
    const note = (u: Unclear) => unclear.set(`${u.code}:${u.device}:${u.other ?? ''}`, u)
    const aboveMain = new Set(main ? closure(main.id) : [])

    // true when some way up from here meets no isolating device
    const memo = new Map<string, boolean>()
    const bare = (cur: string, from: string): boolean => {
      const known = memo.get(cur)
      if (known !== undefined) return known
      const d = g.byId.get(cur)
      if (!d) {
        note({ code: 'unknown-feeder', device: from, other: cur })
        return true
      }
      // a loop has no top of its own
      memo.set(cur, false)
      if (cur === main?.id) return false
      const s = sources(cur)
      for (const u of [...s.unclear, ...conflicts(cur), ...tiedOutputs(d)]) note(u)
      let open = s.ids.length === 0
      for (const x of s.ids) open = bare(x, cur) || open
      if (open && isolates(d)) {
        required.set(cur, d)
        open = false
      }
      memo.set(cur, open)
      return open
    }

    const circuits: string[] = []
    for (const d of g.byId.values()) {
      // also above the main switch: one that feeds its own supply does not cut it
      if (loopFeeders(d.id).length) note({ code: 'loop', device: d.id })
      if (aboveMain.has(d.id)) continue
      const hasPoints = g.pointsOf(d.id, false).some((p) => !SELV_KINDS.includes(p.kind))
      if (!hasPoints && !(isolates(d) && g.children.get(d.id)?.length)) continue
      circuits.push(d.id)
      if (main && cuts(d.id, main.id)) continue
      if (bare(d.id, d.id)) note({ code: 'no-source', device: d.id })
    }
    if (!unclear.size) {
      const left = simulate(wiring, new Set(required.keys()), true)
      for (const device of circuits) if (left.powered(device) !== 'dead') note({ code: 'back-feed', device })
    }
    return { required: [...required.values()], unclear: [...unclear.values()] }
  }

  // the nearest device of these types on every way up. Both inputs of a transfer switch count
  function nearest(id: string, types: readonly Device['type'][]): Device[] {
    const out: Device[] = []
    const seen = new Set([id])
    for (const cur of seen) {
      const d = cur === id ? undefined : g.byId.get(cur)
      if (d && types.includes(d.type)) out.push(d)
      else for (const x of sources(cur).ids) seen.add(x)
    }
    return out
  }

  // the RCDs that watch the output of a device: its own, else the nearest on every way up. Not a proof of protection
  function rcdsOf(id: string): Device[] {
    const d = g.byId.get(id)
    return d && RCD_TYPES.includes(d.type) ? [d] : nearest(id, RCD_TYPES)
  }

  // an RCD that feeds itself: its real supply is missing from the data, and switched off it would prove its own loop dead
  const inLoop = (id: string) => sources(id).ids.some((x) => closure(x).includes(id))

  // every phase path passes an RCD exactly when nothing is left alive with all of them off. The simulation says dead only
  // when that is proven, so a gap in the data, a bypass or back-feed is no protection. Against a limit, an RCD whose
  // residual current is not entered does not count either
  const withoutRcds = new Map<number | undefined, Simulation>()
  function rcdProtected(id: string, maxLeakage?: number): boolean {
    let sim = withoutRcds.get(maxLeakage)
    if (!sim) {
      const rcds = [...g.byId.values()].filter((d) => RCD_TYPES.includes(d.type) && !inLoop(d.id) && (maxLeakage === undefined || (d.leakage !== undefined && d.leakage <= maxLeakage)))
      sim = simulate(wiring, new Set(rcds.map((d) => d.id)), true)
      withoutRcds.set(maxLeakage, sim)
    }
    return sim.powered(id) === 'dead'
  }

  return { isolate, isolateAll, conflicts, sources, nearest, rcdsOf, rcdProtected, simulate: (off: ReadonlySet<string>): Simulation => simulate(wiring, off) }
}

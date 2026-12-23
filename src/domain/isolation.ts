// What has to be off before a circuit is dead. Unlike the tree (graph.ancestors), which follows one feeder per device,
// this walks every documented phase feeder, both inputs of a transfer switch, and says so when the data leaves a gap:
// a missing breaker in the answer is worse than no answer.
import type { PowerGraph } from './graph'
import { ISOLATING_TYPES, type Device, type PanelData, type PointKind, type Terminal } from './model'
import { feedGroups, isNeutral, refKey } from './terminals'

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

const isolates = (d: Device) => ISOLATING_TYPES.includes(d.type)

export function createIsolation(g: PowerGraph) {
  // the other ends of a terminal's phase links
  const phaseLinks = (device: Device, terminal: Terminal) =>
    isNeutral({ device, terminal }) ? [] : (g.terminals.links.get(refKey(device.id, terminal.id)) ?? []).filter((o) => o.device.id !== device.id && !isNeutral(o))

  // blocks bridged bus to bus are one node: the bridge has no direction, so a feed into one of them feeds all
  function bridged(id: string): Device[] {
    const out = new Map<string, Device>()
    const stack = [g.byId.get(id)]
    while (stack.length) {
      const d = stack.pop()
      if (!d || out.has(d.id)) continue
      out.set(d.id, d)
      for (const t of d.terminals) if (t.role === 'bus') for (const o of phaseLinks(d, t)) if (o.terminal.role === 'bus') stack.push(o.device)
    }
    return [...out.values()]
  }

  interface Sources {
    ids: string[]
    unclear: Unclear[]
    // hand-set feeders that a link-derived one overrides, to be compared with the whole chain
    overridden: { device: string; upstream: string }[]
  }
  const sourceCache = new Map<string, Sources>()

  function sources(id: string): Sources {
    const hit = sourceCache.get(id)
    if (hit) return hit
    const members = bridged(id)
    const inside = new Set(members.map((m) => m.id))
    const ids = new Set<string>()
    const unclear: Unclear[] = []
    const overridden: Sources['overridden'] = []
    for (const d of members) {
      let linked = false
      const fedGroups = new Set<string>()
      for (const t of d.terminals) {
        if (t.role === 'out') continue
        for (const o of phaseLinks(d, t)) {
          if (!(o.terminal.role === 'out' || (o.terminal.role === 'bus' && t.role === 'in'))) continue
          linked = true
          if (t.group) fedGroups.add(t.group)
          if (!inside.has(o.device.id)) ids.add(o.device.id)
        }
      }
      if (d.upstream && !inside.has(d.upstream)) {
        if (linked) overridden.push({ device: d.id, upstream: d.upstream })
        else ids.add(d.upstream)
      }
      // both inputs count whatever the position says: a transfer switch can change over at any time
      const groups = feedGroups(d).filter((x) => d.terminals.some((t) => t.group === x && t.role !== 'out' && !isNeutral({ device: d, terminal: t })))
      if ((d.type === 'ats' && groups.length < 2) || (groups.length > 1 && groups.some((x) => !fedGroups.has(x)))) unclear.push({ code: 'open-input', device: d.id })
    }
    const s = { ids: [...ids], unclear, overridden }
    sourceCache.set(id, s)
    return s
  }

  // the device and everything that can feed it, nearest first
  function closure(id: string): string[] {
    const seen = new Set([id])
    for (const cur of seen) for (const s of sources(cur).ids) seen.add(s)
    return [...seen]
  }

  function conflicts(id: string): Unclear[] {
    return sources(id).overridden.flatMap(({ device, upstream }) => (closure(id).includes(upstream) ? [] : [{ code: 'conflict' as const, device, other: upstream }]))
  }

  // two outputs on one wire: with this one off, the other still feeds it. A tooth of a comb this device feeds is no such case
  function tiedOutputs(d: Device): Unclear[] {
    const out: Unclear[] = []
    for (const t of d.terminals)
      if (t.role === 'out')
        for (const o of phaseLinks(d, t))
          if (o.terminal.role === 'out' && !sources(o.device.id).ids.includes(d.id) && !sources(d.id).ids.includes(o.device.id)) out.push({ code: 'tied-output', device: d.id, other: o.device.id })
    return out
  }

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
    return {
      required: must,
      alternatives: above.filter((d) => !must.includes(d) && !(sole && required.has(d.id)) && cuts(id, d.id)),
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
      if (g.cycles.includes(cur)) note({ code: 'loop', device: cur })
      let open = s.ids.length === 0
      for (const x of s.ids) open = bare(x, cur) || open
      if (open && isolates(d)) {
        required.set(cur, d)
        open = false
      }
      memo.set(cur, open)
      return open
    }

    for (const d of g.byId.values()) {
      if (aboveMain.has(d.id)) continue
      const hasPoints = g.pointsOf(d.id, false).some((p) => !SELV_KINDS.includes(p.kind))
      if (!hasPoints && !(isolates(d) && g.children.get(d.id)?.length)) continue
      if (main && cuts(d.id, main.id)) continue
      if (bare(d.id, d.id)) note({ code: 'no-source', device: d.id })
    }
    return { required: [...required.values()], unclear: [...unclear.values()] }
  }

  return { isolate, isolateAll, conflicts }
}

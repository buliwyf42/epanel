import type { Device, PanelData, PlanPoint } from './model'
import { RCD_TYPES } from './model'
import { combDevices } from './combs'
import { buildTerminalIndex, effectiveUpstream, liveFeeders, type TerminalIndex } from './terminals'

export interface PowerGraph {
  byId: Map<string, Device>
  children: Map<string, Device[]>
  roots: Device[]
  cycles: string[]
  ancestors(id: string): Device[]
  descendants(id: string): Device[]
  pointsOf(id: string, deep?: boolean): PlanPoint[]
  rcdChain(id: string): Device[]
  depth(id: string): number
  // the feeder the tree uses: from terminal links when they name one, else the hand-set upstream
  upstreamOf(id: string): string | undefined
  // all devices feeding the live group, the tree parent first
  feedersOf(id: string): string[]
  terminals: TerminalIndex
}

// comb busbars on the rails join the graph as devices of their own, so the rows are optional for callers that have none
export function buildGraph(input: Pick<PanelData, 'devices' | 'points'> & Partial<Pick<PanelData, 'rows'>>): PowerGraph {
  const data = { ...input, devices: input.rows ? [...input.devices, ...combDevices({ rows: input.rows, devices: input.devices })] : input.devices }
  const byId = new Map(data.devices.map((d) => [d.id, d]))
  const terminals = buildTerminalIndex(data.devices)
  const upOf = new Map(data.devices.map((d) => [d.id, effectiveUpstream(d, terminals)]))
  const up = (d: Device) => upOf.get(d.id)
  const feederMap = new Map(data.devices.map((d) => [d.id, liveFeeders(d, terminals).filter((f) => f !== d.id)]))
  const feeders = (id: string) => feederMap.get(id) ?? []
  const children = new Map<string, Device[]>()
  const roots: Device[] = []
  for (const d of data.devices) {
    const u = up(d)
    if (u && byId.has(u)) {
      const list = children.get(u) ?? []
      list.push(d)
      children.set(u, list)
    } else {
      roots.push(d)
    }
  }

  const cycles: string[] = []
  for (const d of data.devices) {
    const seen = new Set<string>([d.id])
    let cur = up(d) ? byId.get(up(d)!) : undefined
    while (cur) {
      if (seen.has(cur.id)) {
        cycles.push(d.id)
        break
      }
      seen.add(cur.id)
      cur = up(cur) ? byId.get(up(cur)!) : undefined
    }
  }
  const cyclic = new Set(cycles)

  const pointsByDevice = new Map<string, PlanPoint[]>()
  for (const p of data.points) {
    if (!p.device) continue
    const list = pointsByDevice.get(p.device) ?? []
    list.push(p)
    pointsByDevice.set(p.device, list)
  }

  function ancestors(id: string): Device[] {
    const out: Device[] = []
    if (cyclic.has(id)) return out
    let cur = byId.get(id)
    while (cur && up(cur)) {
      const parent = byId.get(up(cur)!)
      if (!parent) break
      out.push(parent)
      cur = parent
    }
    return out
  }

  function descendants(id: string): Device[] {
    const out: Device[] = []
    const seen = new Set<string>([id])
    const stack = [...(children.get(id) ?? [])]
    while (stack.length) {
      const d = stack.pop()!
      if (seen.has(d.id)) continue
      seen.add(d.id)
      out.push(d)
      stack.push(...(children.get(d.id) ?? []))
    }
    return out
  }

  function pointsOf(id: string, deep = true): PlanPoint[] {
    const own = pointsByDevice.get(id) ?? []
    if (!deep) return own
    return [own, ...descendants(id).map((d) => pointsByDevice.get(d.id) ?? [])].flat()
  }

  function rcdChain(id: string): Device[] {
    const self = byId.get(id)
    return [self, ...ancestors(id)].filter((d): d is Device => !!d && RCD_TYPES.includes(d.type))
  }

  function depth(id: string): number {
    return ancestors(id).length
  }

  return { byId, children, roots, cycles, ancestors, descendants, pointsOf, rcdChain, depth, upstreamOf: (id) => upOf.get(id), feedersOf: feeders, terminals }
}

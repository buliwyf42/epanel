import type Fuse from 'fuse.js'
import type { PowerGraph } from './graph'
import { createIsolation, type Unclear } from './isolation'
import type { PlacedItem, RowLayout } from './layout'
import { locate } from './layout'
import type { Device, PanelData, PlanPoint, Room } from './model'
import { ISOLATING_TYPES, LOCALES, tr } from './model'

export type SearchHit =
  | { kind: 'device'; id: string; device: Device }
  | { kind: 'room'; id: string; room: Room }
  | { kind: 'point'; id: string; point: PlanPoint }

interface Entry {
  hit: SearchHit
  text: string
}

function allTranslations(t: Parameters<typeof tr>[0]): string {
  if (!t) return ''
  if (typeof t === 'string') return t
  return LOCALES.map((l) => t[l] ?? '').join(' ')
}

export function buildSearch(data: PanelData, FuseCtor: typeof Fuse) {
  const roomName = new Map(data.rooms.map((r) => [r.id, allTranslations(r.name)]))
  const entries: Entry[] = [
    ...data.devices.map((d) => ({
      hit: { kind: 'device' as const, id: d.id, device: d },
      text: [d.id, allTranslations(d.label), allTranslations(d.circuit?.purpose), d.brand, d.model, d.tags.join(' '), d.type]
        .filter(Boolean)
        .join(' '),
    })),
    ...data.rooms.map((r) => ({ hit: { kind: 'room' as const, id: r.id, room: r }, text: allTranslations(r.name) })),
    ...data.points.map((p) => ({
      hit: { kind: 'point' as const, id: p.id, point: p },
      text: [allTranslations(p.label), p.kind, p.profile, roomName.get(p.room ?? '')].filter(Boolean).join(' '),
    })),
  ]
  const fuse = new FuseCtor(entries, { keys: ['text'], threshold: 0.38, ignoreLocation: true })
  return (q: string, limit = 20): SearchHit[] => {
    const query = q.trim()
    if (!query) return []
    return fuse.search(query, { limit }).map((r) => r.item.hit)
  }
}

export interface SwitchOffSpot {
  device: Device
  place?: PlacedItem
}

export interface SwitchOffAnswer {
  // every one of these has to be off: the closest isolating device on each feeder
  required: SwitchOffSpot[]
  // isolating devices further up that cut this point on their own, nearest first
  alternatives: Device[]
  // why the data does not prove that `required` is enough; empty when it does
  unclear: Unclear[]
  // a bus actuator or contactor that switches the point but does not isolate it
  controlledBy?: Device
}

export function whatToSwitchOff(g: PowerGraph, layout: RowLayout[], point: PlanPoint): SwitchOffAnswer | undefined {
  const feed = point.device ? g.byId.get(point.device) : undefined
  if (!feed) return undefined
  const { required, alternatives, unclear } = createIsolation(g).isolate(feed.id)
  return {
    required: required.map((device) => ({ device, place: locate(layout, device.id) })),
    alternatives,
    unclear,
    controlledBy: ISOLATING_TYPES.includes(feed.type) ? undefined : feed,
  }
}

// the isolating devices that carry a bus or network interface, so something other than a hand could close them again
export const networked = (devices: readonly Device[]): Device[] => devices.filter((d) => d.smart)

export function devicesForRoom(g: PowerGraph, data: PanelData, roomId: string): Device[] {
  const ids = new Set(data.points.filter((p) => p.room === roomId && p.device).map((p) => p.device!))
  return [...ids].map((id) => g.byId.get(id)).filter((d): d is Device => !!d)
}

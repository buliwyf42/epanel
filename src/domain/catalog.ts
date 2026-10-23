// Device catalog: real products with the maker's data and terminal marks. Picking one copies its values onto the
// device, so a panel file stays complete without the catalog; `device.catalog` only remembers where they came from.
// One file per maker in src/catalog/. Add an entry only with terminals the maker documents, and give the source as `datasheet`.
// The file is checked against the schema in __tests__/catalog.test.ts, not at runtime: zod stays out of the viewer.
import type { Device, DeviceType, Terminal } from './model'

export interface CatalogEntry {
  id: string
  type: DeviceType
  brand: string
  model: string
  orderNo?: string
  poles: number
  width?: number
  rating?: number
  curve?: Device['curve']
  leakage?: number
  rcdClass?: Device['rcdClass']
  datasheet?: string
  note?: string
  terminals?: Terminal[]
}

const files = import.meta.glob<CatalogEntry[]>('../catalog/*.json', { eager: true, import: 'default' })
export const CATALOG: CatalogEntry[] = Object.values(files).flat()

export const catalogFor = (type: DeviceType) => CATALOG.filter((e) => e.type === type)

// the entries of one type grouped by maker, makers and models sorted, for the model picker
export function catalogGroups(type: DeviceType): { brand: string; entries: CatalogEntry[] }[] {
  const byBrand = new Map<string, CatalogEntry[]>()
  for (const e of catalogFor(type)) byBrand.set(e.brand, [...(byBrand.get(e.brand) ?? []), e])
  const cmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })
  return [...byBrand].sort(([a], [b]) => cmp(a, b)).map(([brand, entries]) => ({ brand, entries: entries.sort((a, b) => cmp(a.model, b.model)) }))
}
export const catalogEntry = (id?: string) => (id ? CATALOG.find((e) => e.id === id) : undefined)

// copies the entry onto the device in place; fields the entry leaves out keep their value. Terminals with the same id
// keep their links, colour and cross-section, so picking a model after wiring does not cut anything.
export function applyCatalog(d: Device, e: CatalogEntry) {
  d.catalog = e.id
  d.type = e.type
  d.brand = e.brand
  d.model = e.model
  d.poles = e.poles
  if (e.width !== undefined) d.width = e.width
  if (e.rating !== undefined) d.rating = e.rating
  if (e.curve !== undefined) d.curve = e.curve
  if (e.leakage !== undefined) d.leakage = e.leakage
  if (e.rcdClass !== undefined) d.rcdClass = e.rcdClass
  if (e.terminals) {
    const old = new Map(d.terminals.map((t) => [t.id, t]))
    d.terminals = e.terminals.map((t) => {
      const o = old.get(t.id)
      return { ...t, ...(o?.to ? { to: o.to } : {}), ...(o?.color ? { color: o.color } : {}), ...(o?.crossSection ? { crossSection: o.crossSection } : {}) }
    })
  }
}

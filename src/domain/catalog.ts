// Device catalog: real products with the maker's data and terminal marks. Picking one copies its values onto the
// device, so a panel file stays complete without the catalog; `device.catalog` only remembers where they came from.
// One file per maker in src/catalog/. Add an entry only with terminals the maker documents, and give the source as `datasheet`;
// discontinued devices without any maker document may stay, but then without terminals.
// The file is checked against the schema in __tests__/catalog.test.ts, not at runtime: zod stays out of the viewer.
import type { BUS_SYSTEMS, Device, DeviceType, Terminal } from './model'

// a product range whose variants differ only in values the device form already has: poles, curve, rating, leakage,
// class. The form offers just these values; model name, width, terminals and order number follow from the choice
export interface CatalogSeries {
  poles?: number[]
  curves?: NonNullable<Device['curve']>[]
  ratings?: number[]
  leakages?: number[]
  rcdClasses?: NonNullable<Device['rcdClass']>[]
  widthPerPole?: number
  widthByPoles?: Record<string, number>
  terminalsByPoles?: Record<string, Terminal[]>
  // placeholders {poles} {curve} {rating} {leakage} {class}, e.g. "S20{poles}-{curve}{rating}"
  modelPattern?: string
  // keyed by the series' dimensions joined with "-", in the order poles, curve, rating, leakage, class: "1-B-16"
  orderNos?: Record<string, string>
  // the maker's type name per variant, same keys; wins over `modelPattern` where makers pad or abbreviate unevenly
  models?: Record<string, string>
}

export interface CatalogEntry {
  id: string
  type: DeviceType
  brand: string
  // a series' entry names the range ("S200"); the device gets the model from `series.modelPattern`
  model: string
  orderNo?: string
  poles?: number
  width?: number
  rating?: number
  curve?: Device['curve']
  leakage?: number
  rcdClass?: Device['rcdClass']
  breaking?: number
  datasheet?: string
  note?: string
  terminals?: Terminal[]
  series?: CatalogSeries
  // the bus a smart device speaks; without it the app assumes KNX and asks for a bus power supply
  bus?: (typeof BUS_SYSTEMS)[number]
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

// keeps links, colour and cross-section of terminals with the same id, so picking a model after wiring cuts nothing
// and keeps whether a terminal is input or output: on devices fed from either side the installation decides, e.g. a
// comb busbar below makes the bottom terminals the inputs
function mergeTerminals(old: Terminal[], next: Terminal[]): Terminal[] {
  const byId = new Map(old.map((t) => [t.id, t]))
  return next.map((t) => {
    const o = byId.get(t.id)
    const flipped = o && o.role !== t.role && o.role !== 'bus' && t.role !== 'bus'
    return {
      ...t,
      ...(flipped ? { role: o.role } : {}),
      ...(o?.to ? { to: o.to } : {}),
      ...(o?.color ? { color: o.color } : {}),
      ...(o?.crossSection ? { crossSection: o.crossSection } : {}),
    }
  })
}

// the series' variant key of a device: its values along the dimensions the series varies in
export function variantKey(d: Pick<Device, 'poles' | 'curve' | 'rating' | 'leakage' | 'rcdClass'>, s: CatalogSeries): string {
  const parts: unknown[] = []
  if (s.poles) parts.push(d.poles)
  if (s.curves) parts.push(d.curve)
  if (s.ratings) parts.push(d.rating)
  if (s.leakages) parts.push(d.leakage)
  if (s.rcdClasses) parts.push(d.rcdClass)
  return parts.join('-')
}

export function orderNoFor(d: Device, e: CatalogEntry): string | undefined {
  return e.series ? e.series.orderNos?.[variantKey(d, e.series)] : e.orderNo
}

// fits the device into the series: values the series lacks fall back to its first option, then model, width and
// terminals follow from them. Runs again whenever one of those values changes in the form
export function applySeries(d: Device, s: CatalogSeries) {
  const pick = <T>(v: T | undefined, opts?: T[]): T | undefined => (opts?.length ? (v !== undefined && opts.includes(v) ? v : opts[0]) : v)
  d.poles = pick(d.poles, s.poles) ?? d.poles
  if (s.curves) d.curve = pick(d.curve, s.curves)
  if (s.ratings) d.rating = pick(d.rating, s.ratings)
  if (s.leakages) d.leakage = pick(d.leakage, s.leakages)
  if (s.rcdClasses) d.rcdClass = pick(d.rcdClass, s.rcdClasses)
  const w = s.widthByPoles?.[d.poles] ?? (s.widthPerPole ? s.widthPerPole * d.poles : undefined)
  if (w) d.width = w
  const ts = s.terminalsByPoles?.[d.poles]
  if (ts) d.terminals = mergeTerminals(d.terminals, ts)
  const named = s.models?.[variantKey(d, s)]
  if (named) d.model = named
  else if (s.modelPattern) {
    const v: Record<string, unknown> = { poles: d.poles, curve: d.curve, rating: d.rating, leakage: d.leakage, class: d.rcdClass }
    d.model = s.modelPattern.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''))
  }
}

// copies the entry onto the device in place; fields the entry leaves out keep their value
export function applyCatalog(d: Device, e: CatalogEntry) {
  d.catalog = e.id
  d.type = e.type
  d.brand = e.brand
  d.model = e.model
  if (e.poles !== undefined) d.poles = e.poles
  if (e.width !== undefined) d.width = e.width
  if (e.rating !== undefined) d.rating = e.rating
  if (e.curve !== undefined) d.curve = e.curve
  if (e.leakage !== undefined) d.leakage = e.leakage
  if (e.rcdClass !== undefined) d.rcdClass = e.rcdClass
  if (e.breaking !== undefined) d.breaking = e.breaking
  if (e.bus) d.smart = { channels: [], ...d.smart, system: e.bus }
  if (e.terminals) d.terminals = mergeTerminals(d.terminals, e.terminals)
  if (e.series) applySeries(d, e.series)
}

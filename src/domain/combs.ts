// Comb busbars. The graph sees each comb as a distribution block of its own: one terminal takes the comb's feed, one
// tooth per covered terminal links to it. Feeding, "what goes dark" and the clamp count then work without a special case.
import { layoutPanel } from './layout'
import type { Comb, Device, PanelData, Terminal } from './model'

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

// a comb is a supply: on the devices under it the terminals on its side become inputs, the others outputs. Only plain
// in/out terminals are touched; bus terminals and devices without entered terminals stay as they are
export function orientUnderCombs(data: Pick<PanelData, 'rows' | 'devices'>) {
  const byId = new Map(data.devices.map((d) => [d.id, d]))
  for (const row of data.rows) {
    const ids = row.items.filter((i): i is string => typeof i === 'string')
    for (const comb of row.combs ?? []) {
      const a = ids.indexOf(comb.first)
      const b = ids.indexOf(comb.last)
      if (a < 0 || b < 0) continue
      for (const id of ids.slice(Math.min(a, b), Math.max(a, b) + 1))
        for (const t of byId.get(id)?.terminals ?? []) if (t.role !== 'bus') t.role = t.side === comb.side ? 'in' : 'out'
    }
  }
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

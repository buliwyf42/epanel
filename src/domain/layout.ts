import type { Device, PanelData } from './model'
import { defaultWidth } from './model'

export interface PlacedItem {
  kind: 'device' | 'blank'
  device?: Device
  rowIndex: number
  // 1-based number among the DIN rails, null on a terminal strip without a rail
  rowNo: number | null
  // 1-based position among devices in the row, the way an electrician counts "row 2, fifth from the left"
  position: number
  // 0-based offset in DIN modules from the left end of the rail
  start: number
  // index in row.items, which differs from the visual order when a row lists an unknown device id
  index: number
  width: number
  overflow: boolean
}

export interface RowLayout {
  id: string
  modules: number
  rail: boolean
  rowNo: number | null
  used: number
  items: PlacedItem[]
}

export function layoutPanel(data: Pick<PanelData, 'rows' | 'devices'>): RowLayout[] {
  const byId = new Map(data.devices.map((d) => [d.id, d]))
  let rails = 0
  return data.rows.map((row, rowIndex) => {
    const rail = row.rail !== false
    const rowNo = rail ? ++rails : null
    let start = 0
    let position = 0
    const items: PlacedItem[] = []
    row.items.forEach((it, index) => {
      if (typeof it === 'string') {
        const device = byId.get(it)
        if (!device) return
        const width = defaultWidth(device)
        position += 1
        items.push({ kind: 'device', device, rowIndex, rowNo, position, start, index, width, overflow: start + width > row.modules })
        start += width
      } else {
        items.push({ kind: 'blank', rowIndex, rowNo, position: 0, start, index, width: it.blank, overflow: start + it.blank > row.modules })
        start += it.blank
      }
    })
    return { id: row.id, modules: row.modules, rail, rowNo, used: start, items }
  })
}

// i18n key and values for "row 2, #5 from the left" — on a terminal strip there is no rail number
export function placeText(it: PlacedItem): [string, Record<string, number>] {
  return it.rowNo === null ? ['device.placeStrip', { pos: it.position }] : ['device.place', { row: it.rowNo, pos: it.position }]
}

export function locate(layout: RowLayout[], deviceId: string): PlacedItem | undefined {
  for (const row of layout) for (const it of row.items) if (it.device?.id === deviceId) return it
  return undefined
}

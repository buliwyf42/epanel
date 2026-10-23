// A house with several panels, one file each. The site index (unencrypted, names only) lists every panel with the
// device that feeds it, so a panel can say which other panels go dark with one of its devices without decrypting them.
export interface SiteBoard {
  id: string
  title: string
  location?: string
  // the panel's web app, e.g. https://power.home.lan/vs30/app/
  app: string
  // "<panel id>.<device id>" of its feeder, as in that panel's supply.from
  from?: string
}

export function parseFrom(from?: string): { board: string; device: string } | undefined {
  const m = from?.match(/^([^.]+)\.(.+)$/)
  return m ? { board: m[1]!, device: m[2]! } : undefined
}

export function isSiteIndex(x: unknown): x is SiteBoard[] {
  return Array.isArray(x) && x.every((b) => b && typeof b.id === 'string' && typeof b.title === 'string' && typeof b.app === 'string')
}

// panels that go dark with a device, feed order: a panel hanging off a dark panel is dark as a whole, so its own
// children follow. `seen` keeps a looped index (a mistake, but possible) from running forever.
export function boardsFedBy(boards: SiteBoard[], board: string, device: string): SiteBoard[] {
  const out: SiteBoard[] = []
  const seen = new Set<string>([board])
  const visit = (b: SiteBoard) => {
    if (seen.has(b.id)) return
    seen.add(b.id)
    out.push(b)
    for (const c of boards) if (parseFrom(c.from)?.board === b.id) visit(c)
  }
  for (const b of boards) {
    const f = parseFrom(b.from)
    if (f?.board === board && f.device === device) visit(b)
  }
  return out
}

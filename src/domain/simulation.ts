// What still has voltage once some devices are off. A device is dead only when that is proven for every way in; where the
// data leaves a gap, a loop or a contradiction it is 'unclear', never dead. The feeders come from isolation.ts, so the
// simulation and "what to switch off" read the same wiring.
import type { Input, Wiring } from './isolation'
import { isolates, type Device } from './model'
import { isOpen } from './terminals'

export type Voltage = 'live' | 'dead' | 'unclear'

export interface Simulation {
  // the device itself: a switched-off breaker still has voltage on its supply side
  fed(id: string): Voltage
  // what hangs on its output
  powered(id: string): Voltage
  // transfer switches whose load is dead only because of the position entered: another input is not dead
  byPosition: Device[]
}

// 'unclear' is whatever ends up neither proven live nor proven dead
type Proven = 'live' | 'dead' | undefined

const BLOCKS: readonly Device['type'][] = ['terminal', 'distribution-block', 'bus']

const conductorOf = (i: Input) => i.at?.terminal.conductor ?? i.source?.terminal.conductor ?? (i.source?.device.phase === 'L1L2L3' ? undefined : i.source?.device.phase)

// whether two inputs meet inside the device or on one screw, so that one feeder can push back into the other. Separate
// poles never do, and neither do two known, different phases
function joined(a: Input, b: Input): boolean {
  const ca = conductorOf(a)
  const cb = conductorOf(b)
  if (ca && cb && ca !== cb) return false
  if (!a.at || !b.at) return true
  if (a.at.device === b.at.device && a.at.terminal === b.at.terminal) return true
  return [a, b].every((i) => BLOCKS.includes(i.at!.device.type) || i.at!.terminal.role === 'bus')
}

// `anyPosition`: a transfer switch may be on any of its inputs, whatever the data says
export function simulate({ g, sources, conflicts, tiedOutputs, loopFeeders }: Wiring, off: ReadonlySet<string>, anyPosition = false): Simulation {
  const devices = [...g.byId.values()]
  const input = new Map<string, Proven>()
  const output = new Map<string, Proven>()
  const gaps = new Map(devices.map((d) => [d.id, sources(d.id).unclear.length > 0 || conflicts(d.id).length > 0 || loopFeeders(d.id).length > 0]))

  const transfers = (d: Device) => d.type === 'ats' || sources(d.id).groups.length > 1
  // a contactor or terminal block "switched off" is no isolation, so it proves nothing about its load
  const opened = (d: Device) => (off.has(d.id) || (!anyPosition && isOpen(d))) && (isolates(d) || transfers(d))
  const position = (d: Device) => (!anyPosition && d.position && sources(d.id).groups.includes(d.position) ? d.position : undefined)
  const inGroup = (d: Device, group: string) => sources(d.id).inputs.filter((i) => !i.at?.terminal.group || i.at.terminal.group === group)

  // no documented feeder is a supply from outside the panel, taken as live
  const fromAny = (ids: string[]): Proven => (!ids.length || ids.some((x) => output.get(x) === 'live') ? 'live' : ids.every((x) => output.get(x) === 'dead') ? 'dead' : undefined)
  const unlessGap = (d: Device, v: Proven): Proven => (v === 'dead' && gaps.get(d.id) ? undefined : v)

  function through(d: Device): Proven {
    const { groups, inputs } = sources(d.id)
    if (groups.length < 2) return input.get(d.id)
    const state = (x: string) => (inputs.some((i) => i.at?.terminal.group === x) ? fromAny(inGroup(d, x).map((i) => i.from)) : undefined)
    const p = position(d)
    const states = (p ? [p] : groups).map(state)
    // without a position any input may be the one in use
    return unlessGap(d, states.every((x) => x === states[0]) ? states[0] : undefined)
  }

  function outputOf(d: Device): Proven {
    if (opened(d)) return isolates(d) ? 'dead' : unlessGap(d, 'dead')
    const v = through(d)
    return v === 'live' && (off.has(d.id) || (!anyPosition && isOpen(d))) ? undefined : v
  }

  // each pass proves more and takes nothing back, so it settles
  for (let changed = true; changed; ) {
    changed = false
    for (const d of devices) {
      const i = unlessGap(d, fromAny(sources(d.id).ids))
      if (i !== input.get(d.id)) changed = !!input.set(d.id, i)
      const o = outputOf(d)
      if (o !== output.get(d.id)) changed = !!output.set(d.id, o)
    }
  }

  // Power also runs backwards: where two feeders meet, the one still on reaches the output of the one that is off, and
  // from there through everything closed
  const front = new Set<string>()
  const behind = new Set<string>()
  const consumers = new Map<string, { device: Device; via: Input }[]>()
  for (const device of devices) for (const via of sources(device.id).inputs) consumers.set(via.from, [...(consumers.get(via.from) ?? []), { device, via }])

  function backInto(start: string) {
    const stack = [start]
    while (stack.length) {
      const id = stack.pop()!
      const d = g.byId.get(id)
      if (!d || behind.has(id)) continue
      behind.add(id)
      const p = position(d)
      if (!opened(d)) {
        front.add(id)
        stack.push(...(p ? inGroup(d, p) : sources(id).inputs).map((i) => i.from))
      }
      stack.push(...tiedOutputs(d).flatMap((t) => t.other ?? []))
      for (const { device, via } of consumers.get(id) ?? []) {
        front.add(device.id)
        stack.push(...sources(device.id).inputs.filter((i) => i !== via && joined(i, via)).map((i) => i.from))
        const q = position(device)
        if (!opened(device) && (!q || inGroup(device, q).includes(via))) stack.push(device.id)
      }
    }
  }
  const dead = (id: string) => output.get(id) === 'dead'
  for (const d of devices) {
    const { inputs } = sources(d.id)
    // a live one matters only where it leads back to its own supply: its other poles may be dead otherwise
    const open = (x: string) => output.get(x) !== 'live' || (g.byId.has(x) && sources(x).ids.includes(d.id))
    for (const a of inputs) if (open(a.from) && inputs.some((b) => b.from !== a.from && !dead(b.from) && joined(a, b))) backInto(a.from)
    // the supply missing from a loop may sit on the wire between two of its devices
    for (const x of loopFeeders(d.id)) if (output.get(x) !== 'live') backInto(x)
    if (output.get(d.id) !== 'live' && tiedOutputs(d).some((t) => (t.other ? !dead(t.other) : input.get(d.id) !== 'dead'))) backInto(d.id)
  }

  const fed = (id: string): Voltage => (input.get(id) === 'dead' && (front.has(id) || behind.has(id)) ? 'unclear' : (input.get(id) ?? 'unclear'))
  const powered = (id: string): Voltage => (dead(id) && behind.has(id) ? 'unclear' : (output.get(id) ?? 'unclear'))
  return { fed, powered, byPosition: devices.filter((d) => transfers(d) && powered(d.id) === 'dead' && fed(d.id) !== 'dead') }
}

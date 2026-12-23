import { computed } from 'vue'
import { createIsolation } from '@/domain/isolation'
import type { Voltage } from '@/domain/simulation'
import { useData } from '@/stores/data'
import { useUi } from '@/stores/ui'

// the voltage state behind every view that shows the simulation, computed once per change
export function useSimulation() {
  const data = useData()
  const ui = useUi()
  const isolation = computed(() => (data.graph ? createIsolation(data.graph) : undefined))
  const result = computed(() => isolation.value?.simulate(ui.off))

  // with nothing switched off the drawing is no statement about voltage, so gaps in the data stay out of it
  const shown = (v: Voltage | undefined): Voltage => (!v || (v === 'unclear' && !ui.off.size) ? 'live' : v)
  // what arrives over a device's output
  const powered = (id: string): Voltage => shown(result.value?.powered(id))
  // the device as a whole: dead only when nothing reaches it, so a switched-off breaker with a live input is not
  const deviceVoltage = (id: string): Voltage => {
    const fed = ui.off.size ? shown(result.value?.fed(id)) : 'live'
    return fed === 'live' && powered(id) === 'unclear' ? 'unclear' : fed
  }

  const pointsThat = (v: Voltage) => new Set((data.data?.points ?? []).filter((p) => p.device && powered(p.device) === v).map((p) => p.id))
  const deadPoints = computed(() => pointsThat('dead'))
  const unclearPoints = computed(() => pointsThat('unclear'))
  const unclearDevices = computed(() => (data.data?.devices ?? []).filter((d) => deviceVoltage(d.id) === 'unclear'))
  const byPosition = computed(() => (ui.off.size ? (result.value?.byPosition ?? []) : []))

  return { deviceVoltage, powered, deadPoints, unclearPoints, unclearDevices, byPosition }
}

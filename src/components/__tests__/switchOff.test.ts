import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import { createSSRApp, h, type Component } from 'vue'
import { createI18n } from 'vue-i18n'
import { renderToString } from 'vue/server-renderer'
import type { PanelInput } from '@/domain/schema'
import { tiny } from '@/domain/__tests__/fixture'
import de from '@/i18n/de.json'
import { useData } from '@/stores/data'
import SwitchOffCard from '../common/SwitchOffCard.vue'

// the drawing of the rail is not under test; it needs a browser
vi.mock('@/components/panel/PanelEnclosure.vue', () => ({ default: { render: () => null } }))

// what a reader sees, tags stripped
async function text(component: Component, data: Partial<PanelInput>, props: Record<string, unknown> = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useData().showPreview({ format: 'panel-bundle', version: 1, data: tiny(data), assets: {} })
  const app = createSSRApp({ render: () => h(component, props) })
  app.use(pinia).use(createI18n({ legacy: false, locale: 'de', messages: { de } }))
  app.component('RouterLink', { props: { to: String }, render(this: { $slots: { default?: () => unknown } }) { return h('a', this.$slots.default?.() as never) } })
  const html = await renderToString(app)
  return html.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

const pole = (id: string, to?: string) => ({ id, type: 'mcb' as const, upstream: 'Q0', terminals: [{ id: '1', role: 'in' as const }, { id: '2', side: 'bottom' as const, role: 'out' as const, ...(to ? { to } : {}) }] })
const point = { id: 'p', kind: 'appliance' as const, device: 'XB', x: 0, y: 0 }
const card = (data: Partial<PanelInput>) => text(SwitchOffCard, { points: [point], ...data }, { point: tiny({ points: [point] }).points[0] })

const twoFeeders: Partial<PanelInput> = {
  rows: [{ id: 'r1', modules: 12, items: ['Q0', 'F1', 'F2', 'XB'] }],
  devices: [
    { id: 'Q0', type: 'switch' },
    pole('F1', 'XB.1'),
    pole('F2', 'XB.2'),
    { id: 'XB', type: 'terminal', terminals: [{ id: '1', role: 'in', conductor: 'L1' }, { id: '2', role: 'in', conductor: 'L2' }] },
  ],
}

describe('switch-off card', () => {
  it('names every feeder and says that all of them must be off, apart from the alternatives', async () => {
    const s = await card(twoFeeders)
    const [must, also] = s.split(de.find.alsoCuts)
    expect(must).toContain('F1')
    expect(must).toContain('F2')
    expect(must).toContain('Alle ausschalten')
    expect(must).not.toContain('Q0')
    expect(also).toContain('Q0')
  })

  it('keeps the plain wording when one device is enough', async () => {
    const s = await card({ ...twoFeeders, devices: twoFeeders.devices!.filter((d) => d.id !== 'F2'), rows: [{ id: 'r1', modules: 12, items: ['Q0', 'F1', 'XB'] }] })
    expect(s).toContain('F1')
    expect(s).not.toContain('Alle ausschalten')
    expect(s).not.toContain('nicht eindeutig')
  })

  it('warns that a networked breaker could be switched on again remotely', async () => {
    const devices = (smart: boolean): PanelInput['devices'] => [
      { ...pole('F1'), upstream: undefined, ...(smart ? { smart: { system: 'wifi' as const } } : {}) },
      { id: 'XB', type: 'terminal', upstream: 'F1' },
    ]
    const rows = [{ id: 'r1', modules: 12, items: ['F1', 'XB'] }]
    expect(await card({ rows, devices: devices(true) })).toContain('aus der Ferne wieder eingeschaltet')
    expect(await card({ rows, devices: devices(false) })).not.toContain('aus der Ferne')
  })

  it('says that the answer is unclear when a feeder has no documented source', async () => {
    const s = await card({
      ...twoFeeders,
      rows: [{ id: 'r1', modules: 12, items: ['F1', 'XG', 'XB'] }],
      devices: [
        { ...pole('F1', 'XB.1'), upstream: undefined },
        { id: 'XG', type: 'terminal', terminals: [{ id: '1', role: 'out', to: 'XB.2' }] },
        twoFeeders.devices!.at(-1)!,
      ],
    })
    expect(s).toContain('nicht eindeutig')
    expect(s).toContain('XG')
  })
})

describe('emergency view and main switch', () => {
  // two supplies: the grid behind Q0 and a second one behind Q9
  const twoSupplies: Partial<PanelInput> = {
    supply: { phases: 1, voltage: 230, maxPowerKw: 5, input: 'Q0' },
    rows: [{ id: 'r1', modules: 12, items: ['Q0', 'F1', 'Q9', 'F9'] }],
    devices: [{ id: 'Q0', type: 'switch' }, { id: 'F1', type: 'mcb', upstream: 'Q0' }, { id: 'Q9', type: 'switch' }, { id: 'F9', type: 'mcb', upstream: 'Q9' }],
    points: [{ id: 'a', kind: 'socket', device: 'F1', x: 0, y: 0 }, { id: 'b', kind: 'socket', device: 'F9', x: 0, y: 0 }],
  }

  it('lists every main device with "all of them"', async () => {
    const { default: MainSwitchOff } = await import('../common/MainSwitchOff.vue')
    const s = await text(MainSwitchOff, twoSupplies)
    expect(s).toContain('Q0')
    expect(s).toContain('Q9')
    expect(s).toContain('Alle ausschalten')
  })
})

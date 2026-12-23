<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSimulation } from '@/composables/useSimulation'
import { placeCombs } from '@/domain/combs'
import { tr } from '@/domain/model'
import { useData } from '@/stores/data'
import { useUi } from '@/stores/ui'
import DeviceModule from './DeviceModule.vue'
import PanelDefs from './PanelDefs.vue'
import { HEIGHT, MODULE, RAIL_PAD, ROW_GAP } from './geometry'
import { drawLeads } from './leadPaths'
import type { Lead } from '@/domain/leads'
import { leadColor } from './leadColors'

const props = withDefaults(
  defineProps<{
    interactive?: boolean
    focus?: string | null
    onlyRow?: number
    // editor mode: free rail space and blanks become "+" targets
    addable?: boolean
    activeSlot?: { row: number; index: number } | null
    // the wiring of one device, drawn over the enclosure
    leads?: readonly Lead[]
  }>(),
  { interactive: true, focus: null, onlyRow: undefined, addable: false, activeSlot: null, leads: () => [] },
)
const emit = defineEmits<{ select: [id: string]; add: [row: number, index: number] }>()

const data = useData()
const ui = useUi()
const { locale, t } = useI18n()

const rows = computed(() => (props.onlyRow === undefined ? data.layout : data.layout.filter((_, i) => i === props.onlyRow)))
// an overfull row widens the box so the extra modules show up flagged instead of spilling past the frame
const maxModules = computed(() => Math.max(12, ...rows.value.map((r) => Math.max(r.modules, Math.ceil(r.used)))))
const LABEL_H = 22
const rowPitch = HEIGHT + ROW_GAP
const frame = 26
const innerW = computed(() => maxModules.value * MODULE + RAIL_PAD * 2)
const width = computed(() => innerW.value + frame * 2)
const height = computed(() => rows.value.length * rowPitch + frame * 2 + 30)

// in the editor a click on a comb opens its settings in the side panel, a second click closes them
function editComb(id: string) {
  ui.selectComb(ui.selectedComb === id ? null : id)
}

// comb busbars per rail index: a copper bar over the covered screws with one tooth per linked terminal
const combsByRow = computed(() => {
  const m = new Map<number, ReturnType<typeof placeCombs>>()
  if (!data.data) return m
  for (const pc of placeCombs(data.data)) m.set(pc.rowIndex, [...(m.get(pc.rowIndex) ?? []), pc])
  return m
})

const issueByDevice = computed(() => {
  const m = new Map<string, 'error' | 'warn'>()
  for (const c of data.checks) {
    if (!c.device || c.level === 'info') continue
    if (c.level === 'error' || !m.has(c.device)) m.set(c.device, c.level)
  }
  return m
})

const drawing = computed(() => {
  if (!props.leads.length || props.onlyRow !== undefined) return undefined
  const x0 = frame + RAIL_PAD
  return drawLeads(props.leads, data.layout, [...combsByRow.value.values()].flat(), { x0, x1: x0 + maxModules.value * MODULE, rowY })
})
const wired = computed(() => new Set(props.leads.flatMap((l) => [l.from.device.id, ...(l.to ? [l.to.device.id] : [])])))

const focusSet = computed(() => {
  if (props.focus) return new Set([props.focus])
  // both ends of a drawn wire stay readable, unless another device is being pointed at
  if (wired.value.size && (!ui.hoverDevice || wired.value.has(ui.hoverDevice))) return new Set([...ui.highlighted, ...wired.value])
  return ui.highlighted
})
const anyFocus = computed(() => focusSet.value.size > 0)

function rowY(i: number) {
  return frame + 30 + i * rowPitch + 8
}

function isOn(id: string) {
  return !ui.off.has(id)
}

const { deviceVoltage } = useSimulation()

function isDimmed(id: string) {
  if (props.focus) return id !== props.focus
  if (!ui.matchesFilter(id)) return true
  return anyFocus.value && !focusSet.value.has(id)
}

function isSelected(id: string) {
  return props.focus ? props.focus === id : ui.selectedDevice === id
}

function activate(id: string) {
  if (!props.interactive) return
  if (ui.simulate) ui.toggleOff(id)
  else emit('select', id)
}

const rowIndexOf = (ri: number) => props.onlyRow ?? ri
const tailIndex = (ri: number) => data.data?.rows[rowIndexOf(ri)]?.items.length ?? 0
const isSlot = (ri: number, index: number) => props.activeSlot?.row === rowIndexOf(ri) && props.activeSlot.index === index

function label(id: string) {
  const d = data.graph?.byId.get(id)
  // starts with what is printed on the module (id, rating) so voice control can target it by that
  return d ? [d.id, d.rating ? `${d.curve ?? ''}${d.rating}` : '', tr(d.label, locale.value), deviceVoltage(id) === 'unclear' ? t('panel.legend.unclear') : ''].filter(Boolean).join(' ') : id
}
</script>

<template>
  <svg
    :viewBox="`0 0 ${width} ${height}`"
    class="panel-svg block h-auto w-full select-none"
    role="group"
    :aria-label="$t('panel.title')"
  >
    <PanelDefs />
    <rect x="0" y="0" :width="width" :height="height" rx="18" fill="url(#enclosure)" />
    <rect x="6" y="6" :width="width - 12" :height="height - 12" rx="14" fill="none" stroke="#ffffff" stroke-opacity="0.35" />
    <rect :x="frame" :y="frame" :width="innerW" :height="height - frame * 2" rx="8" fill="url(#backplate)" />
    <g :transform="`translate(${frame + 12}, ${frame + 6})`">
      <rect width="168" height="20" rx="3" fill="#f7f5ee" stroke="#b4b0a2" />
      <text x="8" y="14" class="nameplate">{{ tr(data.data?.meta.title, locale) }}</text>
    </g>

    <g v-for="(row, ri) in rows" :key="row.id" :transform="`translate(${frame + RAIL_PAD}, ${rowY(ri)})`">
      <!-- a terminal strip without a DIN rail (rail: false) sits on the backplate -->
      <template v-if="row.rail">
        <rect :x="-RAIL_PAD + 6" :y="HEIGHT / 2 - 17" :width="row.modules * MODULE + RAIL_PAD * 2 - 12" height="34" rx="2" fill="url(#rail)" />
        <g v-for="s in Math.floor((row.modules * MODULE + RAIL_PAD * 2) / 40)" :key="'slot' + s">
          <rect :x="-RAIL_PAD + (s - 1) * 40 + 14" :y="HEIGHT / 2 - 4" width="22" height="8" rx="4" fill="#6f747c" />
        </g>
      </template>
      <rect x="0" y="0" :width="row.modules * MODULE" :height="HEIGHT" fill="none" stroke="#000" stroke-opacity="0.08" stroke-dasharray="3 5" rx="4" />
      <text v-if="row.rowNo !== null" :x="-RAIL_PAD + 4" :y="-10" class="rowno">{{ row.rowNo }}</text>

      <template v-for="item in row.items" :key="item.device?.id ?? `blank-${item.start}`">
        <g
          v-if="item.kind === 'blank'"
          :transform="`translate(${item.start * MODULE}, 0)`"
          :class="{ 'add-slot': addable, 'is-active': isSlot(ri, item.index) }"
          :role="addable ? 'button' : undefined"
          :tabindex="addable ? 0 : undefined"
          :aria-label="addable ? $t('editor.panel.addHere') : undefined"
          @click="addable && emit('add', rowIndexOf(ri), item.index)"
          @keydown.enter.prevent="addable && emit('add', rowIndexOf(ri), item.index)"
        >
          <rect x="1" y="38" :width="item.width * MODULE - 2" :height="HEIGHT - 76" rx="3" fill="url(#blank)" stroke="#b9b6aa" />
          <line v-for="k in Math.ceil(item.width) - 1" :key="k" :x1="k * MODULE" y1="44" :x2="k * MODULE" :y2="HEIGHT - 44" stroke="#c8c5b9" />
          <g v-if="addable" class="plus" :transform="`translate(${(item.width * MODULE) / 2}, ${HEIGHT / 2})`">
            <circle r="13" />
            <path d="M -6 0 H 6 M 0 -6 V 6" />
          </g>
        </g>
        <g
          v-else-if="item.device"
          :transform="`translate(${item.start * MODULE}, 0)`"
          class="device-hit"
          :class="{ 'cursor-pointer': interactive }"
          :tabindex="interactive ? 0 : -1"
          role="button"
          :aria-label="label(item.device.id)"
          :aria-pressed="ui.selectedDevice === item.device.id"
          @click="activate(item.device.id)"
          @keydown.enter.prevent="activate(item.device.id)"
          @keydown.space.prevent="activate(item.device.id)"
          @mouseenter="interactive && (ui.hoverDevice = item.device.id)"
          @mouseleave="ui.hoverDevice = null"
          @focus="interactive && (ui.hoverDevice = item.device.id)"
          @blur="ui.hoverDevice = null"
        >
          <DeviceModule
            aria-hidden="true"
            :device="item.device"
            :width="item.width"
            :on="isOn(item.device.id)"
            :voltage="deviceVoltage(item.device.id)"
            :selected="isSelected(item.device.id)"
            :dimmed="isDimmed(item.device.id)"
            :issue="issueByDevice.get(item.device.id)"
          />
          <!-- marking strip under the device, like the label tape on a real cover -->
          <g aria-hidden="true" :transform="`translate(0, ${HEIGHT + 6})`" :class="{ 'opacity-30': isDimmed(item.device.id) }">
            <rect x="1" y="0" :width="item.width * MODULE - 2" :height="LABEL_H" rx="2" fill="#fbfaf5" stroke="#cfccc0" />
            <text :x="(item.width * MODULE) / 2" y="15" text-anchor="middle" class="mark" :class="{ 'mark-sm': item.width < 1.5 && item.device.id.length > 3 }">
              {{ item.device.id }}
            </text>
          </g>
          <rect v-if="item.overflow" x="0" y="0" :width="item.width * MODULE" :height="HEIGHT" fill="none" stroke="var(--danger)" stroke-width="2" stroke-dasharray="4 3" />
        </g>
      </template>
      <g
        v-if="addable && row.used < row.modules"
        :transform="`translate(${row.used * MODULE}, 0)`"
        class="add-slot"
        :class="{ 'is-active': isSlot(ri, tailIndex(ri)) }"
        role="button"
        tabindex="0"
        :aria-label="$t('editor.panel.addHere')"
        @click="emit('add', rowIndexOf(ri), tailIndex(ri))"
        @keydown.enter.prevent="emit('add', rowIndexOf(ri), tailIndex(ri))"
      >
        <rect class="tail" x="2" y="2" :width="(row.modules - row.used) * MODULE - 4" :height="HEIGHT - 4" rx="6" />
        <g class="plus" :transform="`translate(${Math.min(MODULE, ((row.modules - row.used) * MODULE) / 2)}, ${HEIGHT / 2})`">
          <circle r="13" />
          <path d="M -6 0 H 6 M 0 -6 V 6" />
        </g>
      </g>

      <g
        v-for="pc in combsByRow.get(onlyRow ?? ri) ?? []"
        :key="'comb-' + pc.comb.id"
        class="comb"
        :class="{ 'is-editable': addable, 'is-selected': addable && ui.selectedComb === pc.comb.id, 'is-wired': drawing?.combs.has(pc.comb.id) }"
        aria-hidden="true"
        @click="addable && editComb(pc.comb.id)"
      >
        <rect
          v-for="(tooth, k) in pc.teeth"
          :key="k"
          :x="tooth.x * MODULE - 2"
          :y="pc.comb.side === 'top' ? 7 : HEIGHT - 16"
          width="4"
          height="9"
          rx="1"
          fill="url(#brass)"
          stroke="#7a5f17"
          stroke-width="0.5"
        />
        <rect :x="pc.start * MODULE + 3" :y="pc.comb.side === 'top' ? 0 : HEIGHT - 10" :width="(pc.end - pc.start) * MODULE - 6" height="9" rx="1.5" fill="url(#brass)" stroke="#7a5f17" stroke-width="0.6" />
        <!-- the name sits on the bar: above the device it would cover the nameplate of the first rail -->
        <text :x="pc.start * MODULE + 6" :y="pc.comb.side === 'top' ? 7 : HEIGHT - 3" class="combl">{{ pc.comb.id }} · {{ pc.comb.conductors.join('') }}</text>
      </g>
    </g>

    <!-- the page says in words what is drawn here -->
    <g v-if="drawing" class="leads" aria-hidden="true" data-testid="leads">
      <g v-for="p in drawing.paths" :key="p.lead.key" :data-lead="p.lead.key" :class="{ 'is-byhand': p.lead.byHand, 'is-doubt': p.lead.doubt }">
        <template v-if="p.points.length">
          <polyline :points="p.points.join(' ')" class="lead-casing" />
          <polyline :points="p.points.join(' ')" class="lead" :stroke="p.lead.doubt ? 'var(--warn)' : leadColor(p.lead.conductor)" />
          <polyline v-if="p.lead.conductor === 'PE' && !p.lead.doubt" :points="p.points.join(' ')" class="lead lead-pe" />
        </template>
        <circle v-for="([x, y], i) in p.screws" :key="i" :cx="x" :cy="y" r="5.5" :fill="p.lead.doubt ? 'var(--warn)' : leadColor(p.lead.conductor)" stroke="#fff" stroke-width="1.8" />
      </g>
      <g v-for="(tag, i) in drawing.tags" :key="i" :transform="`translate(${tag.x}, ${tag.y})`">
        <rect :x="tag.anchor === 'start' ? -6 : 6 - tag.text.length * 7.3 - 12" y="-10" :width="tag.text.length * 7.3 + 12" height="20" rx="4" class="lead-tag" :class="{ 'is-doubt': tag.doubt }" />
        <text y="4" :text-anchor="tag.anchor" class="lead-tagl">{{ tag.text }}</text>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.combl {
  font: 700 7px ui-monospace, monospace;
  fill: #3d2e08;
}
.comb {
  pointer-events: none;
}
.comb.is-editable {
  pointer-events: auto;
  cursor: pointer;
}
.comb.is-selected {
  filter: drop-shadow(0 0 2px var(--color-primary, #2563eb));
}
.comb.is-wired {
  filter: drop-shadow(0 0 2px var(--live)) drop-shadow(0 0 2px var(--live));
}
.leads {
  pointer-events: none;
}
.lead,
.lead-casing {
  fill: none;
  stroke-width: 3.4;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.lead-casing {
  stroke: #fff;
  stroke-width: 6.4;
  stroke-opacity: 0.9;
}
.lead-pe {
  stroke: #facc15;
  stroke-dasharray: 7 7;
  stroke-linecap: butt;
}
.is-byhand .lead {
  stroke-dasharray: 10 6;
  stroke-linecap: butt;
}
.is-doubt .lead {
  stroke-dasharray: 3 6;
}
.lead-tag {
  fill: #fff;
  stroke: #57534e;
}
.lead-tag.is-doubt {
  stroke: var(--warn);
  stroke-width: 2;
}
.lead-tagl {
  font: 600 12px var(--font-mono);
  fill: #26251f;
}
.device-hit:focus-visible {
  outline: none;
}
.device-hit:focus-visible :deep(rect:first-of-type) {
  stroke: var(--ring);
  stroke-width: 2.5;
}
text {
  user-select: none;
}
.nameplate {
  font-family: var(--font-sans);
  font-size: 10px;
  font-weight: 600;
  fill: #3a3a35;
}
.rowno {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  fill: #7d7a70;
}
.mark {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  fill: #26251f;
}
.mark-sm {
  font-size: 8px;
}
.add-slot {
  cursor: pointer;
  outline: none;
}
.add-slot .tail {
  fill: #000;
  fill-opacity: 0.03;
  stroke: #6b7280;
  stroke-opacity: 0.5;
  stroke-dasharray: 5 4;
}
.add-slot .plus circle {
  fill: #ffffff;
  stroke: #9ca3af;
}
.add-slot .plus path {
  stroke: #4b5563;
  stroke-width: 2;
  stroke-linecap: round;
}
.add-slot:hover .tail,
.add-slot:focus-visible .tail,
.add-slot.is-active .tail {
  fill: var(--primary);
  fill-opacity: 0.12;
  stroke: var(--primary);
  stroke-opacity: 1;
}
.add-slot:hover .plus circle,
.add-slot:focus-visible .plus circle,
.add-slot.is-active .plus circle {
  fill: var(--primary);
  stroke: var(--primary);
}
.add-slot:hover .plus path,
.add-slot:focus-visible .plus path,
.add-slot.is-active .plus path {
  stroke: var(--primary-foreground);
}
</style>

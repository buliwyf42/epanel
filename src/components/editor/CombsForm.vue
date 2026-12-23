<script setup lang="ts">
import { computed, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Trash2, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { linksOf, setLinks, type Comb, type Row } from '@/domain/model'
import { defaultSpan, orientUnderCombs, type OrientMemory } from '@/domain/combs'
import { refKey } from '@/domain/terminals'
import { useDraft } from '@/composables/useDraft'
import { useText } from '@/composables/useText'
import { useUi } from '@/stores/ui'
import FormRow from './FormRow.vue'

// without an id: the combs per rail as chips to pick from; with an id: the settings of that one comb
const props = defineProps<{ id?: string }>()

const { d, data } = useDraft()
const { t } = useText()
const ui = useUi()

const picked = computed(() => {
  for (const row of d.value.rows) {
    const ci = (row.combs ?? []).findIndex((c) => c.id === props.id)
    if (ci >= 0) return { row, ci, c: row.combs[ci]! }
  }
  return undefined
})

// the usual combs: one phase, N or PE alone, three phases, three phases with N
const PRESETS: Comb['conductors'][] = [['L1'], ['L2'], ['L3'], ['N'], ['PE'], ['L1', 'L2', 'L3'], ['L1', 'L2', 'L3', 'N']]

const devicesOf = (row: Row) => row.items.filter((i): i is string => typeof i === 'string')
const feeds = computed(() =>
  d.value.devices.flatMap((x) => x.terminals.map((tt) => ({ value: refKey(x.id, tt.id), label: `${x.id} · ${tt.id}${tt.conductor ? ` (${tt.conductor})` : ''}` }))),
)

function add(row: Row) {
  const taken = new Set([...d.value.devices.map((x) => x.id), ...d.value.rows.flatMap((r) => (r.combs ?? []).map((c) => c.id))])
  let n = 1
  while (taken.has(`K${n}`)) n++
  const span = defaultSpan(devicesOf(row).flatMap((id) => d.value.devices.find((x) => x.id === id) ?? []))
  if (!span) return
  row.combs = [...(row.combs ?? []), { id: `K${n}`, ...span, side: 'bottom', conductors: ['L1'] }]
  ui.selectComb(`K${n}`)
}

function rename(c: Comb, v: string) {
  c.id = v
  ui.selectComb(v)
}

function remove() {
  const p = picked.value
  if (!p) return
  p.row.combs.splice(p.ci, 1)
  ui.selectComb(null)
}

// adding, moving or turning a comb re-orients the terminals under it: its side is the supply. Only the list instance
// watches, it is always mounted while the editor is open. The rewrite is announced: a wrong role names a wrong feeder
if (!props.id) {
  const memory: OrientMemory = new Map()
  watch(
    [() => JSON.stringify(d.value.rows.map((r) => (r.combs ?? []).map((c) => [c.first, c.last, c.side]))), () => data.draft],
    ([, draft], [, before]) => {
      // another file: nothing was edited, and what is remembered belongs to the old one
      if (draft !== before) return memory.clear()
      const { turned, kept } = orientUnderCombs(d.value, memory)
      if (turned.length) toast.info(t('editor.combs.turned', { ids: turned.join(', ') }), { id: 'comb-turned', duration: 10_000 })
      if (kept.length) toast.warning(t('editor.combs.kept', { ids: kept.join(', ') }), { id: 'comb-kept', duration: 15_000 })
    },
  )
}

// a three-phase comb takes one feed per phase, so the feed is a list like a terminal's links
const feedOf = (c: Comb) => linksOf({ to: c.feed })
function writeFeed(c: Comb, links: string[]) {
  const t: { to?: string | string[] } = {}
  setLinks(t, links)
  if (t.to === undefined) delete c.feed
  else c.feed = t.to
}
</script>

<template>
  <section v-if="!props.id" class="space-y-2 rounded-xl border bg-card p-3">
    <h3 class="text-sm font-medium">{{ t('editor.combs.title') }}</h3>
    <template v-for="(row, ri) in d.rows" :key="row.id">
      <div v-if="devicesOf(row).length" class="flex flex-wrap items-center gap-1.5">
        <span class="w-14 text-xs text-muted-foreground">{{ t('labels.row', { n: ri + 1 }) }}</span>
        <button
          v-for="c in row.combs ?? []"
          :key="c.id"
          class="rounded-md border px-2 font-mono text-[11px]"
          :class="ui.selectedComb === c.id ? 'border-primary text-primary' : 'text-muted-foreground hover:text-foreground'"
          @click="ui.selectComb(ui.selectedComb === c.id ? null : c.id)"
        >
          {{ c.id }} · {{ c.conductors.join('') }}
        </button>
        <button class="rounded-md border border-dashed px-2 text-[11px] text-muted-foreground hover:text-foreground" @click="add(row)">+ {{ t('editor.combs.add') }}</button>
      </div>
    </template>
  </section>

  <div v-else-if="picked" class="space-y-3">
    <div class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <h3 class="font-medium">{{ t('editor.combs.add') }} {{ picked.c.id }}</h3>
        <p class="text-xs text-muted-foreground">{{ t('editor.combs.hint') }}</p>
      </div>
      <Button variant="ghost" size="icon-sm" class="text-muted-foreground hover:text-danger" :aria-label="t('common.delete')" @click="remove"><Trash2 /></Button>
    </div>
    <div class="grid grid-cols-2 gap-2">
      <FormRow :label="t('editor.combs.id')"><Input :model-value="picked.c.id" class="font-mono" @update:model-value="(v) => rename(picked!.c, String(v))" /></FormRow>
      <FormRow :label="t('device.field.model')">
        <Input :model-value="picked.c.model ?? ''" placeholder="PS 1/12" @update:model-value="(v) => (String(v).trim() ? (picked!.c.model = String(v).trim()) : delete picked!.c.model)" />
      </FormRow>
      <FormRow :label="t('editor.combs.first')">
        <Select v-model="picked.c.first">
          <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem v-for="dev in devicesOf(picked.row)" :key="dev" :value="dev">{{ dev }}</SelectItem></SelectContent>
        </Select>
      </FormRow>
      <FormRow :label="t('editor.combs.last')">
        <Select v-model="picked.c.last">
          <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem v-for="dev in devicesOf(picked.row)" :key="dev" :value="dev">{{ dev }}</SelectItem></SelectContent>
        </Select>
      </FormRow>
      <FormRow :label="t('editor.combs.side')">
        <Select v-model="picked.c.side">
          <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="top">{{ t('editor.terminals.top') }}</SelectItem>
            <SelectItem value="bottom">{{ t('editor.terminals.bottom') }}</SelectItem>
          </SelectContent>
        </Select>
      </FormRow>
      <FormRow :label="t('editor.combs.conductors')">
        <Select :model-value="picked.c.conductors.join(' ')" @update:model-value="(v) => (picked!.c.conductors = String(v).split(' ') as Comb['conductors'])">
          <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem v-for="p in PRESETS" :key="p.join(' ')" :value="p.join(' ')">{{ p.join(' · ') }}</SelectItem></SelectContent>
        </Select>
      </FormRow>
      <FormRow :label="t('editor.combs.feed')" class="col-span-2">
        <div class="space-y-1.5">
          <div v-for="(l, li) in feedOf(picked.c)" :key="l" class="flex gap-1.5">
            <Select :model-value="l" @update:model-value="(v) => writeFeed(picked!.c, feedOf(picked!.c).map((x, j) => (j === li ? (v as string) : x)))">
              <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem v-for="o in feeds" :key="o.value" :value="o.value">{{ o.label }}</SelectItem></SelectContent>
            </Select>
            <Button variant="ghost" size="icon" class="shrink-0" :aria-label="t('common.delete')" @click="writeFeed(picked!.c, feedOf(picked!.c).filter((_, j) => j !== li))"><X /></Button>
          </div>
          <Select :model-value="'__'" @update:model-value="(v) => v !== '__' && writeFeed(picked!.c, [...feedOf(picked!.c), v as string])">
            <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__">{{ feedOf(picked.c).length ? t('editor.terminals.addLink') : t('editor.terminals.none') }}</SelectItem>
              <SelectItem v-for="o in feeds.filter((x) => !feedOf(picked!.c).includes(x.value))" :key="o.value" :value="o.value">{{ o.label }}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </FormRow>
    </div>
  </div>
</template>

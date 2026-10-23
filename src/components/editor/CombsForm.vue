<script setup lang="ts">
import { computed, watch } from 'vue'
import { Plus, Trash2, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { linksOf, setLinks, type Comb, type Row } from '@/domain/model'
import { orientUnderCombs } from '@/domain/combs'
import { refKey } from '@/domain/terminals'
import { useDraft } from '@/composables/useDraft'
import { useText } from '@/composables/useText'
import FormRow from './FormRow.vue'

const { d } = useDraft()
const { t } = useText()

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
  const ids = devicesOf(row)
  row.combs = [...(row.combs ?? []), { id: `K${n}`, first: ids[0]!, last: ids.at(-1)!, side: 'top', conductors: ['L1'] }]
}

// adding, moving or turning a comb re-orients the terminals under it: its side is the supply
watch(
  () => JSON.stringify(d.value.rows.map((r) => (r.combs ?? []).map((c) => [c.first, c.last, c.side]))),
  () => orientUnderCombs(d.value),
)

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
  <section class="space-y-3 rounded-xl border bg-card p-3">
    <div>
      <h3 class="text-sm font-medium">{{ t('editor.combs.title') }}</h3>
      <p class="text-xs text-muted-foreground">{{ t('editor.combs.hint') }}</p>
    </div>
    <div v-for="(row, ri) in d.rows" :key="row.id" class="space-y-2">
      <template v-if="devicesOf(row).length">
        <div class="flex items-center gap-2">
          <span class="text-xs font-medium text-muted-foreground">{{ t('labels.row', { n: ri + 1 }) }}</span>
          <div class="flex-1" />
          <Button variant="ghost" size="sm" class="h-7" @click="add(row)"><Plus /> {{ t('editor.combs.add') }}</Button>
        </div>
        <div v-for="(c, ci) in row.combs ?? []" :id="`comb-${c.id}`" :key="ci" class="grid grid-cols-2 gap-2 rounded-lg border p-2 sm:grid-cols-4">
          <FormRow :label="t('editor.combs.id')"><Input v-model="c.id" class="font-mono" /></FormRow>
          <FormRow :label="t('editor.combs.first')">
            <Select v-model="c.first">
              <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem v-for="id in devicesOf(row)" :key="id" :value="id">{{ id }}</SelectItem></SelectContent>
            </Select>
          </FormRow>
          <FormRow :label="t('editor.combs.last')">
            <Select v-model="c.last">
              <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem v-for="id in devicesOf(row)" :key="id" :value="id">{{ id }}</SelectItem></SelectContent>
            </Select>
          </FormRow>
          <FormRow :label="t('editor.combs.side')">
            <Select v-model="c.side">
              <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="top">{{ t('editor.terminals.top') }}</SelectItem>
                <SelectItem value="bottom">{{ t('editor.terminals.bottom') }}</SelectItem>
              </SelectContent>
            </Select>
          </FormRow>
          <FormRow :label="t('editor.combs.conductors')">
            <Select :model-value="c.conductors.join(' ')" @update:model-value="(v) => (c.conductors = String(v).split(' ') as Comb['conductors'])">
              <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem v-for="p in PRESETS" :key="p.join(' ')" :value="p.join(' ')">{{ p.join(' · ') }}</SelectItem></SelectContent>
            </Select>
          </FormRow>
          <FormRow :label="t('editor.combs.feed')" class="sm:col-span-2">
            <div class="space-y-1.5">
              <div v-for="(l, li) in feedOf(c)" :key="l" class="flex gap-1.5">
                <Select :model-value="l" @update:model-value="(v) => writeFeed(c, feedOf(c).map((x, j) => (j === li ? (v as string) : x)))">
                  <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem v-for="o in feeds" :key="o.value" :value="o.value">{{ o.label }}</SelectItem></SelectContent>
                </Select>
                <Button variant="ghost" size="icon" class="shrink-0" :aria-label="t('common.delete')" @click="writeFeed(c, feedOf(c).filter((_, j) => j !== li))"><X /></Button>
              </div>
              <Select :model-value="'__'" @update:model-value="(v) => v !== '__' && writeFeed(c, [...feedOf(c), v as string])">
                <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__">{{ feedOf(c).length ? t('editor.terminals.addLink') : t('editor.terminals.none') }}</SelectItem>
                  <SelectItem v-for="o in feeds.filter((x) => !feedOf(c).includes(x.value))" :key="o.value" :value="o.value">{{ o.label }}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </FormRow>
          <FormRow :label="t('device.field.model')">
            <div class="flex gap-1.5">
              <Input :model-value="c.model ?? ''" placeholder="PS 1/12" @update:model-value="(v) => (String(v).trim() ? (c.model = String(v).trim()) : delete c.model)" />
              <Button variant="ghost" size="icon" class="shrink-0" :aria-label="t('common.delete')" @click="row.combs.splice(ci, 1)"><Trash2 /></Button>
            </div>
          </FormRow>
        </div>
      </template>
    </div>
  </section>
</template>

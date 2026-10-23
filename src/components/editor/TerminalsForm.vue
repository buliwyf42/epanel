<script setup lang="ts">
import { computed } from 'vue'
import { Plus, Trash2, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CONDUCTORS, linksOf, setLinks, TERMINAL_ROLES, type Terminal } from '@/domain/model'
import { buildTerminalIndex, defaultTerminals, refKey } from '@/domain/terminals'
import { renameTerminal } from '@/editor/ops'
import { toast } from 'vue-sonner'
import { useDraft } from '@/composables/useDraft'
import { useText } from '@/composables/useText'
import FormRow from './FormRow.vue'

const props = defineProps<{ id: string }>()
const { d } = useDraft()
const { t } = useText()
const device = computed(() => d.value.devices.find((x) => x.id === props.id)!)
const index = computed(() => buildTerminalIndex(d.value.devices))

// every terminal of every other device; a bus terminal takes many links, so nothing is filtered out
const targets = computed(() =>
  d.value.devices
    .filter((x) => x.id !== props.id)
    .flatMap((x) => x.terminals.map((tt) => ({ value: refKey(x.id, tt.id), label: `${x.id} · ${tt.id}${tt.conductor ? ` (${tt.conductor})` : ''}` }))),
)

// links stored on the other end, shown so the terminal does not look free
function linkedFrom(tt: Terminal): string[] {
  const own = linksOf(tt)
  return (index.value.links.get(refKey(props.id, tt.id)) ?? []).map((o) => refKey(o.device.id, o.terminal.id)).filter((r) => !own.includes(r))
}

// a terminal can clamp several conductors: each link is its own select, the empty one below adds another
function setLink(tt: Terminal, i: number, v: string) {
  const l = linksOf(tt)
  l[i] = v
  setLinks(tt, l)
}
function removeLink(tt: Terminal, i: number) {
  setLinks(tt, linksOf(tt).filter((_, j) => j !== i))
}
function addLink(tt: Terminal, v: unknown) {
  if (v && v !== '__') setLinks(tt, [...linksOf(tt), v as string])
}

// committed on blur/enter so links to the terminal move along with its id
function commitId(tt: Terminal, e: Event) {
  const input = e.target as HTMLInputElement
  if (input.value.trim() === tt.id) return
  if (!renameTerminal(d.value, props.id, tt.id, input.value)) {
    toast.error(t('editor.terminals.idTaken'))
    input.value = tt.id
  }
}

function addTerminal() {
  const n = device.value.terminals.length + 1
  device.value.terminals.push({ id: String(n), side: 'top', role: 'in' })
}
</script>

<template>
  <section class="space-y-3">
    <div class="flex items-center justify-between">
      <h3 class="section-title">{{ t('editor.terminals.title') }}</h3>
      <div class="flex gap-1">
        <Button v-if="!device.terminals.length" variant="ghost" size="sm" class="h-7" @click="device.terminals = defaultTerminals(device)">{{ t('editor.terminals.fromTemplate') }}</Button>
        <Button variant="ghost" size="sm" class="h-7" @click="addTerminal"><Plus /> {{ t('common.add') }}</Button>
      </div>
    </div>
    <p v-if="!device.terminals.length" class="text-xs text-muted-foreground">{{ t('editor.terminals.empty') }}</p>
    <div v-for="(tt, i) in device.terminals" :key="i" class="space-y-2 rounded-xl border p-3">
      <div class="grid grid-cols-[4.5rem_1fr_1fr_auto] gap-2">
        <Input :model-value="tt.id" class="font-mono" :aria-label="t('editor.terminals.id')" @blur="commitId(tt, $event)" @keydown.enter="commitId(tt, $event)" />
        <Select v-model="tt.role">
          <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="r in TERMINAL_ROLES" :key="r" :value="r">{{ t(`editor.terminals.role.${r}`) }}</SelectItem>
          </SelectContent>
        </Select>
        <Select v-model="tt.side">
          <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="top">{{ t('editor.terminals.top') }}</SelectItem>
            <SelectItem value="bottom">{{ t('editor.terminals.bottom') }}</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="ghost" size="icon" class="shrink-0" :aria-label="t('common.delete')" @click="device.terminals.splice(i, 1)"><Trash2 /></Button>
      </div>
      <FormRow :label="t('editor.terminals.to')">
        <div class="space-y-1.5">
          <div v-for="(l, li) in linksOf(tt)" :key="l" class="flex gap-1.5">
            <Select :model-value="l" @update:model-value="(v) => setLink(tt, li, v as string)">
              <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="o in targets" :key="o.value" :value="o.value">{{ o.label }}</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="ghost" size="icon" class="shrink-0" :aria-label="t('common.delete')" @click="removeLink(tt, li)"><X /></Button>
          </div>
          <Select :model-value="'__'" @update:model-value="(v) => addLink(tt, v)">
            <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__">{{ linksOf(tt).length ? t('editor.terminals.addLink') : t('editor.terminals.none') }}</SelectItem>
              <SelectItem v-for="o in targets.filter((x) => !linksOf(tt).includes(x.value))" :key="o.value" :value="o.value">{{ o.label }}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </FormRow>
      <p v-if="linkedFrom(tt).length" class="text-xs text-muted-foreground">{{ t('editor.terminals.linkedFrom') }}: <span class="font-mono">{{ linkedFrom(tt).join(', ') }}</span></p>
      <div class="grid grid-cols-2 gap-2">
        <FormRow :label="t('editor.terminals.conductor')">
          <Select :model-value="tt.conductor ?? '__'" @update:model-value="(v) => (tt.conductor = v === '__' ? undefined : (v as Terminal['conductor']))">
            <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__">—</SelectItem>
              <SelectItem v-for="c in CONDUCTORS" :key="c" :value="c">{{ c }}</SelectItem>
            </SelectContent>
          </Select>
        </FormRow>
        <FormRow :label="t('editor.terminals.group')">
          <Input :model-value="tt.group ?? ''" placeholder="I / II" @update:model-value="(v) => (tt.group = String(v).trim() || undefined)" />
        </FormRow>
        <FormRow :label="t('editor.terminals.color')">
          <Input :model-value="tt.color ?? ''" @update:model-value="(v) => (tt.color = String(v).trim() || undefined)" />
        </FormRow>
        <FormRow :label="t('editor.terminals.clamps')">
          <Input type="number" min="1" :model-value="tt.clamps ?? ''" placeholder="—" @update:model-value="(v) => (Number(v) > 0 ? (tt.clamps = Math.round(Number(v))) : delete tt.clamps)" />
        </FormRow>
        <FormRow :label="t('device.field.section')">
          <Select :model-value="tt.crossSection ? String(tt.crossSection) : '__'" @update:model-value="(v) => (tt.crossSection = v === '__' ? undefined : Number(v))">
            <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__">—</SelectItem>
              <SelectItem v-for="s in [1, 1.5, 2.5, 4, 6, 10, 16, 25, 35]" :key="s" :value="String(s)">{{ s }} {{ t('units.mm2') }}</SelectItem>
            </SelectContent>
          </Select>
        </FormRow>
      </div>
    </div>
  </section>
</template>

<style scoped>
.section-title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--muted-foreground);
}
</style>

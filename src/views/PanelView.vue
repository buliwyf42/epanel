<script setup lang="ts">
import { editorFirst } from '@/platform'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useOpenedOnce } from '@/composables/useOpenedOnce'
import { useRoute, useRouter } from 'vue-router'
import { useMediaQuery } from '@vueuse/core'
import { ArrowUpFromLine, Cable, FilterX, MapPin, Power, RotateCcw, ScanSearch, TriangleAlert, X, ZoomIn, ZoomOut } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import ContactList from '@/components/common/ContactList.vue'
import SimulationHints from '@/components/common/SimulationHints.vue'
import DeviceDetails from '@/components/panel/DeviceDetails.vue'
import PanelEnclosure from '@/components/panel/PanelEnclosure.vue'
import OutsideDevices from '@/components/panel/OutsideDevices.vue'
import PanelList from '@/components/panel/PanelList.vue'
import PanelViewToggle from '@/components/panel/PanelViewToggle.vue'
import LeadsLegend from '@/components/panel/LeadsLegend.vue'
import { TYPE_ACCENT } from '@/components/panel/geometry'
import { DEVICE_TYPES, SMART_TYPES, type DeviceType } from '@/domain/model'
import { createLeads } from '@/domain/leads'
import { useSimulation } from '@/composables/useSimulation'
import { useText } from '@/composables/useText'
import { useData } from '@/stores/data'
import { useSite } from '@/stores/site'
import { useUi } from '@/stores/ui'

const props = defineProps<{ id?: string }>()
const data = useData()
const site = useSite()
const ui = useUi()
const route = useRoute()
const router = useRouter()
const { t, tx } = useText()
const wide = useMediaQuery('(min-width: 1280px)')
const zoomed = ref(false)

watch(
  () => props.id,
  (id) => {
    if (id && data.graph?.byId.has(id)) ui.select(id)
  },
  { immediate: true },
)

// the device whose wires are drawn. It follows the selection, but outlives the drawer: on a phone the drawer covers the
// panel, so the wires are only seen once it is closed
const wiredDevice = ref<string | null>(ui.selectedDevice)
watch(
  () => ui.selectedDevice,
  (id) => {
    if (id || wide.value) wiredDevice.value = id
  },
)
const leadsOf = computed(() => (data.data && data.graph ? createLeads(data.data, data.graph).leadsOf : undefined))
const leads = computed(() => (wiredDevice.value ? (leadsOf.value?.(wiredDevice.value) ?? []) : []))

function hideLeads() {
  wiredDevice.value = null
  ui.select(null)
}

function onSelect(id: string) {
  // in the list there are no wires to take away
  const shown = ui.panelView === 'visual' ? wiredDevice.value : ui.selectedDevice
  if (shown === id) hideLeads()
  else ui.select(id)
}

watch(
  () => ui.selectedDevice,
  (id) => {
    // in the desktop editor '/' is the editor itself, so deselecting just stays on the device page
    const target = id ? `/d/${id}` : editorFirst ? null : '/'
    if (target && route.path !== target && (route.name === 'panel' || route.name === 'device')) router.replace(target)
  },
)

const drawerOpen = computed({
  get: () => !wide.value && !!ui.selectedDevice,
  set: (v) => {
    if (!v) ui.select(null)
  },
})
// the drawer is the phone layout only; desktops never load it
const drawerUsed = useOpenedOnce(drawerOpen)
const Drawer = defineAsyncComponent(() => import('@/components/ui/drawer').then((m) => m.Drawer))
const DrawerContent = defineAsyncComponent(() => import('@/components/ui/drawer').then((m) => m.DrawerContent))
const DrawerDescription = defineAsyncComponent(() => import('@/components/ui/drawer').then((m) => m.DrawerDescription))
const DrawerTitle = defineAsyncComponent(() => import('@/components/ui/drawer').then((m) => m.DrawerTitle))

const presentTypes = computed(() => {
  const s = new Set(data.data?.devices.map((d) => d.type))
  return DEVICE_TYPES.filter((x) => s.has(x) && !SMART_TYPES.includes(x))
})
const tags = computed(() => [...new Set(data.data?.devices.flatMap((d) => d.tags))].sort())

const stats = computed(() => {
  const d = data.data
  if (!d) return []
  const groups = d.devices.filter((x) => (x.type === 'mcb' || x.type === 'rcbo') && (data.graph?.pointsOf(x.id, false).length ?? 0) > 0).length
  const rcds = d.devices.filter((x) => x.type === 'rcd' || x.type === 'rcbo').length
  const modules = data.layout.reduce((s, r) => s + r.modules, 0)
  const used = data.layout.reduce((s, r) => s + r.items.filter((i) => i.kind === 'device').reduce((a, i) => a + i.width, 0), 0)
  return [
    { k: t('panel.stat.groups'), v: groups },
    { k: t('panel.stat.rcds'), v: rcds },
    { k: t('panel.stat.points'), v: d.points.length },
    { k: t('panel.stat.modules'), v: `${used}/${modules}` },
  ]
})

const { deadPoints } = useSimulation()

const errors = computed(() => data.checks.filter((c) => c.level === 'error').length)
const warns = computed(() => data.checks.filter((c) => c.level === 'warn').length)

function toggleType(tp: DeviceType) {
  const i = ui.filterTypes.indexOf(tp)
  if (i >= 0) ui.filterTypes.splice(i, 1)
  else ui.filterTypes.push(tp)
}

watch(
  () => ui.simulate,
  (on) => {
    if (!on) ui.resetSimulation()
  },
)
</script>

<template>
  <div class="mx-auto max-w-[1500px] px-4 pt-5 lg:px-8 lg:pt-8">
    <div class="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div class="min-w-0">
        <h1 class="text-2xl font-semibold tracking-tight lg:text-3xl">{{ tx(data.data?.meta.title) }}</h1>
        <p v-if="data.data?.meta.location" class="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          <MapPin class="size-4" /> {{ tx(data.data.meta.location) }}
        </p>
        <p v-if="site.fedFrom" class="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <ArrowUpFromLine class="size-4" /> {{ t('site.fedFrom') }}
          <a v-if="site.fedFrom.href" :href="site.fedFrom.href" class="font-mono text-foreground underline-offset-2 hover:underline">{{ site.fedFrom.board }} · {{ site.fedFrom.device }}</a>
          <span v-else class="font-mono">{{ site.fedFrom.board }} · {{ site.fedFrom.device }}</span>
          <span v-if="site.fedFrom.title">({{ site.fedFrom.title }})</span>
        </p>
      </div>
      <dl data-tour="panel-stats" class="flex overflow-hidden rounded-xl border bg-card">
        <div v-for="s in stats" :key="s.k" class="flex flex-col-reverse border-r px-4 py-2 last:border-r-0">
          <dt class="text-xs whitespace-nowrap text-muted-foreground">{{ s.k }}</dt>
          <dd class="text-lg leading-tight font-semibold tabular">{{ s.v }}</dd>
        </div>
        <!-- a dl may only hold dt/dd groups, so the link sits inside the dd and stretches over the cell -->
        <div v-if="errors || warns" class="group relative flex flex-col-reverse px-4 py-2 transition hover:bg-accent">
          <dt class="text-xs whitespace-nowrap text-muted-foreground group-hover:text-foreground">{{ errors ? t('panel.stat.errors') : t('panel.stat.warnings') }}</dt>
          <dd class="text-lg leading-tight font-semibold tabular" :class="errors ? 'text-danger' : 'text-warn'">
            <RouterLink to="/checks" class="flex items-center gap-1.5 after:absolute after:inset-0"><span class="size-2 rounded-full" :class="errors ? 'bg-danger' : 'bg-warn'" />{{ errors || warns }}</RouterLink>
          </dd>
        </div>
      </dl>
    </div>

    <div class="no-print mb-4 space-y-2">
      <div class="flex flex-wrap items-center gap-2">
        <div data-tour="panel-types" class="mr-auto flex flex-wrap gap-0.5 rounded-xl border bg-card p-1" role="group" :aria-label="t('panel.types')">
          <button
            v-for="tp in presentTypes"
            :key="tp"
            class="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-sm transition"
            :class="ui.filterTypes.includes(tp) ? 'bg-accent text-foreground ring-1 ring-foreground/15' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'"
            :aria-pressed="ui.filterTypes.includes(tp)"
            @click="toggleType(tp)"
          >
            <span class="size-2 rounded-full" :style="{ background: TYPE_ACCENT[tp] }" />
            {{ t(`device.typeShort.${tp}`) }}
          </button>
        </div>
        <label data-tour="panel-simulate" class="flex h-9 items-center gap-2 rounded-xl border bg-card px-3 text-sm" :class="{ 'border-live/60 bg-live/10': ui.simulate }">
          <Power class="size-4" :class="ui.simulate ? 'text-live' : 'text-muted-foreground'" />
          {{ t('panel.simulate') }}
          <Switch v-model="ui.simulate" />
        </label>
        <PanelViewToggle data-tour="panel-view" />
        <Button v-if="ui.panelView === 'visual'" variant="outline" size="icon" class="hidden size-9 rounded-xl md:inline-flex" :aria-label="t('panel.zoom')" @click="zoomed = !zoomed">
          <component :is="zoomed ? ZoomOut : ZoomIn" />
        </Button>
      </div>
      <div data-tour="panel-filters" class="flex flex-wrap items-center gap-2">
        <Select :model-value="ui.filterRoom ?? '__all'" @update:model-value="(v) => (ui.filterRoom = v === '__all' ? null : (v as string))">
          <SelectTrigger class="min-w-40 bg-card" :aria-label="t('panel.allRooms')"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all">{{ t('panel.allRooms') }}</SelectItem>
            <SelectItem v-for="r in data.data?.rooms" :key="r.id" :value="r.id">{{ tx(r.name) }}</SelectItem>
          </SelectContent>
        </Select>
        <Select v-if="tags.length" :model-value="ui.filterTag ?? '__all'" @update:model-value="(v) => (ui.filterTag = v === '__all' ? null : (v as string))">
          <SelectTrigger class="min-w-32 bg-card" :aria-label="t('panel.allTags')"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all">{{ t('panel.allTags') }}</SelectItem>
            <SelectItem v-for="tag in tags" :key="tag" :value="tag">#{{ tag }}</SelectItem>
          </SelectContent>
        </Select>
        <button
          class="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-sm transition"
          :class="ui.filterIssues ? 'border-warn/60 bg-warn/15 text-foreground' : 'bg-card text-muted-foreground hover:text-foreground'"
          :aria-pressed="ui.filterIssues"
          @click="ui.filterIssues = !ui.filterIssues"
        >
          <TriangleAlert class="size-4" :class="ui.filterIssues ? 'text-warn' : ''" />
          {{ t('panel.onlyIssues') }}
        </button>
        <Button v-if="ui.filtersActive" variant="ghost" size="sm" class="h-8" @click="ui.clearFilters()"><FilterX /> {{ t('panel.clearFilters') }}</Button>
      </div>
    </div>

    <Transition name="fade">
      <div v-if="ui.simulate" class="no-print mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-live/40 bg-live/10 px-4 py-2.5 text-sm">
        <Power class="size-4 text-live" />
        <span class="flex-1">{{ ui.off.size ? t('panel.simStatus', { devices: ui.off.size, points: deadPoints.size }) : t('panel.simHint') }}</span>
        <Button v-if="ui.off.size" size="sm" variant="outline" @click="router.push('/plan')"><ScanSearch /> {{ t('panel.simShowPlan') }}</Button>
        <Button v-if="ui.off.size" size="sm" variant="ghost" @click="ui.resetSimulation()"><RotateCcw /> {{ t('panel.simReset') }}</Button>
        <SimulationHints class="w-full" />
      </div>
    </Transition>

    <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
      <div class="min-w-0">
        <div v-if="ui.panelView === 'visual'" data-tour="panel-board" class="overflow-x-auto rounded-2xl">
          <div :class="zoomed ? 'w-[1100px]' : 'mx-auto max-w-[900px]'">
            <PanelEnclosure :leads="leads" @select="onSelect" />
          </div>
        </div>
        <PanelList v-else data-tour="panel-board" @select="onSelect" />
        <LeadsLegend v-if="ui.panelView === 'visual' && wiredDevice && data.graph?.byId.has(wiredDevice)" :id="wiredDevice" :leads="leads" :points="data.graph.pointsOf(wiredDevice, false).length" @hide="hideLeads" />
        <div v-if="ui.panelView === 'visual'" class="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
          <span class="flex items-center gap-1.5"><span class="inline-block h-2 w-3 rounded-sm bg-[#d93a2b]" /> {{ t('panel.legend.on') }}</span>
          <span class="flex items-center gap-1.5"><span class="inline-block h-2 w-3 rounded-sm bg-[#2f9e44]" /> {{ t('panel.legend.off') }}</span>
          <span class="flex items-center gap-1.5"><span class="inline-block size-2 rounded-full bg-live" /> {{ t('panel.legend.live') }}</span>
          <span class="flex items-center gap-1.5"><span class="inline-block size-3 rounded-full bg-warn text-center text-[8px] leading-3 font-bold text-white">!</span> {{ t('panel.legend.issue') }}</span>
          <span v-if="ui.off.size" class="flex items-center gap-1.5"><span class="inline-block size-3 rounded-full bg-warn text-center text-[8px] leading-3 font-bold text-white">?</span> {{ t('panel.legend.unclear') }}</span>
          <span>{{ t('panel.legend.tap') }}</span>
        </div>
        <OutsideDevices class="no-print mt-6" />
        <section v-if="!wide && data.data?.meta.contacts.length" class="no-print mt-6">
          <h2 class="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{{ t('emergency.contacts') }}</h2>
          <ContactList compact />
        </section>
      </div>

      <aside v-if="wide" class="no-print">
        <div class="sticky top-[calc(var(--titlebar)+1.5rem)] max-h-[calc(100dvh-3rem-var(--titlebar))] overflow-y-auto rounded-2xl border bg-card p-5">
          <template v-if="ui.selectedDevice">
            <button class="float-right -mt-1 -mr-1 rounded-md p-1 text-muted-foreground hover:bg-accent" :aria-label="t('common.close')" @click="ui.select(null)">
              <X class="size-4" />
            </button>
            <DeviceDetails :id="ui.selectedDevice" :key="ui.selectedDevice" />
          </template>
          <template v-else>
            <div class="flex flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground">
              <ScanSearch class="size-8 opacity-50" />
              <p class="max-w-56">{{ t('panel.pickHint') }}</p>
            </div>
            <section v-if="data.data?.meta.contacts.length" class="border-t pt-4">
              <h2 class="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{{ t('emergency.contacts') }}</h2>
              <ContactList compact />
            </section>
          </template>
        </div>
      </aside>
    </div>

    <Drawer v-if="drawerUsed" v-model:open="drawerOpen">
      <DrawerContent class="max-h-[88dvh]">
        <DrawerTitle class="sr-only">{{ ui.selectedDevice }}</DrawerTitle>
        <DrawerDescription class="sr-only">{{ t('panel.details') }}</DrawerDescription>
        <div class="overflow-y-auto px-5 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <Button v-if="ui.panelView === 'visual' && leads.length" variant="outline" size="sm" class="mb-4 w-full" @click="drawerOpen = false"><Cable /> {{ t('panel.leads.show', { n: leads.length }) }}</Button>
          <DeviceDetails v-if="ui.selectedDevice" :id="ui.selectedDevice" :key="ui.selectedDevice" />
        </div>
      </DrawerContent>
    </Drawer>
  </div>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>

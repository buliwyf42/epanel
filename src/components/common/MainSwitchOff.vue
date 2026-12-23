<script setup lang="ts">
import { computed } from 'vue'
import { createIsolation } from '@/domain/isolation'
import { locate, placeText } from '@/domain/layout'
import { useText } from '@/composables/useText'
import { useData } from '@/stores/data'
import DeviceChip from './DeviceChip.vue'
import NetworkedHint from './NetworkedHint.vue'
import UnclearHint from './UnclearHint.vue'

// everything that has to be off before the whole panel is dead: usually the main switch, more with a second supply
const props = defineProps<{ places?: boolean }>()
const data = useData()
const { t } = useText()

const answer = computed(() => (data.graph && data.data ? createIsolation(data.graph).isolateAll(data.data) : undefined))
const spots = computed(() => (answer.value?.required ?? []).map((device) => ({ device, place: props.places ? locate(data.layout, device.id) : undefined })))
</script>

<template>
  <div v-if="answer && (spots.length || answer.unclear.length)" class="space-y-2">
    <div v-if="spots.length > 1" class="text-sm font-semibold">{{ t('find.switchOffAll', { n: spots.length }) }}</div>
    <ul v-if="spots.length" class="flex flex-wrap gap-x-4 gap-y-1.5">
      <li v-for="s in spots" :key="s.device.id" class="flex flex-wrap items-center gap-2">
        <RouterLink :to="`/d/${s.device.id}`"><DeviceChip :device="s.device" :size="places ? 'lg' : 'sm'" /></RouterLink>
        <span v-if="s.place" class="text-sm text-muted-foreground">{{ t(...placeText(s.place)) }}</span>
      </li>
    </ul>
    <UnclearHint v-if="answer.unclear.length" :reasons="answer.unclear" />
    <NetworkedHint :devices="answer.required" />
  </div>
</template>

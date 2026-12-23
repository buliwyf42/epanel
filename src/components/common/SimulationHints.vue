<script setup lang="ts">
import { computed } from 'vue'
import { TriangleAlert } from '@lucide/vue'
import { useSimulation } from '@/composables/useSimulation'
import { useText } from '@/composables/useText'

// what the simulation cannot vouch for, next to its count of points without power
const { unclearPoints, unclearDevices, byPosition } = useSimulation()
const { t } = useText()
const names = computed(() => unclearDevices.value.slice(0, 8).map((d) => d.id).join(', ') + (unclearDevices.value.length > 8 ? ', …' : ''))
</script>

<template>
  <div v-if="unclearPoints.size || unclearDevices.length || byPosition.length" role="status" class="flex gap-2 text-xs">
    <TriangleAlert class="mt-px size-4 shrink-0 text-warn" />
    <div class="space-y-1">
      <p v-if="unclearPoints.size || unclearDevices.length">{{ t('panel.simUnclear', { points: unclearPoints.size, devices: names }) }}</p>
      <p v-if="byPosition.length">{{ t('panel.simPosition', { devices: byPosition.map((d) => (d.position ? `${d.id} (${d.position})` : d.id)).join(', ') }) }}</p>
    </div>
  </div>
</template>

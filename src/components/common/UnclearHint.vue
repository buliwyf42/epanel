<script setup lang="ts">
import { TriangleAlert } from '@lucide/vue'
import type { Unclear } from '@/domain/isolation'
import { useText } from '@/composables/useText'

defineProps<{ reasons: Unclear[] }>()
const { t } = useText()
</script>

<template>
  <div role="alert" class="flex gap-2.5 rounded-xl border border-warn/50 bg-warn/12 p-3 text-sm">
    <TriangleAlert class="mt-0.5 size-4 shrink-0 text-warn" />
    <div class="min-w-0 space-y-1">
      <div class="font-semibold">{{ t('find.unclear.title') }}</div>
      <ul class="list-disc pl-4 text-xs">
        <li v-for="r in reasons" :key="`${r.code}:${r.device}:${r.other}`">{{ t(`find.unclear.${r.code}`, { device: r.device, other: r.other ?? '' }) }}</li>
      </ul>
      <p class="text-xs">{{ t('find.unclear.hint') }}</p>
    </div>
  </div>
</template>

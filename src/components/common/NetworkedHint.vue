<script setup lang="ts">
import { computed } from 'vue'
import { Wifi } from '@lucide/vue'
import { networked } from '@/domain/lookup'
import type { Device } from '@/domain/model'
import { useText } from '@/composables/useText'

const props = defineProps<{ devices: Device[] }>()
const { t } = useText()
const ids = computed(() => networked(props.devices).map((d) => d.id).join(', '))
</script>

<template>
  <div v-if="ids" role="alert" class="flex gap-2.5 rounded-xl border border-warn/50 bg-warn/12 p-3 text-sm">
    <Wifi class="mt-0.5 size-4 shrink-0 text-warn" />
    <p>{{ t('find.networked', { ids }) }}</p>
  </div>
</template>

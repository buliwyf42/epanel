<script setup lang="ts">
// says in words what the drawn wires are, and what they are not
import { computed } from 'vue'
import { Cable, X } from '@lucide/vue'
import { CONDUCTORS } from '@/domain/model'
import type { Lead, LeadEnd } from '@/domain/leads'
import { useText } from '@/composables/useText'
import { leadColor } from './leadColors'

const props = defineProps<{ id: string; leads: readonly Lead[]; points: number }>()
const emit = defineEmits<{ hide: [] }>()
const { t } = useText()

const conductors = computed(() => CONDUCTORS.filter((c) => props.leads.some((l) => l.conductor === c && !l.doubt)))
const unnamed = computed(() => props.leads.some((l) => !l.conductor && !l.byHand && !l.doubt))
const byHand = computed(() => props.leads.some((l) => l.byHand && !l.doubt))
const doubts = computed(() => props.leads.filter((l) => l.doubt))
const name = (e: LeadEnd) => (e.terminal ? `${e.device.id}.${e.terminal.id}` : e.device.id)
</script>

<template>
  <section class="no-print mt-3 rounded-xl border bg-card px-4 py-3 text-sm" aria-live="polite">
    <div class="flex items-center gap-2">
      <Cable class="size-4 shrink-0 text-muted-foreground" />
      <span class="min-w-0 flex-1 font-medium">{{ leads.length ? t('panel.leads.title', { id, n: leads.length }) : t('panel.leads.none', { id }) }}</span>
      <button class="-my-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground" @click="emit('hide')"><X class="size-3.5" /> {{ t('panel.leads.hide') }}</button>
    </div>
    <template v-if="leads.length">
      <p class="mt-1 text-xs text-muted-foreground">{{ t('panel.leads.schematic') }}</p>
      <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <li v-for="c in conductors" :key="c" class="flex items-center gap-1.5">
          <!-- the white rim of the drawn wire: L2 is black and would vanish on a dark card -->
          <span class="h-1 w-5 rounded-full ring-1 ring-white" :style="{ background: c === 'PE' ? `repeating-linear-gradient(90deg, ${leadColor(c)} 0 5px, #facc15 5px 10px)` : leadColor(c) }" /> {{ c }}
        </li>
        <li v-if="unnamed" class="flex items-center gap-1.5"><span class="h-1 w-5 rounded-full" :style="{ background: leadColor(undefined) }" /> {{ t('panel.leads.noConductor') }}</li>
        <li v-if="byHand" class="flex items-center gap-1.5"><span class="w-5 border-t-3 border-dashed" :style="{ borderColor: leadColor(undefined) }" /> {{ t('panel.leads.byHand') }}</li>
        <li v-if="doubts.length" class="flex items-center gap-1.5"><span class="w-5 border-t-3 border-dotted border-warn" /> {{ t('panel.leads.unclear') }}</li>
      </ul>
      <ul v-if="doubts.length" class="mt-2 space-y-0.5 text-xs">
        <li v-for="l in doubts" :key="l.key"><span class="font-mono">{{ name(l.from) }} – {{ l.target }}</span>: {{ t(`panel.leads.doubt.${l.doubt}`) }}</li>
      </ul>
    </template>
    <p v-if="points" class="mt-2 text-xs text-muted-foreground">
      <RouterLink :to="{ path: '/plan', query: { device: id } }" class="underline underline-offset-2 hover:text-foreground">{{ t('panel.leads.points', { n: points }) }}</RouterLink>
    </p>
  </section>
</template>

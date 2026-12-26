<!-- 2026-12-26:符合超過 1 萬筆時,說明最便宜的是怎麼找出來的 / 最低價可能不準(規則在 core `price/cheapest.ts`;兩代 TradeListing 共用) -->
<template>
  <div class="listing-cap-note" :class="{ 'is-unsure': state === 'unsure' }" :data-listing-cap="state">{{ t(`ppz.listing.cap_${state}`) }}</div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { CapState } from '@exile-appraiser/core/price/cheapest'

defineProps<{ state: CapState }>()
const { t } = useI18n()
</script>

<style>
.listing-cap-note {
  margin-bottom: 0.4em;
  color: var(--ink-2);
}
.listing-cap-note.is-unsure { color: var(--warn); }
</style>

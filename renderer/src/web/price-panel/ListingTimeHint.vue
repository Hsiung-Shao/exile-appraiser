<!--
  查到 0 筆而且有上架時間限制時的提示(2026-12-13,GitHub issue #111):上架時間選過就會自動記住、之後每件物品都套用,
  使用者忘了自己選過就會以為沒人賣。只負責呈現;「改查任何時間」由兩代 TradeListing 改 `filters.trade.listed` 並寫進記憶,
  交易條件改變後 CheckedItem 原本的 watch 會重新查詢。
-->
<template>
  <div class="listing-time-hint" data-listing-time-hint>
    <span>{{ t('ppz.listing.time_hint', { time: t(`ppz.listing.within.${limit}`) }) }}</span>
    <button type="button" class="btn" data-action="listing-any-time" @click="$emit('clear')">{{ t('ppz.listing.time_hint_clear') }}</button>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { Listed } from './online-filter-memory'

defineProps<{ limit: Listed }>()
defineEmits<{ (e: 'clear'): void }>()
const { t } = useI18n()
</script>

<style>
.listing-time-hint {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5em;
  margin-bottom: 0.4em;
  padding: 0.5em 0.65em;
  border: 1px solid color-mix(in srgb, var(--warn) 45%, transparent);
  border-radius: var(--radius-m, 8px);
  color: var(--ink-1);
}
.listing-time-hint > span { flex: 1 1 12em; }
</style>

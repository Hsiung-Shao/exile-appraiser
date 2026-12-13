<!--
  查到 0 筆而且搜尋範圍被縮小時的提示,只負責呈現;放寬由兩代 TradeListing 改 `filters.trade`,
  交易條件改變後 CheckedItem 原本的 watch 會重新查詢。
  - `limit`(2026-12-13,GitHub issue #111):上架時間選過就會自動記住、之後每件物品都套用,
    使用者忘了自己選過就會以為沒人賣 →「改查任何時間」(寫進記憶)。
  - 沒有 `limit`(GitHub issue #120):預設只查可直接購買的掛單,少見物品常常只有要私訊的賣家 →
    「也查線上賣家」(只影響這一件,不寫進記憶:常態開著會混進不回訊息的掛單)。
-->
<template>
  <div class="listing-time-hint" :data-listing-time-hint="limit ? '' : undefined" :data-listing-instant-hint="limit ? undefined : ''">
    <span>{{ limit ? t('ppz.listing.time_hint', { time: t(`ppz.listing.within.${limit}`) }) : t('ppz.listing.instant_hint') }}</span>
    <button type="button" class="btn" :data-action="limit ? 'listing-any-time' : 'listing-include-online'" @click="$emit('clear')">{{
      t(limit ? 'ppz.listing.time_hint_clear' : 'ppz.listing.instant_hint_clear')
    }}</button>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { Listed } from './online-filter-memory'

defineProps<{ limit?: Listed }>()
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

<!--
  掛單卡上方的提示,只負責呈現(要顯示哪一種見 `listing-hint.ts`);放寬由兩代 TradeListing 改 `filters.trade`,
  交易條件改變後 CheckedItem 原本的 watch 會重新查詢。
  - `time`(2026-12-13,GitHub issue #111):上架時間選過就會自動記住、之後每件物品都套用,
    使用者忘了自己選過就會以為沒人賣 →「改查任何時間」(寫進記憶)。
  - `instant`(GitHub issue #120):預設只查可直接購買的掛單,少見物品常常只有要私訊的賣家 →
    「也查線上賣家」(只影響這一件,不寫進記憶:常態開著會混進不回訊息的掛單)。
  - `exchange` / `fake`(2026-12-24,查價不再查以物易物):官方通貨交易所買賣的物品 → 說明為什麼 0 筆 / 提醒線上賣家的假低價。
-->
<template>
  <div class="listing-time-hint" :data-listing-hint="kind">
    <span>{{ message }}</span>
    <button v-if="kind !== 'fake'" type="button" class="btn" :data-action="kind === 'time' ? 'listing-any-time' : 'listing-include-online'" @click="kind === 'time' ? $emit('any-time') : $emit('include-online')">{{
      t(kind === 'time' ? 'ppz.listing.time_hint_clear' : 'ppz.listing.instant_hint_clear')
    }}</button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ListingHintKind } from './listing-hint'
import type { Listed } from './online-filter-memory'

const props = defineProps<{ kind: ListingHintKind, limit?: Listed | null }>()
defineEmits<{ (e: 'any-time'): void, (e: 'include-online'): void }>()
const { t } = useI18n()
const message = computed(() => {
  switch (props.kind) {
    case 'time': return t('ppz.listing.time_hint', { time: t(`ppz.listing.within.${props.limit}`) })
    case 'exchange': return t('ppz.listing.instant_hint_exchange')
    case 'fake': return t('ppz.listing.online_hint_exchange')
    default: return t('ppz.listing.instant_hint')
  }
})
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

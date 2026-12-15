<!--
  2026-12-15:掛單卡第 2 行「全部 / D/C / D/E / E/C」——只顯示用這兩種通貨標價的掛單(查詢不變,從抓回來的掛單過濾)。
  過濾中多一行「前 N 筆中有 M 筆」+「顯示全部」。兩代 TradeListing 以 `@/web/price-panel/ListingCurrencyPair.vue` 使用。
-->
<template>
  <span class="listing-pair" data-action="listing-currency-pair">
    <mod-seg :options="options" :model-value="modelValue" :aria-label="t('ppz.listing.pair_group')"
      @update:model-value="v => emit('update:modelValue', v as ListingCurrencyPair)" />
    <span v-if="modelValue !== 'all'" class="listing-pair-note" data-listing-pair-note>
      {{ t('ppz.listing.pair_note', { scanned, kept }) }}
      <button type="button" class="listing-pair-clear" @click="emit('update:modelValue', 'all')">{{ t('ppz.listing.pair_clear') }}</button>
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import ModSeg from './ModSeg.vue'
import { LISTING_CURRENCY_PAIRS, type ListingCurrencyPair } from './currency-pair'

defineProps<{ modelValue: ListingCurrencyPair, scanned: number, kept: number }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: ListingCurrencyPair): void }>()
const { t } = useI18n()

const options = computed(() => LISTING_CURRENCY_PAIRS.map(p => ({
  value: p,
  label: t(`ppz.listing.pair_${p}`),
  title: t(`ppz.listing.pair_${p}_title`)
})))
</script>

<style>
.listing-pair {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5em;
}
.listing-pair-note {
  color: var(--ink-2);
}
.listing-pair-clear {
  margin-left: 0.3em;
  color: var(--gold);
  text-decoration: underline;
  cursor: pointer;
}
</style>

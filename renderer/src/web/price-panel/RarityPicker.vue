<!--
  2026-12-25(GitHub issue #210):查價條件「稀有度」選單,取代原本只能看(PoE2)/ 只能開關(PoE1)的「魔法」「普通」膠囊。
  例:手上是魔法碑牌,改選「稀有」看同樣兩條詞綴的稀有碑牌賣多少。預設值不變;換物品照預設,不記住。
-->
<template>
  <label class="rarity-picker" :class="{ active: value !== 'nonunique' }" :title="t('ppz.rarity.title')">
    <select data-action="item-rarity" :aria-label="t('ppz.rarity.title')" :value="value" @change="onChange">
      <option v-for="v of filter.choices" :key="v" :value="v">{{ t(`ppz.rarity.${v}`) }}</option>
    </select>
  </label>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { currentRarity, setRarity, type RarityFilter } from '@exile-appraiser/core/games/rarity-choice'

const props = defineProps<{ filter: RarityFilter }>() // 與其他條件膠囊相同:直接改 filter
const { t } = useI18n()

const value = computed(() => currentRarity(props.filter))

function onChange (e: Event) {
  setRarity(props.filter, (e.target as HTMLSelectElement).value)
}
</script>

<style>
/* 外觀同條件膠囊(FilterBtnLogical .btn) */
.rarity-picker {
  display: flex;
  align-items: center;
  height: 1.85em;
  padding: 0 0.45em;
  border: 1px solid var(--edge-1);
  border-radius: 999px;
  background: var(--surface-1);
  color: var(--ink-2);
}
.rarity-picker:hover {
  border-color: var(--edge-2);
}
.rarity-picker.active {
  border-color: var(--gold-dim);
  background: var(--gold-soft);
  color: var(--ink-0);
}
.rarity-picker select {
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.rarity-picker option {
  background: var(--surface-1);
  color: var(--ink-0);
}
</style>

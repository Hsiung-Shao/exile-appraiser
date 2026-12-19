<!--
  查價面板最上方的匯率列(2026-12-19,使用者要求:最多三組、每組兩種通貨都可選)。點通貨圖示開選擇面板(RatePicker.vue),「+」加一組。
  多個根元素:每一塊直接落在 App.vue 的 `.rate-row` 裡 —— 背景圖模式的可讀性規則套在 .price-main > * > *(補底色 + 左右內距),
  虛線框要落在那一層,否則規則會套到圖示上、圖示被內距擠成破圖。數字只讀 poe.ninja 快照。
-->
<template>
  <div v-for="(r, i) in s.rows.value" :key="i" class="rate-pair border-dashed border border-gray-600 rounded-sm text-gray-400 leading-none" data-divine-rate>
    <span v-if="r.rate && r.rate.left !== '1'">{{ r.rate.left }} <span class="font-sans">×</span></span>
    <button type="button" class="rate-cur" :title="s.t('ppz.rate.change', { name: r.a.name })" :aria-expanded="s.isPicking(i, 'a')" data-action="rate-a" @click="s.toggle(i, 'a')"><img v-if="r.a.icon" :src="r.a.icon" :alt="r.a.name"><span v-else>{{ r.a.name }}</span><i class="fas fa-caret-down" /></button>
    <template v-if="r.rate"><i class="fas fa-arrow-right text-gray-600 px-1 text-xs" /> {{ r.rate.right }} <span class="font-sans">×</span></template>
    <span v-else class="px-1">{{ s.t('ppz.rate.no_price') }}</span>
    <button type="button" class="rate-cur" :title="s.t('ppz.rate.change', { name: r.b.name })" :aria-expanded="s.isPicking(i, 'b')" data-action="rate-b" @click="s.toggle(i, 'b')"><img v-if="r.b.icon" :src="r.b.icon" :alt="r.b.name"><span v-else>{{ r.b.name }}</span><i class="fas fa-caret-down" /></button>
    <button type="button" class="rate-cur" :title="s.t('ppz.rate.swap')" :aria-label="s.t('ppz.rate.swap')" data-action="rate-swap" @click="s.swap(i)"><i class="fas fa-right-left" /></button>
  </div>
  <div v-if="s.canAdd.value" class="rate-pair border-dashed border border-gray-600 rounded-sm text-gray-400 leading-none">
    <button type="button" class="rate-cur" :title="s.t('ppz.rate.add')" :aria-label="s.t('ppz.rate.add')" data-action="rate-add" @click="s.add()"><i class="fas fa-plus" /></button>
  </div>
  <rate-picker v-if="s.picking.value" :state="s" />
</template>

<script setup lang="ts">
import RatePicker from './RatePicker.vue'
import type { RatePairState } from './use-rate-pair'

const { state: s } = defineProps<{ state: RatePairState }>()
</script>

<style>
/* 內距比照拆粉列;按鈕不撐高這一列 */
.rate-pair { display: flex; align-items: center; gap: 0.25em; padding: 0.5rem; }
.rate-cur { display: inline-flex; align-items: center; gap: 0.2em; margin: -0.3rem 0; padding: 0.2rem; border-radius: 4px; }
.rate-cur:hover, .rate-cur[aria-expanded="true"] { background: var(--surface-1-c); color: var(--ink-0); }
.rate-cur img { width: 1.25rem; height: 1.25rem; object-fit: contain; }
.rate-cur .fas { font-size: 0.75em; color: var(--ink-2); }
.rate-cur .fa-plus { min-width: 1rem; height: 1.25rem; line-height: 1.25rem; font-size: 0.85em; text-align: center; }
/* 選擇面板佔整列,排在匯率 / 拆粉下面 */
.rate-row > .rate-pick { order: 9; flex: 1 0 100%; }
</style>

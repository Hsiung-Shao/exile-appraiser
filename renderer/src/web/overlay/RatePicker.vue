<!--
  匯率列的通貨選擇面板(2026-12-19,使用者要求「選擇通貨:選擇通貨」):查價面板最上方與懸浮選單「市況」共用。
  搜尋跨全部類別;沒搜尋時用下拉選類別(預設通貨)。點一列 = 選定並收起。清單 = poe.ninja 快照裡有價格的可堆疊物品。
-->
<template>
  <div v-if="s.picking.value" class="rate-pick" data-rate-picker :data-side="s.picking.value.side" @keydown.esc.stop="s.close()">
    <div class="rate-pick-head">
      <span class="rate-pick-title">{{ s.t(s.picking.value.side === 'a' ? 'ppz.rate.pick_a' : 'ppz.rate.pick_b') }}</span>
      <button type="button" class="rate-pick-btn" data-action="rate-swap" @click="s.swap(s.picking.value.index)">⇄ {{ s.t('ppz.rate.swap') }}</button>
      <button v-if="s.pairs.value.length > 1" type="button" class="rate-pick-btn" data-action="rate-remove" @click="s.remove(s.picking.value.index)">{{ s.t('ppz.rate.remove') }}</button>
      <button v-if="!s.isDefault.value" type="button" class="rate-pick-btn" data-action="rate-reset" @click="s.reset()">{{ s.t('ppz.rate.reset') }}</button>
      <button type="button" class="rate-pick-btn" :aria-label="s.t('ppz.menu.close')" data-action="rate-close" @click="s.close()">✕</button>
    </div>
    <div class="rate-pick-head">
      <input ref="searchEl" v-model="query" type="search" class="input sm rate-pick-search" :placeholder="s.t('ppz.rate.search')" :aria-label="s.t('ppz.rate.search')"
        spellcheck="false" autocomplete="off" data-rate-search>
      <select v-model="group" class="select sm" :disabled="query.trim() !== ''" :aria-label="s.t('ppz.rate.group')" data-rate-group>
        <option v-for="g in groups" :key="g" :value="g">{{ s.groupLabel(g) }}</option>
      </select>
    </div>
    <div class="rate-pick-list">
      <button v-for="r in shown" :key="r.key" type="button" class="rate-pick-row" :class="{ on: r.key === current }" :aria-pressed="r.key === current ? 'true' : 'false'"
        data-rate-option :data-key="r.key" @click="s.pick(r.key)">
        <span class="rate-pick-ic"><img v-if="r.icon" :src="r.icon" alt="" loading="lazy" @error="($event.target as HTMLImageElement).style.visibility = 'hidden'"></span>
        <span class="rate-pick-name">{{ r.name }}</span>
      </button>
      <p v-if="!rows.length" class="rate-pick-note">{{ s.t('ppz.rate.not_found') }}</p>
      <p v-else-if="rows.length > shown.length" class="rate-pick-note">{{ s.t('ppz.rate.more', { n: rows.length - shown.length }) }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, shallowRef, watch } from 'vue'
import { ratePickRows } from './market-rate'
import { trackGroupsOf } from './price-track'
import type { RatePairState } from './use-rate-pair'

const { state: s } = defineProps<{ state: RatePairState }>()
const MAX = 150
const query = shallowRef('')
const group = shallowRef('Currency')
const searchEl = shallowRef<HTMLInputElement | null>(null)

const groups = computed(() => trackGroupsOf(s.game.value, s.allRows.value.filter(r => r.info.kind === 'currency')))
const rows = computed(() => s.picking.value ? ratePickRows(s.allRows.value, s.mains.value, group.value, query.value) : [])
const shown = computed(() => rows.value.slice(0, MAX))
const current = computed(() => s.picking.value ? s.pairs.value[s.picking.value.index]?.[s.picking.value.side] : '')

watch(s.picking, (side) => {
  if (!side) return
  query.value = ''
  group.value = 'Currency'
  void nextTick(() => searchEl.value?.focus?.())
}, { immediate: true })
</script>

<style>
.rate-pick {
  display: flex;
  flex-direction: column;
  gap: 0.4em;
  min-width: 0;
  padding: 0.55em;
  border: 1px solid var(--edge-1);
  border-radius: 6px;
  color: var(--ink-1);
  font-size: var(--fs-sm);
}
.rate-pick-head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.2em 0.3em; min-width: 0; }
.rate-pick-head:has(.rate-pick-search) { flex-wrap: nowrap; }
.rate-pick-title { flex: 1 0 auto; color: var(--ink-2); }
.rate-pick-search { flex: 1; min-width: 0; }
.rate-pick-head .select { max-width: 45%; }
.rate-pick-btn { white-space: nowrap; padding: 0.1em 0.45em; border-radius: 4px; color: var(--ink-2); }
.rate-pick-btn:hover { color: var(--ink-0); background: var(--surface-2); }
.rate-pick-list { max-height: 17em; overflow-y: auto; }
.rate-pick-row { display: flex; align-items: center; gap: 0.5em; width: 100%; min-width: 0; padding: 0.25em 0.4em; border-radius: 4px; text-align: left; }
.rate-pick-row:hover, .rate-pick-row:focus-visible { background: var(--surface-2); }
.rate-pick-row.on { color: var(--gold); }
.rate-pick-ic { flex: none; width: 1.5em; height: 1.5em; }
.rate-pick-ic img { width: 100%; height: 100%; object-fit: contain; }
.rate-pick-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rate-pick-note { padding: 0.3em 0.4em; color: var(--ink-2); }
</style>

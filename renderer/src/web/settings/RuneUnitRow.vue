<!--
  設定 › 自動辨識 › 符文塑形:徽章價格換算成哪一種通貨(`runeshapePriceUnit`)。
  清單 = 自動 + 主要三種 + poe.ninja 快照「通貨」類依價格;快照沒載好時仍列出已選的那一種。
-->
<template>
  <div class="srow">
    <span class="k">{{ t('ppz.runeshape.price_unit') }} <help-tip id="rune-price-unit" :text="t('ppz.runeshape.price_unit_hint')" /></span>
    <div class="ctl">
      <select v-model="config.runeshapePriceUnit" class="select sm rune-unit" :disabled="config.realm === 'tw'" data-setting="runeshape-price-unit">
        <option value="auto">{{ t('ppz.runeshape.price_unit_auto') }}</option>
        <option v-for="m in mains" :key="m.key" :value="m.key">{{ m.name }}</option>
        <optgroup v-if="others.length" :label="t('ppz.runeshape.price_unit_other')">
          <option v-for="r in others" :key="r.key" :value="r.key">{{ r.name }}</option>
        </optgroup>
      </select>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { CHAOS_KEY, DIVINE_KEY, EXALTED_KEY, MAIN_KEYS, ratePickRows } from '@/web/overlay/market-rate'
import { trackRowOf } from '@/web/overlay/price-track'
import { RUNE_UNIT_AUTO } from '@/web/overlay/rune-unit'
import { usePriceTrack } from '@/web/overlay/use-price-track'
import HelpTip from './HelpTip.vue'

const { t, config, allRows, snap, lookup, tag } = usePriceTrack()
const mains = computed(() => [
  { key: EXALTED_KEY, name: t('ppz.menu.cur_exa') },
  { key: DIVINE_KEY, name: t('ppz.menu.cur_divine') },
  { key: CHAOS_KEY, name: t('ppz.menu.cur_chaos') }
])
const others = computed(() => {
  void tag.value
  const list = ratePickRows(allRows.value, [], 'Currency', '').map(r => ({ key: r.key, name: r.name }))
  const cur = config.runeshapePriceUnit
  if (cur !== RUNE_UNIT_AUTO && !MAIN_KEYS.includes(cur) && !list.some(r => r.key === cur)) {
    list.unshift({ key: cur, name: trackRowOf(snap.value?.prices, cur, lookup.value)?.name ?? cur.slice('currency|'.length) })
  }
  return list
})
</script>

<style>
.settings-panel .rune-unit { max-width: 16em; }
</style>

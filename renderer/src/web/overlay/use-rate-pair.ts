/**
 * 匯率列「通貨 A : 通貨 B」的共用狀態(2026-12-19):查價面板最上方與懸浮選單「市況」用同一組設定 `ratePair`(兩代各一組)。
 * 只讀 poe.ninja 快照,不觸發上網。
 */
import { computed, shallowRef } from 'vue'
import type { CurrencyIconKey } from '@/web/price-panel/currency-icon'
import { CHAOS_KEY, DIVINE_KEY, EXALTED_KEY, MAIN_KEYS, defaultRatePair, marketRateOf, pickRate, type RateSide } from './market-rate'
import { trackRowOf, type TrackRow } from './price-track'
import { usePriceTrack } from './use-price-track'

/** 主要通貨用 i18n 名稱與內附圖示:物品資料還沒載好也畫得出來 */
const MAIN: Record<string, { name: string, icon: CurrencyIconKey }> = {
  [DIVINE_KEY]: { name: 'ppz.menu.cur_divine', icon: 'divine' },
  [EXALTED_KEY]: { name: 'ppz.menu.cur_exa', icon: 'exa' },
  [CHAOS_KEY]: { name: 'ppz.menu.cur_chaos', icon: 'chaos' }
}

export function useRatePair () {
  const { t, config, game, snap, allRows, lookup, groupLabel, currencyIcon } = usePriceTrack()
  const pair = computed(() => config.ratePair[game.value])
  const rate = computed(() => marketRateOf(snap.value, snap.value, pair.value))
  /** 正在選哪一邊(null = 選擇面板收起) */
  const picking = shallowRef<RateSide | null>(null)

  function rowOf (key: string): TrackRow {
    const m = MAIN[key]
    const r = trackRowOf(snap.value?.prices, key, m ? () => undefined : lookup.value)!
    return m ? { ...r, name: t(m.name), icon: currencyIcon(game.value, m.icon) } : r
  }
  const a = computed(() => rowOf(pair.value.a))
  const b = computed(() => rowOf(pair.value.b))
  const mains = computed(() => MAIN_KEYS.map(rowOf))
  const isDefault = computed(() => {
    const d = defaultRatePair()[game.value]
    return pair.value.a === d.a && pair.value.b === d.b
  })

  function toggle (side: RateSide) { picking.value = picking.value === side ? null : side }
  function set (a: string, b: string) {
    config.ratePair[game.value] = { a, b }
    console.log(`[rate] 匯率列 → ${a} : ${b}`)
  }
  function pick (key: string) {
    if (!picking.value) return
    const p = pickRate(pair.value, picking.value, key)
    set(p.a, p.b)
    picking.value = null
  }
  function swap () { set(pair.value.b, pair.value.a) }
  function reset () {
    const d = defaultRatePair()[game.value]
    set(d.a, d.b)
    picking.value = null
  }

  return { t, game, snap, pair, rate, picking, a, b, mains, allRows, isDefault, groupLabel, toggle, pick, swap, reset }
}

export type RatePairState = ReturnType<typeof useRatePair>

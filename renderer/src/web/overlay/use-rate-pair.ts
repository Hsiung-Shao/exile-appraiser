/**
 * 匯率列「通貨 A : 通貨 B」的共用狀態(2026-12-19):查價面板最上方、懸浮選單「市況」、設定 › 查價用同一份設定(最多三組) `ratePairs`(兩代各一份)。
 * 只讀 poe.ninja 快照,不觸發上網。
 */
import { computed, shallowRef, watch } from 'vue'
import type { CurrencyIconKey } from '@/web/price-panel/currency-icon'
import { CHAOS_KEY, DIVINE_KEY, EXALTED_KEY, MAIN_KEYS, RATE_PAIR_MAX, defaultPairOf, marketRateOf, nextRatePair, pickRate, type RatePair, type RateSide } from './market-rate'
import { trackRowOf, type TrackRow } from './price-track'
import { usePriceTrack } from './use-price-track'

/** 主要通貨用 i18n 名稱與內附圖示:物品資料還沒載好也畫得出來 */
const MAIN: Record<string, { name: string, icon: CurrencyIconKey }> = {
  [DIVINE_KEY]: { name: 'ppz.menu.cur_divine', icon: 'divine' },
  [EXALTED_KEY]: { name: 'ppz.menu.cur_exa', icon: 'exa' },
  [CHAOS_KEY]: { name: 'ppz.menu.cur_chaos', icon: 'chaos' }
}

export function useRatePairs () {
  const { t, config, game, snap, allRows, lookup, tag, groupLabel, currencyIcon } = usePriceTrack()
  const pairs = computed(() => config.ratePairs[game.value])
  /** 正在選哪一組的哪一邊(null = 選擇面板收起) */
  const picking = shallowRef<{ index: number, side: RateSide } | null>(null)

  function rowOf (key: string): TrackRow {
    void tag.value // 換客戶端語言 / 資料載好時重查名稱
    const m = MAIN[key]
    const r = trackRowOf(snap.value?.prices, key, m ? () => undefined : lookup.value)!
    return m ? { ...r, name: t(m.name), icon: currencyIcon(game.value, m.icon) } : r
  }
  const rows = computed(() => pairs.value.map(p => ({ a: rowOf(p.a), b: rowOf(p.b), rate: marketRateOf(snap.value, snap.value, p) })))
  const mains = computed(() => MAIN_KEYS.map(rowOf))
  const isDefault = computed(() => {
    const d = defaultPairOf(game.value)
    return pairs.value.length === 1 && pairs.value[0].a === d.a && pairs.value[0].b === d.b
  })
  const canAdd = computed(() => pairs.value.length < RATE_PAIR_MAX)

  function isPicking (index: number, side: RateSide) { return picking.value?.index === index && picking.value.side === side }
  // 別處(設定頁 / 瀏覽器設定頁)增減了組 → 第幾組可能已經不是原來那一組
  watch(() => pairs.value.length, close)
  function close () { picking.value = null }
  function toggle (index: number, side: RateSide) { picking.value = isPicking(index, side) ? null : { index, side } }
  function save (list: RatePair[]) {
    config.ratePairs[game.value] = list
    console.log(`[rate] 匯率列 → ${list.map(p => `${p.a} : ${p.b}`).join('、')}`)
  }
  function setAt (index: number, p: RatePair) { save(pairs.value.map((x, i) => i === index ? p : x)) }
  function pick (key: string) {
    const p = picking.value
    if (!p || !pairs.value[p.index]) return
    setAt(p.index, pickRate(pairs.value[p.index], p.side, key))
    close()
  }
  function swap (index: number) {
    const p = pairs.value[index]
    if (p) setAt(index, { a: p.b, b: p.a })
  }
  function add () {
    if (canAdd.value) save([...pairs.value, nextRatePair(pairs.value, game.value)])
  }
  function remove (index: number) {
    if (pairs.value.length > 1) save(pairs.value.filter((_, i) => i !== index))
    close()
  }
  function reset () { save([defaultPairOf(game.value)]); close() }

  return { t, game, snap, pairs, rows, picking, mains, allRows, isDefault, canAdd, groupLabel, isPicking, close, toggle, pick, swap, add, remove, reset }
}

export type RatePairState = ReturnType<typeof useRatePairs>

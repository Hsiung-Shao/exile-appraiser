/**
 * 物價追蹤共用狀態(2026-12-02 自 FloatMenuPriceTrack.vue 抽出):懸浮選單與設定 › 物價追蹤兩處用同一份。
 * 只讀 poe.ninja 快照(與市況列相同);只有 `refresh()` 會 `queuePricesFetch`。聯盟 = 全域設定的聯盟(快照目標 `ninja.target`)。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { NinjaGame, NinjaSnapshot } from '@exile-appraiser/core/ninja'
import { CLIENT_STRINGS, ITEM_BY_REF } from '@/assets/data'
import { itemByRef as poe2ItemByRef } from '@poe2-entry'
import { AppConfig } from '@/web/Config'
import { Host } from '@/web/background/IPC'
import { usePoeninja } from '@/web/background/Prices'
import { dataLanguage, loadedGame } from '@/web/games/active'
import { currencyIcon, type CurrencyIconKey } from '@/web/price-panel/currency-icon'
import { fmtAmount } from '@/web/price-panel/price-hero'
import { quickRunning } from '@/web/regex/quick'
import { quickNoticeKey, type QuickOutcome } from '@/web/regex/quick-geom'
import {
  trackAmount, trackRowOf, trackRowsOf, trackTrendIn, unitFor,
  TRACK_UNITS, type TrackCurrency, type TrackLookup, type TrackRow, type TrackTrend, type TrackUnit
} from './price-track'

export const UNIT_ICON: Record<Exclude<TrackUnit, 'auto'>, CurrencyIconKey> = { chaos: 'chaos', div: 'divine', exalted: 'exa' }
const AUTO_ICON: Record<string, CurrencyIconKey> = { chaos: 'chaos', div: 'divine', exalted: 'exa' }

export function usePriceTrack () {
  const { t, te } = useI18n()
  const config = AppConfig()
  const ninja = usePoeninja()

  const game = computed<NinjaGame>(() => config.game)
  const track = computed(() => config.priceTrack)
  const enabled = computed(() => config.priceTrack.enabled)
  const entries = computed(() => config.priceTrack[game.value])
  const pinned = computed(() => new Set(entries.value.map(e => e.key)))
  const units = computed(() => TRACK_UNITS[game.value])
  const unit = computed(() => unitFor(game.value, track.value.unit))

  /** 與 findPriceByQuery 同條件:快照必須是目前目標(遊戲 + 全域聯盟) */
  const snap = computed(() => {
    const s = ninja.snapshot.value as NinjaSnapshot | null
    const tg = ninja.target.value
    return s && tg && s.game === tg.game && s.league === tg.league ? s : null
  })
  const loading = computed(() => ninja.isLoading.value)

  const lookup = computed<TrackLookup>(() => loadedGame.value === 'poe2'
    ? poe2ItemByRef
    : (ns, name) => {
        const b = ITEM_BY_REF(ns as 'ITEM', name)?.[0]
        return b ? { name: b.name, icon: b.icon } : undefined
      })
  const tag = computed(() => `${loadedGame.value}|${dataLanguage.value ?? config.language}`)
  /** PoE1 穢生傳奇的客戶端語言前綴:取自目前資料集 client_strings `FOULBORN_NAME`(`/^穢生 (.*)$/`) */
  const foulborn = computed(() => {
    void tag.value
    const src = loadedGame.value === 'poe1' ? (CLIENT_STRINGS as { FOULBORN_NAME?: RegExp } | undefined)?.FOULBORN_NAME?.source : undefined
    return (src && /^\^(.+)\(\.\*\)\$$/.exec(src)?.[1]) || 'Foulborn '
  })
  /** 全部有價格的列(computed 惰性;price-track.ts 模組層級快取) */
  const allRows = computed(() => trackRowsOf(snap.value, lookup.value, tag.value, foulborn.value))
  const pinnedRows = computed<TrackRow[]>(() => {
    void tag.value
    const prices = snap.value?.prices
    return entries.value.map(e => trackRowOf(prices, e.key, lookup.value, foulborn.value)).filter((r): r is TrackRow => r != null)
  })

  const ageText = computed(() => {
    const at = ninja.lastFetchedAt.value
    if (!at) return ''
    const min = Math.floor((Date.now() - at) / 60_000)
    if (min < 1) return t('ppz.track.updated_now')
    if (min < 120) return t('ppz.track.updated_min', { n: min })
    return t('ppz.track.updated_hour', { n: Math.floor(min / 60) })
  })

  function groupLabel (g: string): string {
    const k = `ppz.track.cat.${g}`
    return te(k) ? t(k) : g
  }
  function variantOf (r: TrackRow): string {
    const i = r.info
    const parts: string[] = []
    if (i.gem) {
      parts.push(t('ppz.track.gem_variant', { level: i.gem.level, quality: i.gem.quality }))
      if (i.gem.corrupted) parts.push(t('ppz.track.corrupted'))
    }
    if (r.baseName) parts.push(r.baseName)
    if (i.links6) parts.push('6L')
    if (i.tier) parts.push(`T${i.tier}`)
    return parts.join(' · ')
  }
  /** 同市況列(FloatMenu.vue `changeText`):一律一位小數 */
  function changeText (n: number): string {
    return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`
  }
  function priceOf (chaos: number): { text: string, icon: string, cur: TrackCurrency } | null {
    if (!(chaos > 0)) return null
    const u = unit.value
    if (u !== 'auto') {
      const a = trackAmount(chaos, u, { divineRate: ninja.xchgRate.value, exaltedRate: ninja.exaltedRate.value })
      if (a != null) return { text: fmtAmount(a, u), icon: currencyIcon(game.value, UNIT_ICON[u]), cur: u }
    }
    const v = ninja.autoCurrency(chaos)
    return { text: fmtAmount(v.min, v.currency), icon: currencyIcon(game.value, AUTO_ICON[v.currency] ?? 'chaos'), cur: v.currency }
  }
  /** 走勢跟著這一列實際顯示的單位換算(`trackTrendIn`) */
  function trendIn (r: TrackRow): TrackTrend {
    const base: TrackCurrency = game.value === 'poe2' ? 'div' : 'chaos'
    return trackTrendIn(game.value, snap.value?.prices, r.key, priceOf(r.chaos)?.cur ?? base)
  }

  function refresh () {
    console.log('[track] 物價追蹤:手動更新 poe.ninja 價格')
    ninja.queuePricesFetch()
  }

  /** 名稱(客戶端語言)貼進倉庫搜尋;同正則書籤一次一個、不能貼就只複製。回傳提示文字('' = 已貼上) */
  async function stashSearch (r: TrackRow): Promise<{ pasted: boolean, notice: string }> {
    if (quickRunning.value) return { pasted: false, notice: '' }
    quickRunning.value = true
    let o: QuickOutcome
    try {
      const res = Host.canRegexPaste ? await Host.regexPaste({ text: r.name, name: `物價追蹤 ${r.key}`, source: 'menu' }) : null
      if (res) {
        o = res.pasted ? { pasted: true, copied: true } : { pasted: false, copied: res.copied, reason: res.reason }
      } else {
        let copied = false
        try { await navigator.clipboard.writeText(r.name); copied = true } catch (e) { console.warn('[track] 物價追蹤複製失敗', e) }
        o = { pasted: false, copied, reason: copied ? 'preview' : 'copy-failed' }
      }
    } catch (e) {
      console.error('[track] 物價追蹤倉庫搜尋失敗', e)
      o = { pasted: false, copied: false, reason: 'copy-failed' }
    } finally {
      quickRunning.value = false
    }
    if (o.pasted) return { pasted: true, notice: '' }
    const key = quickNoticeKey(o)
    return { pasted: false, notice: key ? t(key) : '' }
  }

  return {
    lookup, tag, t, config, ninja, game, track, enabled, entries, pinned, units, unit, snap, loading, allRows, pinnedRows, ageText,
    running: quickRunning, groupLabel, variantOf, changeText, priceOf, trendIn, refresh, stashSearch, currencyIcon
  }
}

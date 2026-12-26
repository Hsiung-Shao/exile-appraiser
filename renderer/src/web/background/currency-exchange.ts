/**
 * 官方通貨交易所的每小時成交彙總(2026-12-19,使用者要求;規則在 core `exchange/`)。
 * 查價面板的 `CurrencyPrices.vue` 與符文塑形徽章(2026-12-20,`overlay/rune-price.ts`)共用。
 * - 國際服與台服各抓自己的網域(2026-12-24 補台服);只在查到交易所物品時才抓,同一小時只抓一次(存在記憶體;壓縮後約 0.2 MB)。
 * - 沒有計時器:下次查價時若已換到新的一小時才重抓。畫面上的時段一律取自資料本身,不是現在時間。
 * - 整點剛過時新資料可能還沒出來(404,而且 404 也標成可快取一年)→ 一律繞過 HTTP 快取,還沒有就先用再前一小時,`CX_RETRY_MS` 後的下一次查價再試。
 */
import { computed, readonly, shallowRef } from 'vue'
import { createGlobalState } from '@vueuse/core'
import { CX_HOUR_MS, cxUrl, lastClosedHour, parseCxHour, type CxGame, type CxHour } from '@exile-appraiser/core/exchange'
import type { Realm } from '@exile-appraiser/core/realm'
import { AppConfig } from '@/web/Config'
import { Host } from './IPC'
import { useLeagues } from './Leagues'

/** 失敗 / 新資料還沒出來時多久後再試 */
export const CX_RETRY_MS = 2 * 60 * 1000
/** 最多往前找幾個小時 */
const MAX_BACK = 3

export const useCurrencyExchange = createGlobalState(() => {
  const leagues = useLeagues()
  /** key = 區服 + 遊戲 + 聯盟(兩代都有 Standard,不能只比聯盟名) */
  const loaded = shallowRef<{ key: string, hour: CxHour } | null>(null)
  const ids = shallowRef<{ game: CxGame, map: Record<string, string[]> } | null>(null)
  const failed = shallowRef(false)
  let triedKey = ''
  let retryAt = 0
  let running = ''

  const target = computed(() => {
    const { realm, game } = AppConfig()
    const league = leagues.selected.value?.id
    return league ? { realm, game, league, key: `${realm}|${game}|${league}` } : null
  })

  /** 這個物品在交易所清單裡的 Id;不能在交易所買賣 → undefined */
  function idsOf (refName: string): string[] | undefined {
    const t = target.value
    if (!t || ids.value?.game !== t.game) return undefined
    return Object.hasOwn(ids.value.map, refName) ? ids.value.map[refName] : undefined
  }

  const hour = computed(() => loaded.value && loaded.value.key === target.value?.key ? loaded.value.hour : null)

  async function fetchHour (realm: Realm, game: CxGame, league: string, start: number): Promise<CxHour | null> {
    const res = await Host.proxy(cxUrl(realm, game, start), { headers: { 'Cache-Control': 'no-cache' } })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const parsed = parseCxHour(await res.json(), start, league)
    if (!parsed) throw new Error('回應格式不對')
    return parsed
  }

  /** 查到物品時呼叫:需要才抓。不拋錯,結果看 `hour` / `failed` */
  async function request (refName: string): Promise<void> {
    const t = target.value
    if (!t) return
    if (ids.value?.game !== t.game) {
      try {
        const res = await fetch(`./data/${t.game}/exchange-ids.json`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const map = (await res.json()).ids
        if (target.value?.key !== t.key) return
        ids.value = { game: t.game, map }
      } catch (e) {
        failed.value = true
        console.warn(`[cx] 讀交易所物品清單失敗:${(e as Error).message}`)
        return
      }
    }
    if (!idsOf(refName) || running === t.key) return

    const newest = lastClosedHour(Date.now())
    // 隔了好幾小時才又查:舊資料不再顯示(讀取中 / 失敗時也不會冒出昨天的價格)
    if (hour.value && hour.value.start < newest - (MAX_BACK - 1) * CX_HOUR_MS) loaded.value = null
    if (hour.value?.start === newest || (triedKey === t.key && Date.now() < retryAt)) return
    if (triedKey !== t.key) failed.value = false
    triedKey = t.key
    running = t.key
    try {
      for (let back = 0; back < MAX_BACK; back++) {
        const start = newest - back * CX_HOUR_MS
        if (hour.value?.start === start) break
        const got = await fetchHour(t.realm, t.game, t.league, start)
        if (target.value?.key !== t.key) return
        if (!got) continue
        loaded.value = { key: t.key, hour: got }
        failed.value = false
        console.log(`[cx] ${t.realm} ${t.game} ${t.league} ${new Date(start).toISOString()} 起 1 小時:${got.markets.length} 個市場`)
        break
      }
      if (!hour.value) failed.value = true
    } catch (e) {
      if (target.value?.key !== t.key) return
      // 手上有較舊的一小時就照舊顯示(時段寫在畫面上)
      failed.value = hour.value == null
      console.warn(`[cx] 抓通貨交易所資料失敗:${(e as Error).message}`)
    } finally {
      if (running === t.key) {
        running = ''
        // 途中換了聯盟 = 結果沒用上,換回來要能立刻重抓
        if (target.value?.key === t.key) retryAt = Date.now() + CX_RETRY_MS
        else triedKey = ''
      }
    }
  }

  return {
    /** 目前聯盟的資料(換聯盟 / 遊戲後不給舊的) */
    hour,
    failed: readonly(failed),
    target,
    idsOf,
    request
  }
})

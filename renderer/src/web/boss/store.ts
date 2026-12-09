/**
 * 王戰收益(2026-12-09,移植 PobTools `boss_profit_ui.cpp`)的狀態:資料檔、手動修改、篩選與排序。
 * - 資料:`data/poe1/boss/boss_drops_poe1.json`(PobTools 隨附資料,掉率為社群統計)+ 物品繁中名
 *   (`data/poe1/cmn-Hant/items.ndjson` 為主、`boss_items_zh.json` 補缺,`core/src/boss/names.ts`)。
 * - 價格:`usePoeninja()` 的快照(app 選的聯盟;PobTools 面板自己選聯盟,這裡沿用全域聯盟 = 與拆粉排行相同)。
 * - 手動掉率 / 單價 / 擊殺耗時 / 排序:`userData/boss_profit_ui.json`(IPC `boss-profit-ui-load/save`)。
 * 計算與排序全在 `@exile-appraiser/core/boss`(有 vitest)。
 */
import { computed, reactive, shallowRef } from 'vue'
import {
  bossBaseNames, bossVariantId, bossVariantKind, buildBossZhNames, computeBossVariant, emptyBossOverrides,
  loadBossDb, parseBossOverrides, resetBossVariantOverrides, serializeBossOverrides, sortBossRows,
  type Boss, type BossDb, type BossOverrides, type BossResult, type BossVariant, type BossVariantKind
} from '@exile-appraiser/core/boss'
import { Host } from '@/web/background/IPC'
import { usePoeninja } from '@/web/background/Prices'

type Phase = 'idle' | 'loading' | 'ready' | 'error'

export interface BossRow {
  idx: number
  boss: Boss
  variant: BossVariant
  vid: string
  kind: BossVariantKind
  r: BossResult
}

/** 擊殺耗時上限(分鐘)與單價上限(chaos;同 PobTools kMaxMinutes / kMaxPrice) */
export const BOSS_MAX_MINUTES = 1440
export const BOSS_MAX_PRICE = 1e9

const phase = shallowRef<Phase>('idle')
const loadError = shallowRef('')
const db = shallowRef<BossDb | null>(null)
const zhNames = shallowRef<ReadonlyMap<string, string>>(new Map())
const ov = reactive<BossOverrides>(emptyBossOverrides())
const saveError = shallowRef('')
/** 0 全部 / 1 普通 / 2 Uber */
const kindFilter = shallowRef(0)
/** 0 不限 / 1 有門票 / 2 無門票 */
const ticketFilter = shallowRef(0)
const search = shallowRef('')
const selected = shallowRef(0)
/** 右側 0 掉落 / 1 門票 */
const detailPage = shallowRef<0 | 1>(0)
/** 0 收益 / 1 說明 */
const page = shallowRef<0 | 1>(0)
let lastSavedText = ''
let stateLoaded = false

async function fetchText (url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return await res.text()
}

let loading: Promise<void> | null = null
export function loadBoss (force = false): Promise<void> {
  if (loading && !force) return loading
  if (phase.value === 'ready' && !force) return Promise.resolve()
  phase.value = 'loading'
  loadError.value = ''
  loading = (async () => {
    try {
      const [drops, extra, items] = await Promise.all([
        fetchText('./data/poe1/boss/boss_drops_poe1.json'),
        fetchText('./data/poe1/boss/boss_items_zh.json'),
        fetchText('./data/poe1/cmn-Hant/items.ndjson')
      ])
      const res = loadBossDb(drops)
      if (!res.ok) throw new Error(res.err)
      db.value = res.db
      let extraMap: Record<string, string> = {}
      try { extraMap = JSON.parse(extra) } catch {}
      zhNames.value = buildBossZhNames(items, extraMap, bossBaseNames(res.db))
      if (!stateLoaded) {
        let text: string | null = null
        try { text = await Host.bossProfitUiLoad() } catch (e) { console.warn('[boss] 讀取手動修改失敗', e) }
        const parsed = (text ? parseBossOverrides(text) : null) ?? emptyBossOverrides()
        Object.assign(ov, parsed)
        lastSavedText = serializeBossOverrides(ov)
        stateLoaded = true
      }
      phase.value = 'ready'
      console.log(`[boss] 載入 ${res.db.bosses.length} 隻王、物品繁中名 ${zhNames.value.size} 筆`)
    } catch (e) {
      loadError.value = e instanceof Error ? e.message : String(e)
      phase.value = 'error'
      console.error('[boss] 載入失敗', e)
    } finally {
      loading = null
    }
  })()
  return loading
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
/** 手動修改改了 → 短暫合併後存檔(內容相同不寫) */
export function saveBossSoon (delay = 250): void {
  if (!stateLoaded) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const text = serializeBossOverrides(ov)
    if (text === lastSavedText) return
    Host.bossProfitUiSave(text).then(() => {
      lastSavedText = text
      saveError.value = ''
    }, (e: unknown) => {
      saveError.value = e instanceof Error ? e.message : String(e)
      console.error('[boss] 手動修改存檔失敗', e)
    })
  }, delay)
}

export function useBossStore () {
  const ninja = usePoeninja()

  /** 每個變體一列(順序 = 資料檔) */
  const rows = computed<BossRow[]>(() => {
    const d = db.value
    if (!d) return []
    const snap = ninja.snapshot.value
    const lookup = snap
      ? (k: string) => {
          const e = snap.prices[k]
          return e ? { chaos: e.c, lowConfidence: e.lc } : null
        }
      : null
    // 複製一份平的:core 用 hasOwnProperty 判斷手動值,Vue 不追蹤它;展開會走 ownKeys → 新增 / 刪除鍵都會重算
    const o: BossOverrides = { price: { ...ov.price }, rate: { ...ov.rate }, killSeconds: { ...ov.killSeconds }, sort: [] }
    const out: BossRow[] = []
    for (const b of d.bosses) {
      for (const v of b.variants) {
        out.push({ idx: out.length, boss: b, variant: v, vid: bossVariantId(b, v), kind: bossVariantKind(b, v), r: computeBossVariant(b, v, lookup, o) })
      }
    }
    return out
  })

  return {
    phase,
    loadError,
    saveError,
    db,
    zhNames,
    ov,
    rows,
    kindFilter,
    ticketFilter,
    search,
    selected,
    detailPage,
    page,
    load: loadBoss,
    saveSoon: saveBossSoon,
    sortRows: (list: BossRow[], nameOf: (r: BossRow) => string) => sortBossRows(list, ov.sort, nameOf, r => r.r),
    resetVariant (row: BossRow) {
      resetBossVariantOverrides(ov, row.boss, row.variant)
      saveBossSoon()
    }
  }
}

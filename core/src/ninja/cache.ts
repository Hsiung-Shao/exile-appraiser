/**
 * poe.ninja 價格表快照與快取介面。
 *
 * 快照只存查價要用的欄位(chaos、數量、低信心、detailsId、類別;第 24 步起加 7 天走勢、每小時成交量、成交量最大的對手通貨),
 * 不存圖示(體積)。
 * 儲存位置由呼叫端決定:
 * - Electron:main 的 IPC `ninja-cache-load/save` → `userData/cache/ninja/<game>_<league>.json`(tmp + rename;
 *   啟動時清掉 30 天以上沒動過的檔,同 PobTools `PruneNinjaCache`);
 * - 純瀏覽器 / 測試:`createMemoryNinjaCache()`。
 *
 * `schema` 要完全相符才採用:改了涵蓋範圍或單位時把數字 +1,舊快取一次全部失效
 * (否則 15 分鐘 TTL 會繼續供應修正前的價格表)。
 */
import type { NinjaFetchResult, NinjaGame } from './client'

/**
 * 1 = 初版;2 = WP-R2 多存 `exaltedRate`(PoE2 以崇高石計價);
 * 3 = 第 24 步每列多存走勢 `s` / `sc`、成交量 `v`、`mv`(查價面板「通貨價格區」);
 * 4 = 2026-11-18 PoE1 多抓 `Thread`(3.30 綢帶,倉庫疊層綢帶子頁);
 * 5 = 2027-01-02 PoE2 多抓 `Forgemarks`(熔爐標記與鮮血標記)。
 * 舊 schema 的快照一律丟棄重抓(`parseSnapshot` 回 null)。
 */
export const NINJA_SNAPSHOT_SCHEMA = 5
export const NINJA_CACHE_TTL_MS = 15 * 60 * 1000
export const NINJA_CACHE_PRUNE_DAYS = 30

export interface NinjaSnapshotEntry {
  /** chaos 價 */
  c: number
  /** 數量(count / listingCount;exchange 為 0) */
  n: number
  /** 低信心 */
  lc: boolean
  /** ninja detailsId(詳細頁網址最後一段) */
  id?: string
  /** 來源類別(ninja 請求參數,如 `UniqueArmour`) */
  t: string
  /** 第 24 步(schema 3):7 天走勢(每天相對 7 天前的漲跌 %,poe.ninja 原值;全是 null 時省略) */
  s?: ReadonlyArray<number | null>
  /** 第 24 步:走勢 totalChange(%) */
  sc?: number
  /** 第 24 步:每小時成交量(chaos 單位;只有 exchange 類) */
  v?: number
  /** 第 24 步:成交量最大的對手通貨 id(`divine` / `chaos` / `exalted`…;只有 exchange 類) */
  mv?: string
}

/** 成交量換成 chaos 後的小數雜訊:留 3 位小數就夠(顯示最多 1 位) */
function round3 (n: number): number {
  return Math.round(n * 1000) / 1000
}

export interface NinjaSnapshot {
  schema: typeof NINJA_SNAPSHOT_SCHEMA
  game: NinjaGame
  league: string
  /** ms since epoch */
  fetchedAt: number
  /** 1 divine = 幾 chaos;取不到為 null */
  divineRate: number | null
  /** WP-R2(schema 2):1 exalted = 幾 chaos;取不到(含 PoE1)為 null */
  exaltedRate: number | null
  prices: Record<string, NinjaSnapshotEntry>
}

export interface NinjaCache {
  load: (game: NinjaGame, league: string) => Promise<NinjaSnapshot | null>
  save: (game: NinjaGame, league: string, snapshot: NinjaSnapshot) => Promise<void>
}

export function toSnapshot (result: NinjaFetchResult): NinjaSnapshot {
  const prices: Record<string, NinjaSnapshotEntry> = {}
  for (const [key, line] of result.prices) {
    const e: NinjaSnapshotEntry = { c: line.chaos, n: line.count, lc: line.lowConfidence, t: line.type }
    if (line.detailsId) e.id = line.detailsId
    if (line.sparkline?.some(v => v != null)) e.s = line.sparkline
    if (line.sparklineChange !== undefined) e.sc = line.sparklineChange
    if (line.volumeChaos !== undefined) e.v = round3(line.volumeChaos)
    if (line.maxVolumeCurrency) e.mv = line.maxVolumeCurrency
    prices[key] = e
  }
  return {
    schema: NINJA_SNAPSHOT_SCHEMA,
    game: result.game,
    league: result.league,
    fetchedAt: result.fetchedAt,
    divineRate: result.divineRate ?? null,
    exaltedRate: result.exaltedRate ?? null,
    prices
  }
}

export function isFresh (snapshot: Pick<NinjaSnapshot, 'fetchedAt'> | null | undefined, ttlMs = NINJA_CACHE_TTL_MS, now = Date.now()): boolean {
  if (!snapshot) return false
  const age = now - snapshot.fetchedAt
  return age >= 0 && age < ttlMs
}

/** 解析快取檔內容;schema / game / league 任一不符或格式壞掉 → null。 */
export function parseSnapshot (text: string | null | undefined, game: NinjaGame, league: string): NinjaSnapshot | null {
  if (!text) return null
  try {
    const doc = JSON.parse(text) as Partial<NinjaSnapshot>
    if (doc == null || typeof doc !== 'object') return null
    if (doc.schema !== NINJA_SNAPSHOT_SCHEMA || doc.game !== game || doc.league !== league) return null
    if (typeof doc.fetchedAt !== 'number' || doc.prices == null || typeof doc.prices !== 'object') return null
    const divineRate = typeof doc.divineRate === 'number' && doc.divineRate > 0 ? doc.divineRate : null
    const exaltedRate = typeof doc.exaltedRate === 'number' && doc.exaltedRate > 0 ? doc.exaltedRate : null
    if (!Object.keys(doc.prices).length) return null
    return { schema: NINJA_SNAPSHOT_SCHEMA, game, league, fetchedAt: doc.fetchedAt, divineRate, exaltedRate, prices: doc.prices }
  } catch {
    return null
  }
}

/** 聯盟 id 當檔名:只留每種檔案系統都吃的字元(同 PobTools `SanitizeForFile`)。 */
export function ninjaCacheFileName (game: NinjaGame, league: string): string {
  const safe = league.replace(/[^A-Za-z0-9_-]/g, '_') || 'league'
  return `${game}_${safe}.json`
}

export function createMemoryNinjaCache (): NinjaCache & { readonly size: number } {
  const store = new Map<string, string>()
  return {
    async load (game, league) {
      return parseSnapshot(store.get(ninjaCacheFileName(game, league)), game, league)
    },
    async save (game, league, snapshot) {
      store.set(ninjaCacheFileName(game, league), JSON.stringify(snapshot))
    },
    get size () { return store.size }
  }
}

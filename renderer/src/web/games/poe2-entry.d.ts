/**
 * PoE2 adapter 在 renderer 端的型別宣告(執行期實作:poe2/src/renderer-entry.ts,經 Vite alias `@poe2-entry`)。
 *
 * renderer 的 tsconfig 不能直接讀 poe2 原始碼(`@/…` 會被指到 poe1),所以這裡手寫 renderer 真正用到的子集;
 * 與實作的一致性由 poe2/src/renderer-entry.check.ts 在 poe2 的型別檢查裡把關。
 * .vue 元件(`CheckedItem`、`UnidentifiedResolver`、`RateLimiterState`、`RelatedItems`)的型別走 env.d.ts 的 `*.vue` 宣告。
 */
import type { DefineComponent } from 'vue'
import type { Result } from 'neverthrow'
import type { DataSource, GameAdapter, PresetOptions, TradeContext } from '@exile-appraiser/core/games/adapter'
import type { Language, Realm } from '@exile-appraiser/core/realm'
import type { HttpFetch } from '@exile-appraiser/core/http'
import type { RateLimiter } from '@exile-appraiser/core/http/RateLimiter'

/** App.vue 只讀名稱做 log;其餘欄位原樣交給 poe2 的 CheckedItem.vue。 */
export interface Poe2ParsedItem {
  info: { name: string, refName: string }
  /** WP-S:揭露面板 OCR 的 profile 後援(ItemCategory 字串) */
  category?: string
}

// ---- WP-S:靈魂之井揭露面板 OCR(poe2/src/desecration/ocr-match.ts 的子集) ----
export interface Poe2OcrLine {
  text: string
  x: number
  y: number
  w: number
  h: number
}
export interface Poe2RevealLine extends Poe2OcrLine {
  /** null = 對不上任何模板(UI 灰色顯示原文) */
  match: { norm: string } | null
  merged?: boolean
}
export type Poe2DesecrationPool = 'normal' | 'desecration_exclusive' | 'desecration_exclusive_jewel'
export interface Poe2RevealCandidate {
  tier?: number
  tierRange: [number, number]
  pool: Poe2DesecrationPool
  gods?: string[]
  ranges: Array<[number, number] | null>
  fuzzy: boolean
  entryIds: string[]
}
export interface Poe2RevealGroup {
  lines: Poe2RevealLine[]
  rect: { x: number, y: number, w: number, h: number }
  candidates: Poe2RevealCandidate[]
  partial: boolean
  /** 組內有行漏讀數字:階級只能列範圍(GitHub issue #121) */
  numberMissing?: true
}
/** 2026-10-03:profile 提示(最近查價的物品)與面板不符而被否決的原因(poe2 `ocr-match.ts` `RevealRejectedHint`) */
export interface Poe2RevealRejectedHint {
  refName?: string
  category?: string
  hintSource: 'refName' | 'category'
  hintNoMatch: number
  fallback: 'intersection' | 'all'
  fallbackNoMatch: number
  groups: number
}
export type Poe2RevealResult =
  | { ok: true, groups: Poe2RevealGroup[], profileExact: boolean, profileSource: 'refName' | 'category' | 'intersection' | 'all' | 'hint-rejected', rejectedHint?: Poe2RevealRejectedHint }
  /** `veto`:有候選段但被否決規則擋掉(物品浮窗等,poe2 `panel-veto.ts`) */
  | { ok: false, error: 'no-panel', lines: Poe2RevealLine[], veto?: { kind: 'tooltip-header' | 'keyword-line' | 'too-many-groups' | 'group-too-tall', detail: string } }
export type Poe2Translate = (key: string, args?: unknown) => string

export interface Poe2HostOptions {
  language: string
  savedAugments: { [key: string]: Array<string | null> }
  searchStatRange: number
  /** 介面語言;查價結果懸停浮窗是否換成繁中(第 19 步) */
  uiLanguage: string
}

/** 一鍵回報只需要 id 與 filters/stats 能原樣交回 createTradeRequest。 */
export interface Poe2FilterPreset {
  id: string
}

/**
 * 一鍵回報(report.ts)用:以預設篩選重算查詢 JSON。
 * 用 method 語法宣告(參數雙變),實作收的是完整的 poe2 ParsedItem / FilterPreset,這裡只認子集。
 */
export interface Poe2ReportFns {
  createPresets (item: Poe2ParsedItem, opts: PresetOptions & { defaultAllSelected?: boolean }): { presets: Poe2FilterPreset[], active: string }
  createTradeRequest (preset: Poe2FilterPreset, item: Poe2ParsedItem): unknown
}

// ---- 第 24 步:查價面板「通貨價格區」的價格源(poe2/src/web/background/Prices.ts `PriceSource`;實作 renderer/src/web/background/poe2-price-source.ts) ----
export interface Poe2PriceSourceEntry {
  /** 價格(divine) */
  primaryValue: number
  /** 每小時成交量(divine);只有 exchange 類 */
  volumePrimaryValue?: number
  maxVolumeCurrency?: string
  /** 7 天走勢,以 `cur` 計價 */
  trendIn: (cur: 'chaos' | 'exalted' | 'div') => { points: number[], change: number | null, tone: 'up' | 'down' | 'const', drawMin: number, drawMax: number }
  detailsId: string
  url: string
  /** 來自 poe.ninja exchange 類 */
  cx: boolean
}
export interface Poe2PriceSource {
  revision (): string | undefined
  /** 1 divine / 1 exalted = 幾 chaos */
  rates (): { divineRate?: number | null, exaltedRate?: number | null }
  find (query: { ns: string, name: string, variant?: string }): Poe2PriceSourceEntry | null
  queuePricesFetch (): void
  initialLoading (): boolean
}

export declare const poe2Adapter: Pick<GameAdapter, 'id' | 'loadData' | 'prepareItemText' | 'dataLanguage'>
export declare function browserDataSource (baseUrl: string): DataSource
export declare function setTradeContextProvider (provider: () => TradeContext): void
export declare function setHostOptionsProvider (next: (() => Partial<Poe2HostOptions>) | undefined): void
export declare function setPriceSource (next: Poe2PriceSource | undefined): void
/** 查價結果懸停浮窗繁中資料:符合條件(國際服 + 介面繁中 + 浮窗非關閉)且還沒載時排到閒置載入;回傳是否排了新的載入 */
export declare function scheduleDisplayZhPreload (realm: string, later?: (fn: () => void) => void): boolean
/** 2026-10-15:懸浮選單限流狀態點(poe2/src/web/price-check/trade/common.ts tradeSession 的子集) */
export declare function poe2TradeSession (realm: Realm): { limits: { SEARCH: Set<RateLimiter>, EXCHANGE: Set<RateLimiter>, FETCH: Set<RateLimiter> } }
export declare function parseClipboard (clipboard: string): Result<Poe2ParsedItem, string>
/** 2026-11-30:懸浮選單物價追蹤 —— 目前資料集 `ITEM_BY_REF(ns, refName)[0]` 的名稱 / 圖示(poe2/src/index.ts) */
export declare function itemByRef (ns: string, refName: string): { name: string, icon: string } | undefined
/** 2026-11-09:物品 → poe2db.tw 頁(EE2 `getPoe2dbPath`;poe2/src/web/item-check/poedb.ts) */
export declare function poe2dbUrl (item: Poe2ParsedItem, language: 'en' | 'cmn-Hant'): string
/** 2026-11-13:物品 → poe2wiki.net 頁(EE2 `openWiki`;只有英文) */
export declare function poe2wikiUrl (item: Poe2ParsedItem): string
export declare const CheckedItem: DefineComponent<{}, {}, any>
/** 未鑑定傳奇:列出這個基底可能的傳奇(只有一個就自動選),選定後 emit `identify`(換好 `info` 的物品) */
export declare const UnidentifiedResolver: DefineComponent<{}, {}, any>
export declare const RateLimiterState: DefineComponent<{}, {}, any>
/** 相關物品(item-drop.json 同組物品 + poe.ninja 價格);props `item`、`clickPosition` */
export declare const RelatedItems: DefineComponent<{}, {}, any>
export declare const createPresets: Poe2ReportFns['createPresets']
export declare const createTradeRequest: Poe2ReportFns['createTradeRequest']
/** 資料沒載入(不是 PoE2 / 舊安裝缺檔)→ undefined */
export declare function matchRevealLines (lines: Poe2OcrLine[], opts?: { refName?: string, category?: string, lang?: 'zh' | 'en' }): Poe2RevealResult | undefined
export declare function revealPoolLabel (c: { pool: Poe2DesecrationPool, gods?: string[] }, t: Poe2Translate): string
export declare function revealRangeLabel (ranges: Array<[number, number] | null>): string

// ---- WP-R2:符文塑形面板 OCR 列 → refName / poe.ninja 鍵(poe2/src/runeshape/match.ts;規則見 docs/runeshape.md) ----
export interface Poe2RuneshapeMatchRow extends Poe2OcrLine {
  kind: 'gem' | 'skill' | 'support' | 'item' | 'recipe'
  norm: string
  refName?: string
  level?: number
  quantity: number
  match: 'exact' | 'fuzzy' | null
  similarity?: number
  ambiguous?: string[]
  category?: string
  ninjaKey?: string | null
  unpriced?: 'gem' | 'recipe' | 'untradable'
  recipeId?: string
  offPanel?: boolean
  /** 面板上尚未解鎖的配方(「未發現」)→ 不畫徽章 */
  undiscovered?: boolean
  /** 目前語系 items.ndjson 的名稱(台服交易站查詢用) */
  name?: string
  /** 可堆疊物品的交易站 bulk tag */
  tradeTag?: string
}
export declare function matchRunesRows (lines: Poe2OcrLine[]): Poe2RuneshapeMatchRow[]
/** 第 25 步:依有效辨識語言比對;另一語言的物品名稱還沒讀好 → undefined(先 `ensureRuneshapeIndex`) */
export declare function matchRunesRowsFor (lines: Poe2OcrLine[], lang: 'zh' | 'en'): Poe2RuneshapeMatchRow[] | undefined
/** 第 25 步:準備某辨識語言的符文索引(與客戶端語言不同時另讀一次該語言 items.ndjson,快取);false = 讀檔失敗 */
export declare function ensureRuneshapeIndex (lang: 'zh' | 'en'): Promise<boolean>

// ---- 符文塑形自動查市集(poe2/src/runeshape/trade-lookup.ts;docs/runeshape.md「自動查市集」) ----
export type Poe2RuneTradeRowInput = Pick<Poe2RuneshapeMatchRow, 'kind' | 'refName' | 'name' | 'level' | 'tradeTag' | 'ambiguous' | 'offPanel'>
export type Poe2RuneTradeFilter =
  | { id: 'realm', value: Realm }
  | { id: 'league', value: string }
  | { id: 'mode', value: 'search' | 'bulk' }
  | { id: 'type', value: string }
  | { id: 'category', value: 'gem' }
  | { id: 'gem_level', value: number }
  | { id: 'gem_level_any' }
  | { id: 'corrupted', value: false }
  | { id: 'quality', value: 0 }
  | { id: 'want', value: string }
  | { id: 'have', value: string[] }
  | { id: 'status', value: 'securable' | 'online' }
export type Poe2RuneTradeUnavailable = 'recipe' | 'ambiguous' | 'no-ref' | 'off-panel' | 'no-name'
/** 查詢計畫(renderer 只讀這些欄位;search body / bulk 參數原樣交回 store) */
export interface Poe2RuneTradePlan {
  mode: 'search' | 'bulk'
  key: string
  realm: Realm
  league: string
  filters: Poe2RuneTradeFilter[]
  levelAny: boolean
  webUrl: string
}
export interface Poe2RuneTradeListing { amount: number, currency: string }
export interface Poe2RuneTradeRaw {
  key: string
  mode: 'search' | 'bulk'
  queryId?: string
  total: number
  listings: Poe2RuneTradeListing[]
  webUrl: string
  at: number
}
export interface Poe2RuneTradeSummary {
  unit: string
  converted: boolean
  count: number
  median?: number
  min?: number
  max?: number
  few: boolean
  skipped: number
}
export type Poe2RuneTradeEntry =
  | { state: 'queued', plan: Poe2RuneTradePlan }
  | { state: 'loading', plan: Poe2RuneTradePlan }
  | { state: 'done', plan: Poe2RuneTradePlan, raw: Poe2RuneTradeRaw, cached: boolean }
  | { state: 'failed', plan: Poe2RuneTradePlan, message: string, at: number }
/** method 語法(參數雙變):實作收完整的 plan 聯集 */
export interface Poe2RuneTradeQueue {
  enqueue (plan: Poe2RuneTradePlan): boolean
  entry (key: string): Poe2RuneTradeEntry | undefined
  clearPending (): number
  pauseFor (seconds: number, reason: string): void
  kick (): void
  readonly pending: number
  readonly busy: boolean
  readonly pausedUntil: number
  dispose (): void
}
export interface Poe2RuneTradeQueueDeps {
  ctx?: () => TradeContext
  held?: () => string | null
  onChange?: (key: string, entry: Poe2RuneTradeEntry | undefined) => void
  log?: (msg: string) => void
}
export declare function runeTradeUnavailable (row: Poe2RuneTradeRowInput, opts?: { realm: Realm, language: Language }): Poe2RuneTradeUnavailable | null
export declare function planRuneTradeQuery (row: Poe2RuneTradeRowInput, opts: { realm: Realm, language: Language, league: string }):
  { ok: true, plan: Poe2RuneTradePlan } | { ok: false, reason: Poe2RuneTradeUnavailable }
export declare function summarizeRuneTrade (listings: readonly Poe2RuneTradeListing[], toExalted?: (amount: number, currency: string) => number | undefined): Poe2RuneTradeSummary
export declare function createRuneTradeQueue (deps?: Poe2RuneTradeQueueDeps): Poe2RuneTradeQueue
export declare function withRuneTrade429 (http: HttpFetch): HttpFetch

/**
 * Realm(伺服器區)模型。
 *
 * 台服是**獨立經濟、獨立 API**(不像日服可以共用 www),所以查價必須分區:
 * - `intl`:國際服,`www.pathofexile.com`,查詢送英文名(`refName`)。
 * - `tw`:台服,`pathofexile.tw`(⚠ 裸 host;`www.pathofexile.tw` 會 301),查詢送繁中名。
 *
 * 詞綴一律送語言無關的 trade stat id,兩區 id 對接 98%+(見 Obsidian「PoE 官方 Trade Data API」)。
 * `items` 端點沒有 id,兩區筆數不同步,**禁止位置對位** —— 名稱只能靠 `refName` / `tradeType`。
 */
import { gzipSync, strToU8 } from 'fflate'

export type Game = 'poe1' | 'poe2'
export type Realm = 'intl' | 'tw'
/** 客戶端語言 = 剪貼簿文字的語言 = 要載入的資料集語言。 */
export type Language = 'cmn-Hant' | 'en'

export interface RealmConfig {
  id: Realm
  /** API 與網頁共用同一個 host。 */
  host: string
  /** 送給交易站的物品名稱語言。 */
  queryLang: Language
  /** 給人看的名稱(設定頁用;不進 i18n 是因為它是專有名詞)。 */
  label: string
}

export const REALMS: Record<Realm, RealmConfig> = {
  intl: { id: 'intl', host: 'www.pathofexile.com', queryLang: 'en', label: 'International' },
  tw: { id: 'tw', host: 'pathofexile.tw', queryLang: 'cmn-Hant', label: '台服 (Garena)' }
}

export const REALM_IDS = Object.keys(REALMS) as Realm[]

/**
 * 是否要把物品名稱轉成英文送出。
 * = Awakened PoE Trade 的 `useIntlSite` 語意,改由 realm 推導而不是獨立開關:
 * 繁中客戶端 + 國際服 → true(送 `refName`);繁中客戶端 + 台服 → false(送 `name`);
 * 英文客戶端 + 國際服 → false(`name` 本身就是英文)。
 */
export function useEnglishNames (realm: Realm, clientLanguage: Language): boolean {
  return REALMS[realm].queryLang === 'en' && clientLanguage !== 'en'
}

/**
 * 不支援的組合:英文客戶端查台服(台服站是否接受英文名未驗證;M3 待驗後再開)。
 */
export function isSupportedCombination (realm: Realm, clientLanguage: Language): boolean {
  return !(realm === 'tw' && clientLanguage === 'en')
}

export function apiBase (realm: Realm): string {
  return `https://${REALMS[realm].host}`
}

/**
 * 兩個遊戲的 API 共用同一個 host(兩區都是),只差路徑:
 * - PoE1:API `/api/trade/…`、網頁 `/trade/search/{league}`
 * - PoE2:API `/api/trade2/…`、網頁 `/trade2/search/poe2/{league}`(多一段 `poe2`);
 *   國際服網頁 1.0 起搬到 `https://pathofexile2.com/trade/search/poe2/{league}`(API 沒搬,見 `tradeWebUrl`)
 * 聯盟清單:PoE1 `/api/leagues?type=main&realm=pc`;PoE2 `/api/trade2/data/leagues`(見 leagues.ts)。
 */
export const TRADE_PATHS: Record<Game, { api: string, web: string }> = {
  poe1: { api: '/api/trade', web: '/trade' },
  poe2: { api: '/api/trade2', web: '/trade2' }
}

/** 例:`tradeApiBase('tw', 'poe2')` → `https://pathofexile.tw/api/trade2` */
export function tradeApiBase (realm: Realm, game: Game): string {
  return `${apiBase(realm)}${TRADE_PATHS[game].api}`
}

/**
 * 給玩家開的網頁的聯盟層網址(`kind` 之後直接接 `/{searchId}` 或 `?q=`)。
 * 例:`tradeWebBase('intl', 'poe2', 'search', 'Standard')` → `https://pathofexile2.com/trade/search/poe2/Standard`
 */
export function tradeWebBase (realm: Realm, game: Game, kind: 'search' | 'exchange', league: string): string {
  const realmSegment = game === 'poe2' ? '/poe2' : ''
  const site = isPoe2Site(realm, game) ? 'https://pathofexile2.com/trade' : `${apiBase(realm)}${TRADE_PATHS[game].web}`
  return `${site}/${kind}${realmSegment}/${encodeURIComponent(league)}`
}

/**
 * PoE2 國際服給玩家開的網頁用哪個網域(2026-12-15 使用者要求做成設定;API 不受影響):
 * `pathofexile2` = `https://pathofexile2.com/trade`(預設,1.0 起的新網域)、`pathofexile` = `https://www.pathofexile.com/trade2`(舊網域,照舊 `?q=`)。
 * renderer 依設定 `poe2TradeWeb` 呼叫 `setPoe2TradeWeb`;沒呼叫(CLI / 測試)= 預設。
 */
export type Poe2TradeWeb = 'pathofexile2' | 'pathofexile'
export const POE2_TRADE_WEB_OPTIONS: readonly Poe2TradeWeb[] = ['pathofexile2', 'pathofexile']
let poe2TradeWeb: Poe2TradeWeb = 'pathofexile2'

export function normPoe2TradeWeb (v: unknown): Poe2TradeWeb {
  return (POE2_TRADE_WEB_OPTIONS as readonly unknown[]).includes(v) ? v as Poe2TradeWeb : 'pathofexile2'
}

export function setPoe2TradeWeb (v: unknown): void {
  poe2TradeWeb = normPoe2TradeWeb(v)
}

function isPoe2Site (realm: Realm, game: Game): boolean {
  return game === 'poe2' && realm === 'intl' && poe2TradeWeb === 'pathofexile2'
}

/**
 * 給玩家開的網頁:有搜尋 id 就用 id,沒有就把查詢放進網址。
 * pathofexile2.com 不吃 `?q=`(會開成空白搜尋),但它的搜尋 id 就是 `query` 的 JSON → gzip → base64url(2026-12-13 實測),自己組。
 * 其他網站照舊 `?q=`(search 放整個 request;exchange 放 `{ exchange: query }`)。
 */
export function tradeWebUrl (realm: Realm, game: Game, kind: 'search' | 'exchange', league: string, request: { query: unknown }, searchId?: string): string {
  const base = tradeWebBase(realm, game, kind, league)
  if (searchId) return `${base}/${searchId}`
  if (isPoe2Site(realm, game)) return `${base}/${queryToSearchId(request.query)}`
  return `${base}?q=${encodeURIComponent(JSON.stringify(kind === 'exchange' ? { exchange: request.query } : request))}`
}

function queryToSearchId (query: unknown): string {
  const gz = gzipSync(strToU8(JSON.stringify(query)), { mtime: 0 })
  return btoa(String.fromCharCode(...gz)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

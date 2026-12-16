/**
 * 過濾器同步(2026-12-15,分支開發中,不合併 / 不發布;規格 = FilterBlade repo `docs/ea-sync.md`)的純函式。
 * 不 import electron(測試直接跑)。EA 只負責配對、下載、驗證、備份、寫入遊戲資料夾;
 * 過濾器內容與訂閱判斷都在伺服器,這裡只顯示伺服器回的 `{ error }`。
 */
import { createHash } from 'crypto'
import * as path from 'path'

export type FilterGame = 'poe1' | 'poe2'

/** 正式主機(之後可能換網域,只改這裡) */
export const FILTER_SYNC_BASE = 'https://filter.hsiungshao.com'
/** 開發版另外允許的本機測試伺服器(`npm run preview`);正式版只准 https */
export const FILTER_SYNC_DEV_BASE = 'http://localhost:5198'
export const FILTER_SYNC_HOST = new URL(FILTER_SYNC_BASE).host

/** 本文上限(規格:小於 8 MB) */
export const MAX_FILTER_BYTES = 8 * 1024 * 1024
/** 檢查間隔:啟動、遊戲啟動之外每 6 小時一次 */
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
/** 兩次檢查(含「立即檢查」)至少隔 60 秒;429 / 503 的重試不受限 */
export const MIN_CHECK_GAP_MS = 60_000
/** 429 / 503 最多重試 3 次 */
export const MAX_RETRIES = 3
/** 每份過濾器保留最近 3 版備份 */
export const KEEP_BACKUPS = 3

/**
 * 這個網址能不能由 EA 送出(http.ts 的 session fetch 白名單與同步模組共用):
 * 正式主機只准 https;開發版(未封裝)另外允許 `http://localhost:5198`。
 */
export function isFilterSyncUrl (url: URL, isPackaged: boolean): boolean {
  if (url.protocol === 'https:' && url.host === FILTER_SYNC_HOST) return true
  if (!isPackaged && url.origin === FILTER_SYNC_DEV_BASE) return true
  return false
}

/** 這次要連的伺服器:開發版可用 `--filter-sync-base=http://localhost:5198` 換成本機;其他值一律用正式主機 */
export function filterSyncBaseFrom (argv: readonly string[], isPackaged: boolean): string {
  if (isPackaged) return FILTER_SYNC_BASE
  const arg = argv.find(a => a.startsWith('--filter-sync-base='))?.slice('--filter-sync-base='.length)
  if (!arg) return FILTER_SYNC_BASE
  try {
    const u = new URL(arg)
    return isFilterSyncUrl(u, false) ? u.origin : FILTER_SYNC_BASE
  } catch { return FILTER_SYNC_BASE }
}

/** 配對碼:大小寫與 `-` 不拘(規格),送出前只留英數、轉大寫;不是 8 碼回 null */
export function normalizePairCode (raw: string): string | null {
  const s = raw.replace(/[\s-]/g, '').toUpperCase()
  return /^[A-Z0-9]{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4)}` : null
}

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i

/**
 * `X-Filter-File`(encodeURIComponent 編碼)→ 安全的檔名:去掉路徑、Windows 不允許的字元與控制字元、
 * 結尾的點與空白;副檔名一定是 `.filter`。清不出東西回 null。
 */
export function sanitizeFilterFileName (raw: string | null | undefined, encoded = true): string | null {
  if (raw == null) return null
  let s = raw
  if (encoded) {
    try { s = decodeURIComponent(raw) } catch { return null }
  }
  // 只留最後一段(防 ../ 與絕對路徑)
  s = s.split(/[\\/]/).pop() ?? ''
  s = s.replace(/[<>:"|?*\u0000-\u001f]/g, '')
  s = s.replace(/[. ]+$/, '').trim()
  // 去掉已有的 .filter 再加回(大小寫不拘),確保副檔名正確
  let stem = s.replace(/\.filter$/i, '').replace(/[. ]+$/, '').trim()
  if (stem === '' || /^\.+$/.test(stem)) return null
  if (RESERVED.test(stem.split('.')[0])) stem = `_${stem}`
  if (stem.length > 120) stem = stem.slice(0, 120).replace(/[. ]+$/, '')
  return `${stem}.filter`
}

export function sha256Hex (buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex')
}

/** 遊戲預設的過濾器資料夾(文件 / My Games / Path of Exile [2]) */
export function defaultFilterFolder (documentsDir: string, game: FilterGame): string {
  return path.join(documentsDir, 'My Games', game === 'poe2' ? 'Path of Exile 2' : 'Path of Exile')
}

/** 路徑裡有 `onlinefilters` 這一段(遊戲自己管理的線上過濾器資料夾)→ 不碰 */
export function isOnlineFiltersPath (p: string): boolean {
  return p.split(/[\\/]+/).some(seg => seg.toLowerCase() === 'onlinefilters')
}

/** `Retry-After`(秒或 HTTP 日期)→ 毫秒,夾在 5 秒 ~ 1 小時;沒有 / 看不懂 = 60 秒 */
export function parseRetryAfterMs (v: string | null | undefined, now: number): number {
  const clamp = (ms: number) => Math.min(3_600_000, Math.max(5_000, ms))
  if (v == null || v.trim() === '') return 60_000
  const n = Number(v.trim())
  if (Number.isFinite(n)) return clamp(n * 1000)
  const d = Date.parse(v)
  return Number.isFinite(d) ? clamp(d - now) : 60_000
}

/** 錯誤本文 `{ "error": "..." }` 取出給玩家看的訊息(不是 JSON / 沒有 → null) */
export function serverErrorText (body: Uint8Array | string): string | null {
  try {
    const text = typeof body === 'string' ? body : Buffer.from(body).toString('utf8')
    const j = JSON.parse(text) as unknown
    if (j && typeof j === 'object' && typeof (j as { error?: unknown }).error === 'string') {
      const e = (j as { error: string }).error.trim()
      return e === '' ? null : e.slice(0, 300)
    }
  } catch { /* 不是 JSON */ }
  return null
}

export interface HeaderGetter { get: (name: string) => string | null }

/** 2026-12-16 加 `author`(社群過濾器作者更新;伺服器之後送這個值才會顯示,沒送照舊是 settings) */
export type FilterReason = 'settings' | 'prices' | 'author'

/** `GET /api/sync/filter` 的回應分類(驗證 200 的本文也在這裡做) */
export type FilterResponse =
  | { kind: 'new', bytes: Uint8Array, sha256: string, etag: string | null, file: string | null, game: FilterGame, updated: string | null, reason: FilterReason | null }
  | { kind: 'unchanged' }
  | { kind: 'unlinked', message: string | null }
  | { kind: 'payment', message: string | null }
  | { kind: 'retry', status: number, retryAfterMs: number, message: string | null }
  | { kind: 'invalid', problem: 'sha256' | 'size' | 'game' | 'empty', detail: string }
  | { kind: 'error', status: number, message: string | null }

export function classifyFilterResponse (
  status: number, headers: HeaderGetter, body: Uint8Array, pairedGame: FilterGame, now: number
): FilterResponse {
  if (status === 304) return { kind: 'unchanged' }
  if (status === 401) return { kind: 'unlinked', message: serverErrorText(body) }
  if (status === 402) return { kind: 'payment', message: serverErrorText(body) }
  if (status === 429 || status === 503) {
    return { kind: 'retry', status, retryAfterMs: parseRetryAfterMs(headers.get('retry-after'), now), message: serverErrorText(body) }
  }
  if (status !== 200) return { kind: 'error', status, message: serverErrorText(body) }

  if (body.byteLength === 0) return { kind: 'invalid', problem: 'empty', detail: '本文是空的' }
  if (body.byteLength >= MAX_FILTER_BYTES) return { kind: 'invalid', problem: 'size', detail: `${body.byteLength} bytes` }
  const game = headers.get('x-filter-game')
  if (game !== pairedGame) return { kind: 'invalid', problem: 'game', detail: `X-Filter-Game=${game ?? '(無)'},配對時 ${pairedGame}` }
  const expected = (headers.get('x-content-sha256') ?? '').trim().toLowerCase()
  const actual = sha256Hex(body)
  if (!/^[0-9a-f]{64}$/.test(expected) || expected !== actual) {
    return { kind: 'invalid', problem: 'sha256', detail: `X-Content-SHA256=${expected || '(無)'},實際 ${actual}` }
  }
  const reason = headers.get('x-filter-reason')
  return {
    kind: 'new',
    bytes: body,
    sha256: actual,
    etag: headers.get('etag'),
    file: sanitizeFilterFileName(headers.get('x-filter-file')),
    game,
    updated: headers.get('x-filter-updated'),
    reason: reason === 'settings' || reason === 'prices' || reason === 'author' ? reason : null
  }
}

/** `POST /api/sync/pair` 成功本文的驗證 */
export interface PairResult { token: string, game: FilterGame, file: string, name: string }

export function parsePairBody (body: Uint8Array): PairResult | null {
  try {
    const j = JSON.parse(Buffer.from(body).toString('utf8')) as Record<string, unknown>
    const token = j.token
    const game = j.game
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(token)) return null
    if (game !== 'poe1' && game !== 'poe2') return null
    const file = sanitizeFilterFileName(typeof j.file === 'string' ? j.file : null, false)
    if (!file) return null
    const name = typeof j.name === 'string' && j.name.trim() !== '' ? j.name.trim().slice(0, 120) : file.replace(/\.filter$/, '')
    return { token, game, file, name }
  } catch { return null }
}

/** 備份檔名 `<毫秒時間>.filter`;依時間新到舊排,第 `keep` 份以後的要刪 */
export function backupsToPrune (names: readonly string[], keep = KEEP_BACKUPS): string[] {
  const valid = names.filter(n => /^\d{10,16}\.filter$/.test(n))
  valid.sort((a, b) => Number(b.slice(0, -7)) - Number(a.slice(0, -7)))
  return valid.slice(keep)
}

/** 自己寫過的檔案(檔名 + 內容雜湊);資料夾裡的同名檔和這個不同 = 不是 EA 寫的,要先問 */
export interface WrittenRecord { file: string, sha256: string }

export function isOwnFile (written: WrittenRecord | null, file: string, existingSha: string): boolean {
  return written != null && written.file.toLowerCase() === file.toLowerCase() && written.sha256 === existingSha
}

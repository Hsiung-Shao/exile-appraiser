/**
 * 回報前先確認是不是最新版(2026-12-27,使用者要求):舊版的問題常常新版已經修好,先請使用者更新,不開回報頁。
 * 純邏輯,更新器由呼叫端注入(`renderer/test/report-version.test.ts`)。
 * 查不到最新版(斷網、GitHub 故障、開發模式、`--no-updates`)不擋回報,報告會註明沒查到。
 */
import type { UpdaterInfo } from '@ipc/types'

export interface VersionSource {
  get: () => Promise<UpdaterInfo>
  check: () => Promise<void>
  subscribe: (cb: (i: UpdaterInfo) => void) => () => void
}

/** 剛檢查過就不再連網 */
export const FRESH_MS = 10 * 60_000
/** 最多等這麼久,逾時照常回報 */
export const CHECK_TIMEOUT_MS = 8000

/** 已知有新版(含正在下載、下載 / 安裝失敗的) */
export function isOutdated (i: UpdaterInfo): boolean {
  if (i.state === 'available' || i.state === 'downloading' || i.state === 'downloaded') return true
  return i.state === 'error' && i.version != null && i.version !== i.currentVersion
}

function isFreshLatest (i: UpdaterInfo, now: number): boolean {
  return i.state === 'not-available' && i.checkedAt != null && now - i.checkedAt < FRESH_MS
}

export type VersionCheck = { kind: 'outdated', info: UpdaterInfo } | { kind: 'latest' } | { kind: 'unknown' }

/** `onWait`:要連網確認時呼叫一次(畫面顯示「正在確認」) */
export async function checkReportVersion (src: VersionSource, opts: { now?: () => number, timeoutMs?: number, onWait?: () => void } = {}): Promise<VersionCheck> {
  const now = opts.now ?? Date.now
  const known = (i: UpdaterInfo): VersionCheck | null =>
    isOutdated(i) ? { kind: 'outdated', info: i } : isFreshLatest(i, now()) ? { kind: 'latest' } : null
  let stop = () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const first = known(await src.get())
    if (first) return first
    opts.onWait?.()
    return await Promise.race([
      new Promise<VersionCheck>((resolve) => { timer = setTimeout(() => { resolve({ kind: 'unknown' }) }, opts.timeoutMs ?? CHECK_TIMEOUT_MS) }),
      // 已經在檢查中時 `check()` 會立刻返回 → 結果看推播
      new Promise<VersionCheck>((resolve) => {
        stop = src.subscribe((i) => {
          const r = known(i)
          if (r) resolve(r)
          else if (i.state === 'error') resolve({ kind: 'unknown' })
        })
      }),
      src.check().then(async () => {
        const i = await src.get()
        return i.state === 'checking' ? await new Promise<never>(() => {}) : known(i) ?? { kind: 'unknown' as const }
      })
    ])
  } catch (e) {
    console.warn('[report] 檢查最新版失敗,照常回報', e)
    return { kind: 'unknown' }
  } finally {
    stop()
    if (timer) clearTimeout(timer)
  }
}

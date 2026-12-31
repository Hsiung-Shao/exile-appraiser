/**
 * 系統已安裝字體清單(第 11 步「OCR 徽章外觀」的字體下拉;IPC `list-fonts`,預覽端可用、唯讀)。
 * 名稱由 `win-native.ts` `listFontFamilies` 直接向 Windows 查(目前系統語系的名稱,Chromium 認得各語系名稱);
 * 成功才快取;失敗 / 非 Windows → 空陣列(不擋 UI,設定頁只剩內建選項)。
 */
import { execFileSync } from 'node:child_process'
import { listFontFamilies } from './win-native'

/** `fc-list` 一行可能有多個語言的名稱,以逗號分開 */
const listLinuxFonts = (): string[] => execFileSync('fc-list', [':', 'family'], { encoding: 'utf8', maxBuffer: 1 << 24 }).split(/[\n,]/)

/** 字體名上限(防呆;正常字體名遠短於此) */
const MAX_NAME_LEN = 128
/** 清單上限(防呆;一般系統數百項) */
const MAX_FONTS = 5000

/**
 * 整理名稱:去空白、去重(不分大小寫)、排序(`localeCompare`)。
 * 去掉含控制字元、引號、反斜線、`;{}` 的名稱(與 renderer `normFontFamily` 同一套規則)(CSS 字串不好跳脫,也不會是正常字體名)。
 */
export function cleanFontNames (names: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of names) {
    const name = raw.trim()
    // 刻意比對控制字元:字體名含控制字元 / 引號 / 反斜線 / `;{}` 就丟掉(會破壞 CSS font-family)
    // eslint-disable-next-line no-control-regex
    if (!name || name.length > MAX_NAME_LEN || /[\u0000-\u001f\u007f"\\;{}�]/.test(name)) continue
    const k = name.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(name)
    if (out.length >= MAX_FONTS) break
  }
  return out.sort((a, b) => a.localeCompare(b, 'en'))
}

export interface FontLister {
  /** 字體清單(第一次呼叫才查;成功後快取) */
  list: () => Promise<string[]>
}

/** code review 第 B 批:列字體失敗 / 空結果後多久內不再查(直接回 []) */
export const FONT_NEGATIVE_CACHE_MS = 5 * 60_000

export function createFontLister (opts: {
  run?: () => string[]
  platform?: NodeJS.Platform
  log?: (msg: string) => void
  now?: () => number
} = {}): FontLister {
  const run = opts.run ?? (process.platform === 'linux' ? listLinuxFonts : listFontFamilies)
  const platform = opts.platform ?? process.platform
  const log = opts.log ?? ((m: string) => { console.log(m) })
  const now = opts.now ?? Date.now
  let cached: string[] | null = null
  /** 上次失敗 / 空結果的時間(負快取) */
  let failedAt = Number.NEGATIVE_INFINITY
  return {
    async list () {
      if (cached) return cached
      if (platform !== 'win32' && platform !== 'linux') return []
      const sinceFail = now() - failedAt
      if (sinceFail >= 0 && sinceFail < FONT_NEGATIVE_CACHE_MS) return []
      const t0 = Date.now()
      try {
        const fonts = cleanFontNames(run())
        if (fonts.length) cached = fonts
        else failedAt = now()
        log(`[fonts] 系統字體 ${fonts.length} 項(${Date.now() - t0} ms)`)
        return fonts
      } catch (e) {
        failedAt = now()
        log(`[fonts] 列字體失敗:${(e as Error).message}(${FONT_NEGATIVE_CACHE_MS / 60_000} 分鐘內不再重試)`)
        return []
      }
    }
  }
}

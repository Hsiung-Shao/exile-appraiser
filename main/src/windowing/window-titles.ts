/**
 * 直接向 Windows 查「有沒有這個標題的視窗」(user32,經 koffi)。
 *
 * 原本用 `desktopCapturer.getSources`:那是螢幕擷取功能,每次約 0.4 秒;2026-12-28 使用者回報程式在背景時
 * 顯示卡時脈每隔固定時間跳到最高又降回,懷疑就是它。這裡只讀標題,不碰擷取。
 * 最小化的視窗也算在(getSources 不列)。載入不了(路徑過長等)→ null,呼叫端退回原本的方法。
 */
import { createRequire } from 'node:module'
import { findTitles as findLinuxTitles } from '../linux/session'

export type FindTitles = (titles: readonly string[]) => string[]

export interface User32 {
  findNext: (after: unknown, title: string) => unknown
  title: (hwnd: unknown) => string
  visible: (hwnd: unknown) => boolean
}

/** 同名(不分大小寫)視窗最多看幾個(防呆) */
const MAX_SAME_TITLE = 64

/** `FindWindowEx` 比標題不分大小寫,overlay 綁定則要完全相同 → 讀回標題再比一次 */
export function findTitlesWith (api: User32, titles: readonly string[]): string[] {
  return titles.filter((want) => {
    if (want === '') return false
    let hwnd: unknown = null
    for (let i = 0; i < MAX_SAME_TITLE; i++) {
      hwnd = api.findNext(hwnd, want)
      if (!hwnd) return false
      if (api.visible(hwnd) && api.title(hwnd) === want) return true
    }
    return false
  })
}

function loadUser32 (): User32 {
  const koffi = createRequire(__filename)('koffi') as typeof import('koffi')
  const lib = koffi.load('user32.dll')
  const find = lib.func('void* __stdcall FindWindowExW(void* parent, void* after, str16 cls, str16 title)')
  const text = lib.func('int __stdcall GetWindowTextW(void* hwnd, void* buf, int max)')
  const vis = lib.func('int __stdcall IsWindowVisible(void* hwnd)')
  const buf = Buffer.alloc(1024)
  return {
    findNext: (after, title) => find(null, after, null, title),
    title: (hwnd) => buf.toString('utf16le', 0, text(hwnd, buf, buf.length / 2) * 2),
    visible: (hwnd) => vis(hwnd) !== 0
  }
}

let cached: FindTitles | null | undefined
export function nativeFindTitles (): FindTitles | null {
  if (cached !== undefined) return cached
  cached = process.platform === 'linux' ? findLinuxTitles : null
  if (process.platform === 'win32') {
    try {
      const api = loadUser32()
      cached = (titles) => findTitlesWith(api, titles)
    } catch (e) {
      console.warn('[detect] 無法直接查視窗標題,改用螢幕來源清單', (e as Error).message)
    }
  }
  return cached
}

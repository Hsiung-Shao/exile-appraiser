/**
 * APT 式懸浮選單(2026-10-08)的純函式:位置正規化 / 夾進畫面、速查表放大框、書籤列的遊戲切換規則。
 *
 * 位置存設定 `floatMenu: { x, y } | null`:選單左上角在 overlay(= 遊戲 client)內的比例 0–1;null = 左上角預設。
 * 換解析度 / DPI 時顯示前夾回畫面內(不回寫設定),拖曳放開才寫。
 */
import type { RegexGame } from '@exile-appraiser/regex'

export interface FloatMenuPos { x: number, y: number }

/** 預設位置(左上角,與 APT WidgetMenu 相同的 tl 錨點)的 CSS px 邊距 */
export const FLOAT_MENU_MARGIN = 24

/** 設定檔讀進來的值 → 合法位置(壞值 / 缺欄位 = null = 預設) */
export function normFloatMenuPos (v: unknown): FloatMenuPos | null {
  if (v == null || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1
  return ok(o.x) && ok(o.y) ? { x: o.x, y: o.y } : null
}

/**
 * 通用名稱(2026-10-15 倉庫價值卡拖曳也用):overlay 內可拖曳物件的位置 = 左上角比例 0–1;null = 該物件自己的預設。
 * 舊名 `FloatMenuPos` / `normFloatMenuPos` / `floatMenuPlace` / `floatMenuPosOf` 照舊匯出。
 */
export type OverlayPos = FloatMenuPos
export const normOverlayPos = normFloatMenuPos

/** 設定值 + 畫面 + 物件大小 → 實際 CSS px 左上角(夾進畫面,至少留 4 px;物件比畫面大 = 貼左上);pos null = `fallback`(一樣夾回) */
export function overlayPlace (
  pos: OverlayPos | null,
  view: { w: number, h: number },
  box: { w: number, h: number },
  fallback: { left: number, top: number }
): { left: number, top: number } {
  const want = pos ? { left: pos.x * view.w, top: pos.y * view.h } : fallback
  const pad = 4
  const clamp = (v: number, size: number, max: number) => Math.round(Math.max(pad, Math.min(v, max - size - pad)))
  return { left: clamp(want.left, box.w, view.w), top: clamp(want.top, box.h, view.h) }
}

/** 拖曳後的 CSS px 左上角 → 存檔用比例(先夾進畫面;小數 4 位) */
export function overlayPosOf (
  place: { left: number, top: number },
  view: { w: number, h: number },
  box: { w: number, h: number }
): OverlayPos {
  const p = overlayPlace({ x: place.left / Math.max(1, view.w), y: place.top / Math.max(1, view.h) }, view, box, place)
  const r = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000
  return { x: r(p.left / Math.max(1, view.w)), y: r(p.top / Math.max(1, view.h)) }
}

/** 設定值 + 畫面 + 選單大小 → 實際 CSS px 左上角(夾進畫面,至少留 4 px;選單比畫面大 = 貼左上) */
export function floatMenuPlace (
  pos: FloatMenuPos | null,
  view: { w: number, h: number },
  menu: { w: number, h: number }
): { left: number, top: number } {
  return overlayPlace(pos, view, menu, { left: FLOAT_MENU_MARGIN, top: FLOAT_MENU_MARGIN })
}

/** 拖曳後的 CSS px 左上角 → 存檔用比例(先夾進畫面;小數 4 位) */
export const floatMenuPosOf = overlayPosOf

/** 速查表釘住後的再放大(2026-11-25):scale 1 = 整張縮進框;x / y = 圖層左上角相對框的位移(CSS px,≤ 0) */
export interface SheetView { scale: number, x: number, y: number }
export const SHEET_ZOOM_MAX = 8
/** 框大小;cw / ch = 圖實際畫出的大小(object-fit: contain 置中,省略 = 填滿框) */
export interface SheetBox { w: number, h: number, cw?: number, ch?: number }
const clampView = (v: SheetView, box: SheetBox): SheetView => {
  const scale = Math.min(SHEET_ZOOM_MAX, Math.max(1, v.scale))
  if (scale === 1) return { scale: 1, x: 0, y: 0 }
  // 夾的是圖實際畫出的範圍(審查 2026-11-25:不扣留白會拖到一片空白):比框小的方向置中,比框大的方向邊緣不離開框
  const lim = (n: number, size: number, c: number) => {
    const off = (size - c) / 2
    if (c * scale <= size) return (size - c * scale) / 2 - off * scale
    return Math.min(-off * scale, Math.max(size - (off + c) * scale, n)) + 0 // + 0:-0 → 0
  }
  return { scale, x: lim(v.x, box.w, box.cw ?? box.w), y: lim(v.y, box.h, box.ch ?? box.h) }
}
/** 以 `at`(框內座標)為中心乘上 factor:游標下的那一點放大後仍在游標下 */
export function sheetZoomAt (v: SheetView, factor: number, at: { x: number, y: number }, box: SheetBox): SheetView {
  const scale = Math.min(SHEET_ZOOM_MAX, Math.max(1, v.scale * factor))
  const k = scale / v.scale
  return clampView({ scale, x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k }, box)
}
/** 拖曳移動(沒放大時不動) */
export const sheetPan = (v: SheetView, dx: number, dy: number, box: SheetBox): SheetView =>
  clampView({ scale: v.scale, x: v.x + dx, y: v.y + dy }, box)
/** 框大小變了(拉邊角)時把位移夾回 */
export const sheetViewFit = clampView

/** 一次匯入多張:去重加在後面、最多 20 張(留最新的),目前顯示最後一張;沒選檔 current = null */
export function addSheetFiles (list: readonly string[], picked: readonly string[]): { list: string[], current: string | null } {
  const next = [...list, ...[...new Set(picked)].filter(f => !list.includes(f))]
  return { list: next.slice(-20), current: picked.length ? picked[picked.length - 1] : null }
}

/**
 * 速查表放大框:選單右側(選單在畫面右半 = 左側)到畫面邊緣,上下留邊。
 * 回傳 CSS px 矩形;圖片在框內等比例縮放(object-fit: contain)。
 */
export function sheetZoomRect (
  menu: { left: number, top: number, w: number, h: number },
  view: { w: number, h: number },
  gap = 16
): { left: number, top: number, w: number, h: number } {
  const margin = 24
  const rightSpace = view.w - (menu.left + menu.w) - gap - margin
  const leftSpace = menu.left - gap - margin
  const top = margin
  const h = Math.max(120, view.h - margin * 2)
  if (rightSpace >= leftSpace) {
    const left = menu.left + menu.w + gap
    return { left, top, w: Math.max(120, rightSpace), h }
  }
  return { left: margin, top, w: Math.max(120, leftSpace), h }
}

/**
 * 內建速查表(2026-10-08 使用者要求「由我們自帶且同時支援手動匯入」):`renderer/public/cheatsheets/`,隨 renderer 一起供應
 * (Electron `app://app/…`、開發 Vite、瀏覽器預覽都用相對網址)。設定 `cheatSheet` 空 = 用這張;有匯入的檔名 = 用使用者的。
 * 新賽季換圖:放新檔、改這裡的 `file` / `version`(圖上保留來源標示,NOTICE.md 有列)。
 */
export const BUILTIN_CHEAT_SHEET = {
  file: 'cheatsheets/syndicate-3.29.webp',
  version: '3.29',
  source: 'elrincondelexiliado.com/syndicate'
} as const

/** 速查表網址:有匯入的(`customUrl`,由 bgImageUrl 算好)優先,否則內建 */
export function cheatSheetUrl (customUrl: string | null, baseURI: string): { url: string, builtin: boolean } {
  if (customUrl) return { url: customUrl, builtin: false }
  let url: string = BUILTIN_CHEAT_SHEET.file
  try { url = new URL(BUILTIN_CHEAT_SHEET.file, baseURI).href } catch {}
  return { url, builtin: true }
}

/** 書籤列:目前遊戲的書籤 = 貼進遊戲;另一代 = 只複製(貼進不是那款的遊戲沒有意義) */
export function bookmarkActionFor (listGame: RegexGame, currentGame: RegexGame): 'paste' | 'copy' {
  return listGame === currentGame ? 'paste' : 'copy'
}

/** 選單開關列的設定鍵(只放 boolean 設定) */
export type FloatMenuToggleKey = 'stashPricesEnabled' | 'stashReadQuantity' | 'stashShowNames' | 'revealAutoEnabled' | 'runeshapeEnabled' | 'ritualPricesEnabled'

/**
 * 2026-10-14 使用者要求:按鈕列下方的開關列,依目前遊戲顯示自動辨識的開關(+ 倉庫格子名稱)。
 * 掃描開關都在 Config.ts `HOST_CONFIG_IMMEDIATE_KEYS`(立即送 main);格子名稱只在 renderer 用。
 */
export const FLOAT_MENU_TOGGLES: Readonly<Record<RegexGame, ReadonlyArray<{ key: FloatMenuToggleKey, label: string }>>> = {
  poe1: [
    { key: 'stashPricesEnabled', label: 'ppz.menu.tg_stash' },
    // 2026-10-15 使用者要求:倉庫價值(讀堆疊數量算小計 / 總價)開關也放在選單
    { key: 'stashReadQuantity', label: 'ppz.menu.tg_value' },
    { key: 'stashShowNames', label: 'ppz.menu.tg_names' }
  ],
  poe2: [
    { key: 'revealAutoEnabled', label: 'ppz.menu.tg_reveal' },
    { key: 'runeshapeEnabled', label: 'ppz.menu.tg_rune' },
    { key: 'ritualPricesEnabled', label: 'ppz.menu.tg_ritual' }
  ]
}

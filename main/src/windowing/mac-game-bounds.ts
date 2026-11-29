/**
 * `GameWindow.bounds` 在 macOS 的換算(換算本體是純函式 `mac-bounds.ts`)。
 * `macTitleBarHeight` 是 electron-overlay-window 的 private 欄位(TS 層級;JS 照樣讀得到),與 overlay 視窗扣標題列用的是同一個值。
 */
import { screen, type Rectangle } from 'electron'
import { macClientPhysBounds } from './mac-bounds'

export function macGameBounds (overlay: { targetBounds: Rectangle }): Rectangle {
  const b = overlay.targetBounds
  if (!b || !(b.width > 0 && b.height > 0)) return b
  const titleBar = (overlay as { macTitleBarHeight?: number }).macTitleBarHeight ?? 0
  return macClientPhysBounds(b, titleBar, screen.getDisplayMatching(b))
}

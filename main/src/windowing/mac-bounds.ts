/**
 * macOS 上把 electron-overlay-window 的 `targetBounds` 換成 OCR 擷取用的「client 區螢幕實體像素」。
 *
 * - macOS:原生碼回的是 `kCGWindowBounds` = **整個視窗外框(含標題列)、point(= DIP)**。
 *   overlay 視窗自己用 `adjustBoundsForMacTitleBar` 扣掉標題列;OCR 這邊照同一個規則扣,再 × 所在螢幕的 scaleFactor,
 *   與 `capture.ts` `displayPhysRect`(macOS 一律 DIP × scaleFactor)同一個座標系 → 裁切、遮罩(CSS × client.w / innerWidth)都對得上。
 * - 全螢幕(視窗外框 = 整個螢幕):沒有標題列,不扣(overlay 那邊在全螢幕時也是直接蓋滿整個螢幕)。
 * 純函式、不 import electron(main vitest 直接測)。
 */

export interface MacRect {
  x: number
  y: number
  width: number
  height: number
}

export function macClientPhysBounds (frame: MacRect, titleBarHeight: number, display: { bounds: MacRect, scaleFactor: number }): MacRect {
  const d = display.bounds
  const fullscreen = frame.x === d.x && frame.y === d.y && frame.width === d.width && frame.height >= d.height
  const tb = fullscreen ? 0 : Math.max(0, titleBarHeight || 0)
  const s = display.scaleFactor > 0 ? display.scaleFactor : 1
  const height = Math.max(0, frame.height - tb)
  return {
    x: Math.round(frame.x * s),
    y: Math.round((frame.y + tb) * s),
    width: Math.round(frame.width * s),
    height: Math.round(height * s)
  }
}

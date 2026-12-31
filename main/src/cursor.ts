/**
 * 游標位置與座標換算。Linux 直接問遊戲所在的 X 畫面:SteamOS 遊戲模式裡遊戲在另一個畫面,
 * Electron 只看得到自己那個,而且遊戲解析度可能與畫面不同。
 */
import { screen, type Point } from 'electron'
import { inputDisplay, isGamescope, ownDisplay } from './linux/session'
import { OverlayController } from './windowing/overlay-controller'

/** 遊戲模式:遊戲像素 ÷ overlay 的 DIP */
function gameScale (): number {
  const w = OverlayController.targetBounds.width
  return w > 0 ? w / screen.getPrimaryDisplay().bounds.width : 1
}
const times = (p: Point, k: number): Point => ({ x: p.x * k, y: p.y * k })

/** 螢幕 DIP → 遊戲視窗用的座標(實體像素) */
export const dipToGame = (p: Point): Point => isGamescope() ? times(p, gameScale()) : screen.dipToScreenPoint(p)

/** 游標,遊戲視窗用的座標 */
export function cursorPhys (): Point {
  return (process.platform === 'linux' ? inputDisplay()?.pointer() : null) ?? screen.dipToScreenPoint(screen.getCursorScreenPoint())
}

/** 游標,螢幕 DIP(給畫面用) */
export function cursorDip (): Point {
  const p = isGamescope() ? inputDisplay()?.pointer() : null
  if (!p) return screen.getCursorScreenPoint()
  const d = times(p, 1 / gameScale())
  return { x: Math.round(d.x), y: Math.round(d.y) }
}

/** 遊戲模式:滑鼠交給 overlay 之後的游標(遊戲座標) */
export function overlayCursor (): Point | null {
  const p = ownDisplay()?.pointer()
  return p ? dipToGame(times(p, 1 / screen.getPrimaryDisplay().scaleFactor)) : null
}

/**
 * SteamOS 遊戲模式(gamescope)的 overlay,介面與 electron-overlay-window 的 `OverlayController` 相同。
 * 那個套件只看得到自己的 X 畫面,而遊戲在另一個畫面;一般置頂視窗在 gamescope 也不會顯示。
 *
 * - 平常:視窗標成 `GAMESCOPE_EXTERNAL_OVERLAY`(畫在遊戲上、收不到輸入,等於點擊穿透)。gamescope 一律從輸出畫面
 *   左上角 1:1 畫,不看視窗位置 → overlay 要蓋滿整個畫面。
 * - 要用滑鼠鍵盤操作時:改標成 `STEAM_OVERLAY` + `STEAM_INPUT_FOCUS`,gamescope 才會把輸入交給它;
 *   兩個標記同時開會畫兩次,所以是互換。
 * - 前景改變沒有事件可收 → 每 `TICK_MS` 讀一次 gamescope 公布的目前視窗。
 */
import { EventEmitter } from 'node:events'
import { screen, type BrowserWindow } from 'electron'
import { gameWindow, ownDisplay } from './session'
import { note } from './status'
import type { Rect } from './xcb'

const TICK_MS = 250
const INPUT_CHECK_MS = 500

/** 前景是不是這個遊戲視窗:gamescope 公布的視窗編號 + 所在畫面(編號只在同一個畫面裡唯一) */
export function gameFocused (focusedWindow: number | null, focusDisplay: string | null, w: number, display: string): boolean {
  return focusedWindow === w && (focusDisplay == null || focusDisplay === display)
}

/** 讓 gamescope 把視窗畫在遊戲上;`input` = 同時把鍵盤滑鼠交給它 */
export function markWindow (win: BrowserWindow, input: boolean): void {
  const x = ownDisplay()
  if (!x || win.isDestroyed()) return
  const w = win.getNativeWindowHandle().readUInt32LE()
  x.setCardinal(w, 'GAMESCOPE_EXTERNAL_OVERLAY', input ? 0 : 1)
  x.setCardinal(w, 'STEAM_OVERLAY', input ? 1 : 0)
  x.setCardinal(w, 'STEAM_INPUT_FOCUS', input ? 1 : 0)
}

/**
 * 藏起來 = 透明度屬性設 0(Steam 自己的疊層也這樣做),視窗保持映射:隱藏再顯示的視窗 gamescope 不一定接得到畫面(實測時有時無)。
 * gamescope 只在重新計算焦點時挑疊層視窗,改透明度不會觸發、寫標記屬性才會 → 顯示時重寫一次標記。
 * 直接換掉這個視窗的 hide / showInactive / isVisible,閒置隱藏等呼叫端不用分平台。
 */
function keepMapped (win: BrowserWindow, remark: () => void): void {
  const show = win.showInactive.bind(win)
  let shown = false
  const opacity = (on: boolean): void => {
    shown = on
    ownDisplay()?.setCardinal(win.getNativeWindowHandle().readUInt32LE(), '_NET_WM_WINDOW_OPACITY', on ? 0xffffffff : 0)
  }
  opacity(false)
  show()
  win.hide = () => { opacity(false) }
  win.showInactive = () => { opacity(true); remark(); win.emit('show') }
  win.isVisible = () => shown
}

class GamescopeOverlay {
  readonly events = new EventEmitter()
  targetBounds: Rect = { x: 0, y: 0, width: 0, height: 0 }
  targetHasFocus = false
  private win: BrowserWindow | undefined
  private title = ''
  private attached = false
  /** 前景狀態記過了 */
  private noted = false
  /** 鍵盤滑鼠目前交給 overlay */
  private input = false

  attachByTitle (win: BrowserWindow | undefined, title: string): void {
    this.win = win
    this.title = title
    if (win) {
      markWindow(win, false)
      keepMapped(win, () => { markWindow(win, this.input) })
    }
    const tick = (): void => {
      try { this.tick() } catch (e) { note('疊加層', 'fail', `更新失敗:${String(e)}`) }
    }
    setInterval(tick, TICK_MS)
    tick()
  }

  private tick (): void {
    const g = gameWindow(this.title)
    const b = g?.x.geometry(g.w)
    if (!g || !b) {
      if (!this.attached) return
      this.attached = this.noted = false
      note('遊戲視窗', 'wait', '遊戲視窗已關閉')
      this.setFocus(false)
      this.events.emit('detach', {})
      return
    }
    const changed = (['x', 'y', 'width', 'height'] as const).some(k => b[k] !== this.targetBounds[k])
    this.targetBounds = b
    if (!this.attached) {
      this.attached = true
      this.win?.setIgnoreMouseEvents(true)
      this.fit()
      this.events.emit('attach', { ...b, hasAccess: undefined, isFullscreen: true })
    } else if (changed) {
      this.fit()
      this.events.emit('moveresize', b)
    }
    const x = ownDisplay()
    const shown = x?.prop(x.root, 'GAMESCOPE_FOCUS_DISPLAY')?.toString('latin1').split('\0')[0] ?? null
    const focused = x?.cardinal(x.root, 'GAMESCOPE_FOCUSED_WINDOW') ?? null
    const on = gameFocused(focused, shown, g.w, g.x.name)
    if (on !== this.targetHasFocus || !this.noted) {
      this.noted = true
      note('遊戲前景', on ? 'ok' : 'wait', on ? '遊戲在前景' : `遊戲不在前景(gamescope 目前顯示 0x${(focused ?? 0).toString(16)} 在 ${shown ?? '不明'},Steam 編號 ${x?.cardinal(x.root, 'GAMESCOPE_FOCUSED_APP') ?? '不明'};遊戲是 0x${g.w.toString(16)} 在 ${g.x.name})`)
    }
    this.setFocus(on)
  }

  private setFocus (on: boolean): void {
    if (on === this.targetHasFocus) return
    this.targetHasFocus = on
    this.focusTarget()
    if (on) this.win?.showInactive()
    else this.win?.hide()
    this.events.emit(on ? 'focus' : 'blur', {})
  }

  private fit (): void {
    const d = screen.getPrimaryDisplay()
    this.win?.setBounds(d.bounds)
    const { width, height } = this.targetBounds
    const off = Math.abs(width / height - d.bounds.width / d.bounds.height)
    const x = ownDisplay()
    const id = this.win?.getNativeWindowHandle().readUInt32LE() ?? 0
    const marked = x?.cardinal(id, 'GAMESCOPE_EXTERNAL_OVERLAY') === 1
    const size = `遊戲 ${width}x${height}、畫面 ${d.bounds.width}x${d.bounds.height}(縮放 ${d.scaleFactor})、疊加層 0x${id.toString(16)}`
    note('疊加層', off > 0.02 || !marked ? 'fail' : 'ok', size + (marked ? '' : ';標記沒有寫進去,疊加層不會出現') + (off > 0.02 ? ';比例不同,標示位置會偏,請把遊戲解析度設成與畫面相同' : ''))
  }

  activateOverlay (): void {
    if (!this.win) return
    this.win.setIgnoreMouseEvents(false)
    markWindow(this.win, this.input = true)
    this.win.focus()
    setTimeout(() => { this.checkInput() }, INPUT_CHECK_MS)
  }

  /** 交出輸入後看 gamescope 有沒有真的換過來 */
  private checkInput (): void {
    const win = this.win
    if (!this.input || !win || win.isDestroyed()) return
    const x = ownDisplay()
    const keys = x?.prop(x.root, 'GAMESCOPE_KEYBOARD_FOCUS_DISPLAY')?.toString('latin1').split('\0')[0] ?? '不明'
    note('操作面板', win.isFocused() ? 'ok' : 'fail', `${win.isFocused() ? '面板拿到鍵盤滑鼠' : '面板沒有拿到鍵盤滑鼠'}(鍵盤目前在 ${keys},面板在 ${x?.name})`)
  }

  focusTarget (): void {
    if (!this.win) return
    this.win.setIgnoreMouseEvents(true)
    markWindow(this.win, this.input = false)
  }

  screenshot (): Buffer {
    return captureGame(this.title, this.targetBounds)
  }
}

export const gamescopeOverlay = new GamescopeOverlay()

/** 遊戲視窗的畫面(BGRA);大小要等於 `bounds`,不然呼叫端會當成尺寸不符 */
export function captureGame (title: string, bounds: { width: number, height: number }): Buffer {
  const g = gameWindow(title)
  try {
    if (!g) throw new Error('找不到遊戲視窗')
    const px = g.x.capture(g.w, bounds.width, bounds.height)
    note('擷取', 'ok', `${bounds.width}x${bounds.height},來自 ${g.x.name}`)
    return px
  } catch (e) {
    const b = g?.x.geometry(g.w)
    note('擷取', 'fail', `${(e as Error).message};要求 ${bounds.width}x${bounds.height},視窗 ${b ? `${b.width}x${b.height}` : '不明'}`)
    throw e
  }
}

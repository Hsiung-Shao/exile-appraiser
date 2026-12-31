// 移植自 Awakened PoE Trade `main/src/windowing/GameWindow.ts`(MIT)。
// exile-appraiser: attach 事件多印 log(含 game);多 onDetach(倉庫頁籤捲動放掉掛鉤)。
// 效能修正第 17 步加回 screenshot()(OCR 擷取;原本移植時因沒有 OCR 而去掉)。
import type { BrowserWindow } from 'electron'
import { EventEmitter } from 'events'
import type { AttachEvent } from 'electron-overlay-window'
import { captureGame } from '../linux/gamescope-overlay'
import { checkSender } from '../linux/keys'
import { isGamescope } from '../linux/session'
import { note } from '../linux/status'
import { OverlayController } from './overlay-controller'
import { macGameBounds } from './mac-game-bounds'

export interface GameWindow {
  on: (event: 'active-change', listener: (isActive: boolean) => void) => this
}
export class GameWindow extends EventEmitter {
  private _isActive = false
  private _isTracking = false
  private title = ''
  /** true = 面板開著但焦點刻意留在遊戲(OverlayWindow.holdGameFocus):遊戲取得焦點不算「回到遊戲」 */
  focusHeld = false

  // macOS 的 targetBounds 是含標題列的 point 外框 必須換成 mac client 的實體像素
  get bounds () { return process.platform === 'darwin' ? macGameBounds(OverlayController) : OverlayController.targetBounds }

  get isActive () { return this._isActive }

  set isActive (active: boolean) {
    if (this.isActive !== active) {
      this._isActive = active
      this.emit('active-change', this._isActive)
    }
  }

  get isTracking () { return this._isTracking }

  attach (window: BrowserWindow | undefined, title: string, game?: string) {
    if (!this._isTracking) {
      OverlayController.events.on('focus', () => { console.log('[overlay] 遊戲視窗 focus'); if (!this.focusHeld) this.isActive = true })
      OverlayController.events.on('blur', () => { console.log('[overlay] 遊戲視窗 blur'); this.isActive = false })
      OverlayController.events.on('detach', () => { console.log('[overlay] detach(遊戲視窗關閉)') })
      // attach log 只在這裡註冊一次(onAttach 有多處呼叫,放在它裡面會每次 attach 印多行)
      OverlayController.events.on('attach', (e: AttachEvent) => {
        console.log(`[overlay] attach hasAccess=${e.hasAccess} fullscreen=${e.isFullscreen} bounds=${e.x},${e.y} ${e.width}x${e.height}`)
        if (process.platform === 'linux') checkSender()
      })
      if (!isGamescope()) { // 遊戲模式由 gamescope-overlay.ts 記(那裡知道更多細節)
        OverlayController.events.on('attach', (e: AttachEvent) => { note('遊戲視窗', 'ok', `${e.width}x${e.height} 位置 ${e.x},${e.y}`); note('疊加層', 'ok', '已貼到遊戲視窗') })
        OverlayController.events.on('detach', () => { note('遊戲視窗', 'wait', '遊戲視窗已關閉') })
        OverlayController.events.on('focus', () => { note('遊戲前景', 'ok', '遊戲在前景') })
        OverlayController.events.on('blur', () => { note('遊戲前景', 'wait', '遊戲不在前景') })
      }
      console.log(`[overlay] attachByTitle "${title}"${game ? ` (game=${game})` : ''}`)
      this.title = title
      OverlayController.attachByTitle(window, title, { hasTitleBarOnMac: true })
      this._isTracking = true
    } else {
      // 原生碼只允許 attach 一次(windows.c 以 strcmp 比對單一標題);換標題/換遊戲由 main.ts 重新啟動處理
      console.log(`[overlay] 已在追蹤視窗;"${title}" 需重新啟動才生效`)
    }
  }

  /**
   * 目前 attach 的遊戲 client 區截圖(BGRA top-down,寬高 = 原生最後收到的 attach / moveresize bounds;Linux 由 X server 取;macOS throw)。
   * 呼叫端是 `ocr/capture.ts` `createOverlayClientCapture`(會驗尺寸 / 全黑,不行就退回 desktopCapturer)。
   */
  screenshot (): Buffer {
    return process.platform === 'linux' ? captureGame(this.title, this.bounds) : OverlayController.screenshot()
  }

  /** 遊戲視窗關閉(electron-overlay-window detach;不一定伴隨 blur)。倉庫頁籤捲動用來放掉 uiohook 掛鉤 */
  onDetach (cb: () => void) {
    OverlayController.events.on('detach', () => { cb() })
  }

  onAttach (cb: (hasAccess: boolean | undefined) => void) {
    OverlayController.events.on('attach', (e: AttachEvent) => { cb(e.hasAccess) })
  }

  /**
   * 第五輪 30.4:遊戲視窗取得 / 失去前景(electron-overlay-window 原生 focus / blur;套件自己的處理先跑,`targetHasFocus` 已更新)。
   * 與 `active-change` 不同:那個也會被 assertOverlayActive / assertGameActive 直接改,這裡只反映真正的前景變化
   */
  onFocusChange (cb: (focused: boolean) => void) {
    OverlayController.events.on('focus', () => { cb(true) })
    OverlayController.events.on('blur', () => { cb(false) })
  }

  /** 遊戲視窗目前在前景(electron-overlay-window `targetHasFocus`;它據此決定 overlay 視窗顯示與否) */
  get targetHasFocus (): boolean { return OverlayController.targetHasFocus }

  /** 第 30.2 步:遊戲視窗移動 / 縮放(含最小化還原;`targetBounds` 跟著變)。掃描被擋下時據此立刻重看 */
  onMoveresize (cb: () => void) {
    OverlayController.events.on('moveresize', () => { cb() })
  }
}

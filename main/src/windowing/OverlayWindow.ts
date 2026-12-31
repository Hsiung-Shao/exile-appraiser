// 移植自 Awakened PoE Trade `main/src/windowing/OverlayWindow.ts`(MIT)。
// exile-appraiser: WebSocket server → `send(channel, payload)`(webContents.send);BrowserWindow 由 main.ts 建立後傳入;
//               不開 webview、不自動開 DevTools;狀態變化印 log(開發/驗證用)。
// 第五輪 30.4:`isInteractable` 改成 getter / setter,改變時同步通知 `onInteractableChange`(main 的 overlay 閒置隱藏:
//               取得焦點前要先把被閒置隱藏的視窗顯示出來,所以 assertOverlayActive 先設旗標再 activateOverlay)。
// 2026-11-30 macOS:electron-overlay-window 把 overlay 設在 'screen-saver' 視窗層(attach / focus 時 `setAlwaysOnTop(true, 'screen-saver')`),
//               輸入法的候選字視窗層級比它低 → 在懸浮選單搜尋框打中文時候選字被蓋在 overlay 後面。
//               可互動期間降到 'floating'(仍在遊戲視窗之上),交還遊戲時恢復 'screen-saver'(`applyLevel`)。Windows 不動。
//               要等 overlay 真的取得焦點(window 'focus')才降:鎖定查價在面板還沒畫出來時就 activateOverlay,
//               同時降層級會在全螢幕遊戲下被蓋住(快速查價是面板先顯示、游標移開物品面板就直接消失了,所以沒事)。
import { BrowserWindow, dialog, screen } from 'electron'
import { OverlayController } from './overlay-controller'
import type { GameWindow } from './GameWindow'
import { boundsDrifted } from './overlay-bounds'
import type { FocusChangeEvent } from '@ipc/types'

export type SendToRenderer = (channel: string, payload?: unknown) => void

export class OverlayWindow {
  private _isInteractable = false
  /** 第五輪 30.4:可互動狀態改變(同步呼叫;main 的 OverlayIdleHider.setInteractable) */
  public onInteractableChange: ((v: boolean) => void) | null = null
  get isInteractable (): boolean { return this._isInteractable }
  set isInteractable (v: boolean) {
    if (this._isInteractable === v) return
    this._isInteractable = v
    if (!v) this.poeWindow.focusHeld = false
    this.onInteractableChange?.(v)
    if (process.platform === 'darwin') this.applyLevel()
  }

  /**
   * 置頂層級:macOS 可互動時 'floating'(輸入法候選字視窗才浮得上來,見檔頭),其他一律套件的 'screen-saver'。
   * 視窗再顯示(main.ts裡閒置隱藏的 showInactive)後也要呼叫,否則會被蓋回 'screen-saver'。
   */
  applyLevel () {
    if (this.window.isDestroyed()) return
    // windows 永遠 'screen-saver'
    const level = process.platform === 'darwin' && this._isInteractable && this.window.isFocused() ? 'floating' : 'screen-saver'
    this.window.setAlwaysOnTop(true, level)
    if (process.platform === 'darwin') console.log(`[overlay] macOS 視窗層 → ${level}`)
  }

  /**
   * overlay 的大小 / 位置跟遊戲 client 對不上就拉回來(套件只在遊戲移動 / 縮放時才設一次,被改掉就一直偏到重開)。
   * 只在 Windows:換算方式同套件的 updateOverlayBounds;macOS 的 targetBounds 含標題列,不在這裡處理。
   */
  restoreBounds (reason: string) {
    if (process.platform !== 'win32' || this.window.isDestroyed()) return
    const target = this.poeWindow.bounds
    if (!(target.width > 0 && target.height > 0)) return
    const want = screen.screenToDipRect(this.window, target)
    const now = this.window.getBounds()
    if (!boundsDrifted(now, want)) return
    console.warn(`[overlay] 視窗與遊戲對不上,拉回(${reason}):${now.x},${now.y} ${now.width}x${now.height} → ${want.x},${want.y} ${want.width}x${want.height}`)
    this.window.setBounds(want)
  }

  public wasUsedRecently = true
  private overlayKey: string = 'Shift + Space'
  private isOverlayKeyUsed = false

  constructor (
    public readonly window: BrowserWindow,
    private send: SendToRenderer,
    private poeWindow: GameWindow
  ) {
    this.poeWindow.on('active-change', this.handlePoeWindowActiveChange)
    this.poeWindow.onAttach(this.handleOverlayAttached)
    this.poeWindow.onFocusChange((focused) => {
      if (focused) this.restoreBounds('遊戲取得前景')
      // 套件在遊戲取得焦點時一律改成點擊穿透
      if (focused && this.poeWindow.focusHeld) this.window.setIgnoreMouseEvents(false)
    })
    this.window.webContents.on('before-input-event', this.handleExtraCommands)
    // exile-appraiser(2026-11-20 計時器切窗暫停):overlay 拿著焦點時切到別的視窗,遊戲早就不是 active → 沒有 focus-change。
    // 等 200 ms 讓「焦點還給遊戲」先完成(那條路會把 isInteractable 清掉),仍在外面才通知計時器;不改 overlay 狀態
    this.window.on('blur', () => {
      setTimeout(() => {
        if (this.isInteractable && !this.poeWindow.isActive && !this.poeWindow.focusHeld && !this.window.isDestroyed() && !this.window.isFocused()) this.send('timer-action', 'away')
      }, 200)
    })
    // 從別的視窗直接點回自己的面板(不是回遊戲)→ 繼續(審查 2026-11-20 第 2 輪)
    // macOS:取得焦點後才降到 'floating'(見檔頭)
    this.window.on('focus', () => {
      if (!this.isInteractable) return
      this.send('timer-action', 'back')
      if (process.platform === 'darwin') this.applyLevel()
    })
  }

  /**
   * 2026-12-21 手把:只拿鍵盤焦點、維持點擊穿透(`mouse: false`)。
   * 套件的 activateOverlay 會先 setIgnoreMouseEvents(false):游標下的視窗從遊戲換成 overlay、回遊戲時再換回來,
   * Windows 會替這種切換送「滑鼠移動」訊息,PoE2 1.0 收到就切回鍵盤介面(使用者回報;Alt+Tab 不會切 —— 游標下的視窗沒變)。
   * 手把操控介面不需要滑鼠,所以不改穿透狀態;實測 focus() 本身不產生任何鍵盤 / 滑鼠事件。
   */
  assertOverlayActive = (opts?: { mouse?: boolean }) => {
    // 2026-10-07:還沒 attachByTitle(第一次 host-config 之前)時 electron-overlay-window 的 activateOverlay 會 throw
    // 「You are using the library in tracking mode」→ main 行程錯誤框。例:啟動中又開一次程式(second-instance → showApp)。
    // 這時 overlay 還沒有內容可互動,略過即可
    if (!this.poeWindow.isTracking) {
      console.log('[overlay] assertOverlayActive 略過:尚未綁定遊戲視窗(attachByTitle 之前)')
      return
    }
    if (!this.isInteractable) {
      console.log('[overlay] assertOverlayActive → overlay 取得焦點(可點擊)')
      this.restoreBounds('overlay 取得焦點')
      this.isInteractable = true
      if (opts?.mouse === false && process.platform === 'win32') {
        // 套件 activateOverlay 的焦點部分(focusNext 讓它的 blur 處理不把 overlay 藏起來),不碰 setIgnoreMouseEvents
        ;(OverlayController as unknown as { focusNext?: string }).focusNext = 'overlay'
        this.window.focus()
      } else if (opts?.mouse !== false || process.platform !== 'linux') {
        // Linux 用手把操作時不換焦點:手把由我們獨占(linux/evdev.ts),而且焦點離開遊戲時
        // Steam 會把手把換成「桌面配置」(送鍵盤滑鼠),虛擬手把就沒有按鍵(2026-12-31 玩家錄製收到 0 次,○ 變成 Esc)
        OverlayController.activateOverlay()
      }
      this.poeWindow.isActive = false
    }
  }

  assertGameActive = () => {
    if (this.isInteractable) {
      console.log('[overlay] assertGameActive → 焦點還給遊戲')
      this.isInteractable = false
      OverlayController.focusTarget()
      this.poeWindow.isActive = true
    }
  }

  /**
   * Linux:面板維持開著、滑鼠照樣能點,只把焦點放在遊戲(錄製手把按鍵時;原因見 assertOverlayActive)。
   * 結束時遊戲還在前景才把焦點拿回來 —— 使用者可能已經切去別的視窗。
   */
  holdGameFocus = (on: boolean) => {
    if (process.platform !== 'linux' || this.poeWindow.focusHeld === on || (on && !this.isInteractable)) return
    console.log(`[overlay] 面板開著,焦點${on ? '留在遊戲' : '拿回面板'}`)
    this.poeWindow.focusHeld = on
    if (on) {
      OverlayController.focusTarget()
      this.window.setIgnoreMouseEvents(false)
    } else if (this.poeWindow.targetHasFocus) {
      OverlayController.activateOverlay()
    }
  }

  toggleActiveState = (opts?: { mouse?: boolean }) => {
    this.isOverlayKeyUsed = true
    if (this.isInteractable) {
      this.assertGameActive()
    } else {
      this.assertOverlayActive(opts)
    }
  }

  updateOpts (overlayKey: string, windowTitle: string, game?: string) {
    this.overlayKey = overlayKey
    this.poeWindow.attach(this.window, windowTitle, game)
  }

  /** 只改 overlay 焦點鍵(已 attach 後的 host-config 更新用,不再碰 attach)。 */
  setOverlayKey (overlayKey: string) {
    this.overlayKey = overlayKey
  }

  private handleExtraCommands = (event: Electron.Event, input: Electron.Input) => {
    if (input.type !== 'keyDown') return

    let { code, control: ctrlKey, shift: shiftKey, alt: altKey } = input

    if (code.startsWith('Key')) {
      code = code.slice('Key'.length)
    } else if (code.startsWith('Digit')) {
      code = code.slice('Digit'.length)
    }

    if (shiftKey && altKey) code = `Shift + Alt + ${code}`
    else if (ctrlKey && shiftKey) code = `Ctrl + Shift + ${code}`
    else if (ctrlKey && altKey) code = `Ctrl + Alt + ${code}`
    else if (altKey) code = `Alt + ${code}`
    else if (ctrlKey) code = `Ctrl + ${code}`
    else if (shiftKey) code = `Shift + ${code}`

    switch (code) {
      case 'Escape':
      case 'Ctrl + W': {
        console.log(`[overlay] overlay 內按 ${code} → 回遊戲`)
        event.preventDefault()
        if (!this.poeWindow.focusHeld) process.nextTick(this.assertGameActive) // 錄製手把中:這個 Esc 可能就是手把的 ○ / B
        break
      }
      case this.overlayKey: {
        event.preventDefault()
        process.nextTick(this.toggleActiveState)
        break
      }
    }
  }

  private noAccessBoxOpen = false
  /**
   * 遊戲以系統管理員身分執行、本程式沒有:Windows 不讓低權限程式送鍵 / 操作它,熱鍵一定沒用 → 說明怎麼處理。
   * ⚠ 不可用 dialog.showErrorBox:它是同步的,框沒關之前整個 main 停住(實測計時器、本機 HTTP 都不動),
   * 而框常被全螢幕的遊戲蓋住 → 使用者看到的是「熱鍵和系統匣的『在瀏覽器開啟設定』都沒反應」。遊戲上另有提示(main.ts onAttach)。
   */
  private handleOverlayAttached = (hasAccess?: boolean) => {
    if (hasAccess !== false) return
    console.error('[overlay] 遊戲以系統管理員身分執行,overlay 無法存取')
    if (this.noAccessBoxOpen) return
    this.noAccessBoxOpen = true
    dialog.showMessageBox({
      type: 'error',
      title: 'ExileAppraiser',
      message: 'Path of Exile 以系統管理員身分執行,熱鍵無法使用。\n' +
        'Path of Exile is running with administrator rights, so hotkeys cannot work.',
      detail: '請從系統匣結束 ExileAppraiser,再對捷徑按右鍵 →「以系統管理員身分執行」。\n' +
        'Quit ExileAppraiser from the tray, then right-click its shortcut and choose "Run as administrator".'
    }).catch((e: unknown) => { console.warn('[overlay] 權限說明顯示失敗', e) })
      .finally(() => { this.noAccessBoxOpen = false })
  }

  private handlePoeWindowActiveChange = (isActive: boolean) => {
    if (isActive && this.isInteractable) {
      this.isInteractable = false
    }
    const payload: FocusChangeEvent = {
      game: isActive,
      overlay: this.isInteractable,
      usingHotkey: this.isOverlayKeyUsed
    }
    console.log(`[overlay] focus-change game=${payload.game} overlay=${payload.overlay} usingHotkey=${payload.usingHotkey}`)
    this.send('focus-change', payload)
    this.isOverlayKeyUsed = false
  }
}

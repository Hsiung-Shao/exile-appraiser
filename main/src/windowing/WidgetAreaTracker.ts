// 移植自 Awakened PoE Trade `main/src/windowing/WidgetAreaTracker.ts`(MIT)。
// exile-appraiser: `OVERLAY->MAIN::track-area` 改成 `track(opts)`(main.ts 的 host-handlers 登錄表 'track-area' 呼叫);hide 走 send('hide-exclusive-widget')。
// 2026-10-01(效能修正第 5 步):uiohook 掛鉤只在追蹤期間開著 —— track() 加監聽時 acquire、removeListeners() 移除時 release
//(`uiohook-gate.ts`,歸零後延遲 stop)。`hookHeld` 保證一次追蹤只持有一份,track 先 removeListeners 再加也不洩漏 / 不重複 release。
import { type Rectangle, type Point, screen } from 'electron'
import { uIOhook, type UiohookMouseEvent } from 'uiohook-napi'
import type { OverlayWindow, SendToRenderer } from './OverlayWindow'
import type { TrackAreaOpts } from '@ipc/types'
import { dipToGame, overlayCursor } from '../cursor'
import { isGamescope } from '../linux/session'
import { uiohookGate, type UiohookGate } from '../uiohook-gate'

const OVERLAY_CURSOR_MS = 100

export class WidgetAreaTracker {
  private holdKey!: string
  private from!: Point
  private area!: Rectangle
  private closeThreshold!: number
  /** 這次追蹤是否持有 uiohook 掛鉤 */
  private hookHeld = false
  private overlayTimer: NodeJS.Timeout | undefined

  constructor (
    private send: SendToRenderer,
    private overlay: OverlayWindow,
    private gate: Pick<UiohookGate, 'acquire' | 'release'> = uiohookGate
  ) {}

  track (opts: TrackAreaOpts) {
    this.holdKey = opts.holdKey
    if (process.platform === 'win32') {
      this.closeThreshold = opts.closeThreshold * opts.dpr
      this.from = screen.dipToScreenPoint(opts.from)
      // NOTE: bug in electron accepting only integers
      this.area = screen.dipToScreenRect(null, {
        x: Math.round(opts.area.x),
        y: Math.round(opts.area.y),
        width: Math.round(opts.area.width),
        height: Math.round(opts.area.height)
      })
    } else if (process.platform === 'linux') {
      const { x, y, width, height } = opts.area
      const tl = dipToGame({ x: Math.round(x), y: Math.round(y) })
      const br = dipToGame({ x: Math.round(x + width), y: Math.round(y + height) })
      this.closeThreshold = opts.closeThreshold * (br.x - tl.x) / Math.max(1, width)
      this.from = dipToGame(opts.from)
      this.area = { x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y }
    } else {
      this.closeThreshold = opts.closeThreshold
      this.from = opts.from
      this.area = opts.area
    }
    console.log(`[tracker] track-area holdKey=${this.holdKey} threshold=${this.closeThreshold.toFixed(1)} from=${this.from.x},${this.from.y} area=${this.area.x},${this.area.y} ${this.area.width}x${this.area.height}`)

    this.removeListeners()
    uIOhook.addListener('mousemove', this.handleMouseMove)
    uIOhook.addListener('mousedown', this.handleMouseDown)
    this.hookHeld = true
    this.gate.acquire()
    if (isGamescope()) this.watchOverlayCursor()
  }

  /** SteamOS 遊戲模式:滑鼠交給 overlay 之後,遊戲那個畫面就收不到移動 → 改看 overlay 自己的游標;進過面板才算離開 */
  private watchOverlayCursor () {
    let entered = false
    this.overlayTimer = setInterval(() => {
      const p = this.overlay.isInteractable ? overlayCursor() : null
      if (!p) { entered = false; return }
      if (isPointInsideRect(p, this.area)) entered = true
      else if (entered) { this.removeListeners(); this.overlay.assertGameActive() }
    }, OVERLAY_CURSOR_MS)
  }

  removeListeners () {
    clearInterval(this.overlayTimer)
    uIOhook.removeListener('mousemove', this.handleMouseMove)
    uIOhook.removeListener('mousedown', this.handleMouseDown)
    if (this.hookHeld) {
      this.hookHeld = false
      this.gate.release()
    }
  }

  private readonly handleMouseMove = (e: UiohookMouseEvent) => {
    const modifier = e.ctrlKey ? 'Ctrl' : (e.altKey ? 'Alt' : undefined)
    if (!this.overlay.isInteractable && modifier !== this.holdKey) {
      const distance = Math.hypot(e.x - this.from.x, e.y - this.from.y)
      if (distance > this.closeThreshold) {
        console.log(`[tracker] 游標離開 ${distance.toFixed(1)}px > ${this.closeThreshold.toFixed(1)} → hide-exclusive-widget`)
        this.send('hide-exclusive-widget')
        this.removeListeners()
      }
    } else if (isPointInsideRect(e, this.area)) {
      this.overlay.assertOverlayActive()
    } else if (this.overlay.isInteractable) {
      this.removeListeners()
      this.overlay.assertGameActive()
    }
  }

  private readonly handleMouseDown = (e: UiohookMouseEvent) => {
    if (isPointInsideRect(e, this.area)) {
      this.removeListeners()
      this.overlay.assertOverlayActive()
    }
  }
}

function isPointInsideRect (point: Point, rect: Rectangle) {
  return (
    point.x > rect.x &&
    point.x < rect.x + rect.width &&
    point.y > rect.y &&
    point.y < rect.y + rect.height
  )
}

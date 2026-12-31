/**
 * 第五輪 30.1:不靠全域掛鉤偵測 Ctrl 有沒有按著(倉庫頁籤捲動只在「遊戲前景 + 按住 Ctrl」時才持有 uiohook 掛鉤)。
 * 需要時每 `POLL_MS` 讀一次 `GetAsyncKeyState`(`win-native.ts`),狀態改變才回報。
 *
 * 用不了(非 Windows、DLL 載入不了)→ `unavailable`:呼叫端退回「遊戲前景期間一直持有掛鉤」,功能不會因此失效。
 * 協定(與手把輪詢器共用 `CtrlProc`):收 `1` / `0` = 開始 / 停止;送 `ready` / `c1`(按著)/ `c0`(放開)。
 * 狀態機是純邏輯,輪詢器以 `spawn` 注入(測試 `main/test/ctrl-watch.test.ts` 用假的 + 假時鐘)。
 */
import { ctrlDown } from './linux/keys'
import { isCtrlDown } from './win-native'

/** 輪詢間隔;按下 Ctrl 到回報的最壞延遲 ≈ 50 ms + Windows 計時器刻度(15.6 ms),< 100 ms */
export const POLL_MS = 50
/** 等 `ready` 的上限 */
export const START_TIMEOUT_MS = 15_000
/** 不需要輪詢持續多久就關掉行程(釋放記憶體;下次需要再啟動) */
export const IDLE_EXIT_MS = 10 * 60_000
/** 啟動失敗 / 崩潰幾次後放棄(本次執行改為 unavailable) */
export const MAX_FAILURES = 3

/** stdout 一行 → 事件(其他內容忽略) */
export function parseCtrlLine (line: string): 'ready' | 'down' | 'up' | null {
  const s = line.trim()
  if (s === 'ready') return 'ready'
  if (s === 'c1') return 'down'
  if (s === 'c0') return 'up'
  return null
}

/** 對外狀態:`up` 也包含「還在啟動 / 沒在輪詢」;`unavailable` = 本次執行用不了(呼叫端退回舊行為) */
export type CtrlState = 'down' | 'up' | 'unavailable'

export interface CtrlProc {
  write: (line: string) => void
  kill: () => void
  /** stdout 逐行 */
  onLine: (fn: (line: string) => void) => void
  /** 行程結束(含啟動失敗) */
  onExit: (fn: (reason: string) => void) => void
}

export interface CtrlWatcherDeps {
  spawn?: () => CtrlProc
  platform?: NodeJS.Platform
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (t: unknown) => void
  log?: (msg: string) => void
}

/** 在主程式裡每 `POLL_MS` 讀一次 Ctrl(Windows `GetAsyncKeyState`,一次約 1 µs;Linux 問 X server);載入不了 → 丟例外 */
export function startCtrlPoller (down: () => boolean = process.platform === 'linux' ? ctrlDown() : isCtrlDown()): CtrlProc {
  let timer: NodeJS.Timeout | undefined
  let last: boolean | undefined
  const fns: Array<(l: string) => void> = []
  const emit = (l: string) => { for (const f of fns) f(l) }
  const poll = () => {
    const d = down()
    if (d !== last) { last = d; emit(d ? 'c1' : 'c0') }
  }
  const stop = () => { clearInterval(timer); timer = undefined; last = undefined }
  const first = setImmediate(() => { emit('ready') })
  return {
    write: (line) => { stop(); if (line === '1') { timer = setInterval(poll, POLL_MS); poll() } },
    kill: () => { clearImmediate(first); stop(); fns.length = 0 },
    onLine: (fn) => { fns.push(fn) },
    onExit: () => {}
  }
}

/**
 * Ctrl 狀態來源。`setWanted(true)` = 現在需要知道(遊戲前景 + 功能開著):沒有行程就啟動、送 `1`;
 * `setWanted(false)` → 送 `0`、狀態回 `up`、`IDLE_EXIT_MS` 後關行程。
 */
export class CtrlWatcher {
  private proc: CtrlProc | null = null
  private ready = false
  private wanted = false
  private failures = 0
  private _state: CtrlState = 'up'
  private startTimer: unknown = null
  private idleTimer: unknown = null
  private readonly listeners: Array<(s: CtrlState) => void> = []
  private readonly spawnFn: () => CtrlProc
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (t: unknown) => void
  private readonly log: (msg: string) => void

  constructor (deps: CtrlWatcherDeps = {}) {
    this.spawnFn = deps.spawn ?? startCtrlPoller
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = deps.clearTimer ?? ((t) => { clearTimeout(t as ReturnType<typeof setTimeout>) })
    this.log = deps.log ?? ((m) => { console.log(m) })
    if (!['win32', 'linux'].includes(deps.platform ?? process.platform)) this.fail('這個系統不支援')
  }

  get state (): CtrlState { return this._state }
  get running (): boolean { return this.proc != null }

  onState (fn: (s: CtrlState) => void): void { this.listeners.push(fn) }

  setWanted (on: boolean): void {
    if (this._state === 'unavailable') return
    if (this.wanted === on) return
    this.wanted = on
    if (on) {
      this.cancel('idle')
      if (!this.proc) this.start()
      else if (this.ready) this.proc.write('1')
    } else {
      this.setState('up')
      if (this.proc && this.ready) this.proc.write('0')
      this.cancel('idle')
      this.idleTimer = this.setTimer(() => { this.idleTimer = null; this.stop('閒置') }, IDLE_EXIT_MS)
    }
  }

  dispose (): void {
    this.wanted = false
    this.cancel('idle')
    this.stop('dispose')
  }

  private start (): void {
    let p: CtrlProc
    try {
      p = this.spawnFn()
    } catch (e) {
      this.onProcFailed(`spawn: ${(e as Error).message}`)
      return
    }
    this.proc = p
    this.ready = false
    p.onLine((line) => {
      if (this.proc !== p) return
      const ev = parseCtrlLine(line)
      if (ev === 'ready') {
        this.ready = true
        this.cancel('start')
        this.failures = 0
        this.log('[ctrl-watch] 輪詢器就緒')
        if (this.wanted) p.write('1')
      } else if (ev === 'down' || ev === 'up') {
        // 不需要時(送 0 之前已在路上的行)不回報
        if (this.wanted) this.setState(ev)
      }
    })
    p.onExit((reason) => {
      if (this.proc !== p) return
      this.proc = null
      this.ready = false
      this.cancel('start')
      this.onProcFailed(reason)
    })
    this.startTimer = this.setTimer(() => {
      this.startTimer = null
      if (this.proc !== p || this.ready) return
      this.proc = null
      p.kill()
      this.onProcFailed(`啟動逾時 ${START_TIMEOUT_MS} ms`)
    }, START_TIMEOUT_MS)
  }

  private onProcFailed (reason: string): void {
    this.failures++
    this.setState('up')
    if (this.failures >= MAX_FAILURES) { this.fail(reason); return }
    this.log(`[ctrl-watch] 輪詢器結束(${reason}),第 ${this.failures} 次`)
    if (this.wanted) this.start()
  }

  private fail (reason: string): void {
    this.log(`[ctrl-watch] 無法偵測 Ctrl(${reason}),倉庫頁籤捲動改為遊戲前景期間一直持有掛鉤(改版前行為)`)
    this.cancel('start'); this.cancel('idle')
    if (this.proc) { const p = this.proc; this.proc = null; p.kill() }
    this.setState('unavailable')
  }

  private stop (reason: string): void {
    this.cancel('start')
    if (!this.proc) return
    const p = this.proc
    this.proc = null
    this.ready = false
    p.kill()
    this.log(`[ctrl-watch] 關閉輪詢器(${reason})`)
  }

  private cancel (which: 'start' | 'idle'): void {
    const t = which === 'start' ? this.startTimer : this.idleTimer
    if (t == null) return
    this.clearTimer(t)
    if (which === 'start') this.startTimer = null
    else this.idleTimer = null
  }

  private setState (s: CtrlState): void {
    if (this._state === s) return
    this._state = s
    for (const f of this.listeners) f(s)
  }
}

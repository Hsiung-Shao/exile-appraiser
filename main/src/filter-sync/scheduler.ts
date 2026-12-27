/**
 * 過濾器同步的檢查時機(規格:EA 啟動時、偵測到遊戲啟動時、其他時間每 6 小時一次、玩家按「立即檢查」)。
 * 純邏輯:時鐘與計時器注入(測試用假時鐘)。沒配對(`enabled()` false)不排、不跑。
 * - 任何兩次檢查至少隔 60 秒(啟動時遊戲已開著 → 啟動與遊戲附著不連發兩次;立即檢查回剩幾毫秒);
 * - 每次檢查結束後,下一次定期檢查 = 結束時間 + 6 小時;
 * - 429 / 503:依 Retry-After 重試,同一串最多 3 次,不受 60 秒限制。
 */
import { CHECK_INTERVAL_MS, MAX_RETRIES, MIN_CHECK_GAP_MS } from './core'

export type CheckTrigger = 'startup' | 'game-start' | 'interval' | 'manual' | 'retry' | 'paired'

/** 一次檢查的結果:要不要依 Retry-After 再試 */
export interface CheckOutcome { retryAfterMs?: number }

export interface SchedulerDeps {
  now: () => number
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (h: unknown) => void
  enabled: () => boolean
  run: (trigger: CheckTrigger) => Promise<CheckOutcome>
  intervalMs?: number
  minGapMs?: number
}

export type RequestResult = { ok: true } | { ok: false, reason: 'disabled' | 'busy' | 'too-soon', waitMs?: number }

export class SyncScheduler {
  private lastRunAt: number | null = null
  private running = false
  private timer: unknown = null
  private timerKind: 'interval' | 'retry' | null = null
  private retries = 0
  private _nextAt: number | null = null

  constructor (private readonly d: SchedulerDeps) {}

  private get interval () { return this.d.intervalMs ?? CHECK_INTERVAL_MS }
  private get minGap () { return this.d.minGapMs ?? MIN_CHECK_GAP_MS }

  /** 下一次自動檢查(定期或重試)的時間;沒排 = null */
  get nextAt (): number | null { return this._nextAt }
  get busy (): boolean { return this.running }
  /** 「立即檢查」最早可以按的時間 */
  get manualReadyAt (): number | null { return this.lastRunAt == null ? null : this.lastRunAt + this.minGap }

  onStartup (): RequestResult { return this.request('startup') }
  onGameStart (): RequestResult { return this.request('game-start') }
  manual (): RequestResult { return this.request('manual') }
  /** 剛配對:不受 60 秒限制,馬上抓第一版 */
  onPaired (): RequestResult { return this.request('paired', true) }

  /** 玩家換了資料夾:不受 60 秒限制(否則剛啟動 / 剛配對就改會等 6 小時);伺服器要求稍後再試時照舊等 */
  onFolderChanged (): RequestResult {
    if (this.timerKind === 'retry') return { ok: false, reason: 'too-soon' }
    return this.request('manual', true)
  }

  /** 解除連結:清掉所有計時器 */
  stop (): void {
    this.clear()
    this.retries = 0
  }

  request (trigger: CheckTrigger, force = false): RequestResult {
    if (!this.d.enabled()) return { ok: false, reason: 'disabled' }
    if (this.running) return { ok: false, reason: 'busy' }
    const now = this.d.now()
    if (!force && this.lastRunAt != null && now - this.lastRunAt < this.minGap) {
      return { ok: false, reason: 'too-soon', waitMs: this.lastRunAt + this.minGap - now }
    }
    // 新的一串(不是重試):重試計數歸零
    if (trigger !== 'retry') this.retries = 0
    void this.exec(trigger)
    return { ok: true }
  }

  private clear (): void {
    if (this.timer != null) this.d.clearTimer(this.timer)
    this.timer = null
    this.timerKind = null
    this._nextAt = null
  }

  private arm (kind: 'interval' | 'retry', ms: number): void {
    this.clear()
    this.timerKind = kind
    this._nextAt = this.d.now() + ms
    this.timer = this.d.setTimer(() => {
      this.timer = null
      this.timerKind = null
      this._nextAt = null
      this.request(kind === 'retry' ? 'retry' : 'interval', kind === 'retry')
    }, ms)
  }

  private async exec (trigger: CheckTrigger): Promise<void> {
    this.running = true
    this.clear()
    let out: CheckOutcome = {}
    try {
      out = await this.d.run(trigger)
    } catch {
      out = {}
    } finally {
      this.running = false
      this.lastRunAt = this.d.now()
    }
    if (!this.d.enabled()) { this.stop(); return }
    if (out.retryAfterMs != null && this.retries < MAX_RETRIES) {
      this.retries++
      this.arm('retry', out.retryAfterMs)
      return
    }
    this.retries = 0
    this.arm('interval', this.interval)
  }

  /** 測試用 */
  get pendingKind (): 'interval' | 'retry' | null { return this.timerKind }
}

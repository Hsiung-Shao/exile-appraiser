/**
 * PoE1 / PoE2 自動切換的偵測器。
 *
 * 為何不「換綁」而是「寫設定 + 重啟」:`electron-overlay-window` 的原生碼(`src/lib/windows.c:176`)用 `strcmp`
 * 精確比對**單一**視窗標題,且 `OverlayController.attachByTitle` 每個行程只能呼叫一次 → 同一行程不能同時綁兩款遊戲、
 * 也不能改綁。所以偵測到要換遊戲時,把 config.json 的 `game` 改掉後 `app.relaunch()`(overlay 是透明視窗,重啟無感)。
 * 詳見 `docs/game-auto-switch.md`。
 *
 * 判定:每 2 秒向 Windows 查有沒有這兩個標題的視窗(`window-titles.ts`,2026-12-28 起;含最小化)。
 * 查不了時退回 `desktopCapturer.getSources({ types: ['window'] })` 取所有頂層視窗名稱(螢幕擷取功能,較重);
 * 某遊戲「存在」= 有名稱**完全等於** `windowTitleBy[game]` 的視窗(與原生碼的 strcmp 同語意)。
 * 目前遊戲不在、另一款在,**連續 2 次**成立才觸發;兩款都在或都不在 → 不動。
 * desktopCapturer 不列最小化視窗,候選成立時另以 PowerShell `Get-Process` 的 MainWindowTitle(含最小化)確認。
 *
 * 第 30.3 步(閒置降耗):兩款遊戲的視窗都不在清單裡時,列舉間隔退避 2 → 5 → 10 秒(`absentDelayMs`,上限 10 秒);
 * 清單裡有任一款(含候選成立的確認期)→ 回到每 2 秒,所以「連續 2 次」的切換條件與確認間隔不變。
 * 退避中收到前景相關訊號(`nudge()`:遊戲 attach / detach / 前景變化、系統喚醒 / 解鎖)→ 立刻查一次並重設退避。
 * 遊戲啟動後被偵測到的最壞延遲:退避上限 10 秒 + 第 2 次確認 2 秒 ≈ 12 秒(另加列舉 / PowerShell 確認本身的時間)。
 */
import { desktopCapturer } from 'electron'
import { execFile } from 'node:child_process'
import type { GameId } from '@ipc/types'
import { nativeFindTitles } from './window-titles'
import { PS_MODULE_PATH_LINE } from '../ps-modules'

export const GAMES: readonly GameId[] = ['poe1', 'poe2']
export const INTERVAL_MS = 2000
export const REQUIRED_HITS = 2
/** 第 30.3 步:兩款遊戲都不在時,連續第 1 / 2 / 3 次以上之後的下一次列舉間隔(上限 10 秒) */
export const ABSENT_BACKOFF_MS: readonly number[] = [2000, 5000, 10_000]
export const ABSENT_BACKOFF_MAX_MS = 10_000
/** 連續 `streak` 次「兩款都不在」之後,下一次列舉隔多久(0 = 有遊戲 / 剛重設 → 每 2 秒) */
export function absentDelayMs (streak: number): number {
  if (streak <= 0) return INTERVAL_MS
  return Math.min(ABSENT_BACKOFF_MAX_MS, ABSENT_BACKOFF_MS[Math.min(streak, ABSENT_BACKOFF_MS.length) - 1])
}
/** 視窗名稱清單裡有沒有任一款遊戲(標題完全相同;空標題不算) */
export function anyGamePresent (names: readonly string[], titles: Record<GameId, string>): boolean {
  return GAMES.some(g => titles[g] !== '' && names.includes(titles[g]))
}
/**
 * 否決(視窗只是最小化)結果的沿用時間(code review 第 B 批):
 * - `VETO_MIN_MS` 內一律沿用,不看視窗清單(無關視窗標題常常在變 —— 瀏覽器分頁、播放器 —— 只看簽章最壞每 2 秒 spawn 一次 PowerShell);
 * - 之後到 `VETO_MS` 為止,視窗清單(標題集合)與否決當時相同才沿用,清單變了就重查;
 * - 目前遊戲的視窗 detach(`invalidateVeto`,遊戲被關掉)→ 立即失效,不必等滿 10 秒才切換。
 */
export const VETO_MIN_MS = 10_000
export const VETO_MS = 60_000
/**
 * 「同名視窗但未附著」診斷:目前遊戲標題的視窗在清單裡、overlay 卻**持續**這麼久沒附著才記
 * (使用者 2026-10-15 裁定 60 秒:遊戲剛啟動到 overlay 附著的空檔不算;背景同名視窗仍抓得到)
 */
export const UNATTACHED_LOG_AFTER_MS = 60_000
/** 目前遊戲在前景而跳過列舉時,連續跳過這麼多次就強制完整列舉一次(防 focus 狀態殘留)。 */
const MAX_FOREGROUND_SKIPS = 15

/**
 * 第 29 步效能診斷(`perf/perf-monitor.ts`)讀的模組層級計數:視窗列舉(`getSources`)與 PowerShell 行程標題確認的累計次數。
 * 只有 `++`,不建物件、不開計時器;診斷關著也照常累加(成本可忽略)。
 */
export const detectorCounters = { enums: 0, processProbes: 0 }

export interface GameDetectorOpts {
  /** 目前綁定(overlay)或使用中(window)的遊戲。 */
  currentGame: () => GameId
  windowTitleBy: () => Record<GameId, string>
  onSwitch: (game: GameId) => void
  /**
   * overlay 模式下「目前綁定的遊戲視窗正在前景」。為 true 時視窗必定存在(且未最小化)→ 判定必為「不切換」,
   * 該 tick 跳過視窗列舉與 PowerShell。沒提供 / window 模式回 false。
   */
  isCurrentGameForeground?: () => boolean
  /** overlay 是否已附著到遊戲視窗(診斷用:標題在清單裡但沒附著 → 記一次 log)。沒提供 = 不診斷。 */
  isAttached?: () => boolean
  /** 測試注入:頂層視窗名稱 / 行程視窗標題 / 時鐘。 */
  listWindowNames?: (titles: readonly string[]) => Promise<string[]>
  processTitles?: () => Promise<string[] | null>
  now?: () => number
  /** 測試注入:計時器(預設全域 setTimeout / clearTimeout) */
  setTimeout?: (fn: () => void, ms: number) => unknown
  clearTimeout?: (h: unknown) => void
}

/** macOS:用 Accessibility(System Events)列出所有前台 app 的視窗標題(含最小化視窗), 失敗回 null。 */
const MAC_JXA = `
const se = Application('System Events');
const out = [];
for (const arr of se.processes.whose({ backgroundOnly: false }).windows.name()) {
  for (const n of arr) if (typeof n === 'string' && n !== '') out.push(n);
}
JSON.stringify(out);`
function macWindowTitles (): Promise<string[] | null> {
  return new Promise((resolve) => {
    execFile('osascript', ['-l', 'JavaScript', '-e', MAC_JXA],
      { timeout: 8000, encoding: 'utf8' },
      (err, stdout) => {
        if (err) { console.warn('[detect] osascript 取視窗標題失敗(檢查 輔助使用 權限)', err.message); resolve(null); return }
        try {
          const v: unknown = JSON.parse(stdout.trim())
          resolve(Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string') : null)
        } catch { resolve(null) }
      })
  })
}

/** `titles` = 要找的標題;Windows 上只回其中存在的 */
export async function listWindowNamesDefault (titles: readonly string[]): Promise<string[]> {
  const find = nativeFindTitles()
  if (find) return find(titles)
  if (process.platform === 'darwin') {
    const names = await macWindowTitles()
    if (names) return names
  }
  const sources = await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: { width: 0, height: 0 },
    fetchWindowIcons: false
  })
  return sources.map(s => s.name)
}

/** 視窗清單(標題集合)的簽章,順序與重複無關。 */
export function namesSignature (names: readonly string[]): string {
  return [...new Set(names)].sort().join('\0')
}

/** 純函式:給定視窗名稱清單,回傳「應切換到哪款遊戲」(不切換 → null)。 */
export function decideSwitch (names: readonly string[], current: GameId, titles: Record<GameId, string>): GameId | null {
  const present = (g: GameId) => titles[g] !== '' && names.includes(titles[g])
  const other = GAMES.find(g => g !== current)!
  // 兩款標題設成一樣就無從分辨,不動
  if (titles[current] === titles[other]) return null
  return !present(current) && present(other) ? other : null
}

/** 各行程主視窗標題(含最小化視窗)。失敗回 null(呼叫端退回只用 desktopCapturer)。 */
export function processWindowTitles (): Promise<string[] | null> {
  if (process.platform !== 'win32') return Promise.resolve(null)
  const script = PS_MODULE_PATH_LINE + '; [Console]::OutputEncoding=[Text.Encoding]::UTF8; [Diagnostics.Process]::GetProcesses() | ForEach-Object { $_.MainWindowTitle } | Where-Object { $_ }'
  return new Promise<string[] | null>((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 8000, encoding: 'utf8' },
      (err, stdout) => {
        if (err) { console.warn('[detect] 取行程視窗標題失敗,只用 desktopCapturer 判定', err.message); resolve(null); return }
        resolve(stdout.split(/\r?\n/).filter(Boolean))
      })
  }).catch((e: Error) => { console.warn('[detect] 啟動不了 PowerShell', e.message); return null })
}

export class GameDetector {
  private started = false
  private timer: unknown = null
  private busy = false
  private candidate: GameId | null = null
  private hits = 0
  private fired = false
  /** 最近一次「最小化否決」:當時的視窗清單簽章與時間。 */
  private veto: { sig: string, at: number } | null = null
  private fgSkips = 0
  /** 「同名視窗但未附著」診斷已記過(isAttached 變 true 後重設) */
  private unattachedLogged = false
  /** 「同名視窗在、overlay 沒附著」開始的時間(附著 / 標題不在 → null) */
  private unattachedSince: number | null = null
  /** 第 30.3 步:連續幾次列舉都沒有任何一款遊戲的視窗(退避用;有遊戲 / 前景跳過 / nudge 歸零) */
  private absentStreak = 0
  private readonly setT: (fn: () => void, ms: number) => unknown
  private readonly clearT: (h: unknown) => void

  constructor (private opts: GameDetectorOpts) {
    this.setT = opts.setTimeout ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearT = opts.clearTimeout ?? ((h) => { clearTimeout(h as NodeJS.Timeout) })
  }

  get running (): boolean { return this.started }

  /** 測試 / log:目前的退避次數與下一次列舉間隔 */
  get backoff (): { streak: number, nextMs: number } {
    return { streak: this.absentStreak, nextMs: absentDelayMs(this.absentStreak) }
  }

  start () {
    if (this.started) return
    console.log(`[detect] 啟動遊戲視窗偵測(每 ${INTERVAL_MS / 1000} 秒,兩款都不在時退避到 ${ABSENT_BACKOFF_MAX_MS / 1000} 秒;連續 ${REQUIRED_HITS} 次才切換)`)
    this.started = true
    this.fired = false
    this.absentStreak = 0
    this.schedule(INTERVAL_MS)
  }

  stop () {
    if (!this.started) return
    this.started = false
    if (this.timer != null) this.clearT(this.timer)
    this.timer = null
    this.candidate = null
    this.hits = 0
    this.fgSkips = 0
    this.absentStreak = 0
    this.unattachedSince = null // 停止期間沒觀察到 → 重新啟動後重新累計 60 秒
    console.log('[detect] 停止遊戲視窗偵測')
  }

  /**
   * 第 30.3 步:前景相關訊號(遊戲 attach / detach / 前景變化、系統喚醒 / 解鎖)。退避中 → 立刻查一次並重設退避;
   * 沒在退避(有遊戲視窗、每 2 秒照常查)→ 不動,不額外列舉。
   */
  nudge () {
    if (!this.started || this.absentStreak <= 0) return
    this.absentStreak = 0
    if (this.busy) return // 進行中的 tick 做完會用重設後的間隔排下一次
    if (this.timer != null) this.clearT(this.timer)
    this.schedule(0)
  }

  private schedule (ms: number) {
    this.timer = this.setT(() => {
      this.timer = null
      void this.tick().finally(() => {
        if (this.started && this.timer == null) this.schedule(absentDelayMs(this.absentStreak))
      })
    }, ms)
  }

  /**
   * 目前綁定的遊戲視窗 detach(視窗關閉)→ 「只是最小化」的否決立即失效,下一個 tick 重新確認
   * (最小化之後被關掉的情況,不必等 10 秒下限 / 60 秒沿用期滿)。
   */
  invalidateVeto () {
    if (this.veto) console.log('[detect] 遊戲視窗 detach,最小化否決作廢')
    this.veto = null
  }

  /** window 模式切完遊戲後繼續偵測(overlay 模式觸發後就重啟了)。 */
  rearm () {
    this.fired = false
    this.candidate = null
    this.hits = 0
    this.absentStreak = 0
  }

  /** 單次偵測(timer 呼叫;測試直接呼叫)。 */
  async tick () {
    if (this.busy || this.fired) return
    this.busy = true
    try {
      // 目前遊戲在前景 → 視窗必在 → 原判斷必為 null(並重置連續計數)。直接跳過列舉,計數照原行為重置。
      if (this.opts.isCurrentGameForeground?.() && this.fgSkips < MAX_FOREGROUND_SKIPS) {
        this.fgSkips++
        this.absentStreak = 0
        if (this.candidate) console.log(`[detect] 條件不再成立,取消切換到 ${this.candidate}`)
        this.candidate = null
        this.hits = 0
        return
      }
      this.fgSkips = 0
      const now = this.opts.now ?? Date.now
      detectorCounters.enums++
      const names = await (this.opts.listWindowNames ?? listWindowNamesDefault)(Object.values(this.opts.windowTitleBy()))
      const current = this.opts.currentGame()
      const titles = this.opts.windowTitleBy()
      // 診斷:目前遊戲標題在清單裡、overlay 卻持續 UNATTACHED_LOG_AFTER_MS 沒附著 → 可能是同名的其他視窗(只記一次;附著後重設)
      const attached = this.opts.isAttached?.()
      const titlePresent = titles[current] !== '' && names.includes(titles[current])
      if (attached !== false || !titlePresent) {
        this.unattachedSince = null
        if (attached === true) this.unattachedLogged = false
      } else if (this.unattachedSince == null) {
        this.unattachedSince = now()
      } else if (!this.unattachedLogged && now() - this.unattachedSince >= UNATTACHED_LOG_AFTER_MS) {
        this.unattachedLogged = true
        console.log(`[detect] 找到標題「${titles[current]}」的視窗但 overlay 沒附著(可能是同名的其他視窗),偵測維持每 2 秒`)
      }
      // 第 30.3 步:兩款都不在 → 退避 2 → 5 → 10 秒;有任一款(含候選確認期)→ 每 2 秒
      if (anyGamePresent(names, titles)) {
        this.absentStreak = 0
      } else {
        this.absentStreak++
        if (this.absentStreak === ABSENT_BACKOFF_MS.length) console.log(`[detect] 兩款遊戲的視窗都不在,列舉間隔退避到 ${ABSENT_BACKOFF_MAX_MS / 1000} 秒(遊戲 attach / 前景變化 / 系統喚醒時立刻重查)`)
      }
      let target = decideSwitch(names, current, titles)
      if (target != null) {
        // desktopCapturer 不列**最小化**的視窗(實測);全螢幕 PoE 切出去會最小化 → 誤判「目前遊戲不在」。
        // 候選成立時再用行程主視窗標題(含最小化)確認一次;只在候選時跑,平常不 spawn。
        // 確認後否決的:10 秒內一律沿用;之後「視窗清單(標題集合)不變」才沿用到 60 秒(視窗一直最小化時不必反覆 spawn PowerShell);
        // 遊戲視窗 detach 時 invalidateVeto() 立即作廢。
        const sig = namesSignature(names)
        const age = this.veto ? now() - this.veto.at : Infinity
        if (this.veto && age >= 0 && (age < VETO_MIN_MS || (this.veto.sig === sig && age < VETO_MS))) {
          target = null
        } else {
          this.veto = null
          detectorCounters.processProbes++
          const extra = await (this.opts.processTitles ?? processWindowTitles)()
          if (extra) {
            target = decideSwitch([...names, ...extra], current, titles)
            if (target == null) {
              console.log(`[detect] ${current} 視窗「${titles[current]}」只是最小化(行程視窗標題仍在),不切換`)
              this.veto = { sig, at: now() }
            }
          }
        }
      }
      if (target == null) {
        if (this.candidate) console.log(`[detect] 條件不再成立,取消切換到 ${this.candidate}`)
        this.candidate = null
        this.hits = 0
        return
      }
      if (this.candidate !== target) { this.candidate = target; this.hits = 0 }
      this.hits++
      console.log(`[detect] ${current} 視窗「${titles[current]}」不在、${target} 視窗「${titles[target]}」在(${this.hits}/${REQUIRED_HITS})`)
      if (this.hits >= REQUIRED_HITS) {
        this.fired = true
        console.log(`[detect] 偵測到 ${target} 視窗、${current} 不在 → 切換到 ${target}`)
        this.opts.onSwitch(target)
      }
    } catch (e) {
      console.error('[detect] 取視窗清單失敗', e)
    } finally {
      this.busy = false
    }
  }
}

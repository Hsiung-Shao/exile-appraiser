/**
 * PoE2 祭祀面板(恩賜之物)自動查價:找到獎勵格 → 用圖示認出每件物品(core `ritual/`)→ 送位置與物品給 renderer 畫價格。
 * 物品只看圖示、不送任何輸入;OCR 只用來確認獎勵格上方有「貢禮 / Tribute」。
 * - **沒有「貢禮」就不是祭祀面板**(GitHub issue #234:自己的商店格子一樣大,被當成祭祀面板、一直跳出清單):第一次找到與每次重讀都確認;
 *   辨識不能用時退回只看格子。實測 11 張真實面板 × 1080 / 1440 高全部讀得到,一次約 20 ms。
 * - 沒開面板:每 `RITUAL_IDLE_MS` 擷取一次找格線(畫面沒變就不找)。
 * - 顯示中:每 `RITUAL_SHOWN_MS` 確認格線還在。內容變了(重擲、延後、貢禮變少)→ 馬上請 renderer 收起徽章(`peek`),
 *   等畫面停下來(連續兩張相同)再用沒有自己徽章的畫面重讀。
 * - 重讀結果相同 = 只是畫面在動 → **只有那幾格**越隔越久才再看,避免徽章一直閃。不可整個面板一起延後:
 *   2026-12-28 使用者回報「重擲後卡在上一輪」就是這樣(先前的小變動把下次重讀往後推到 30 秒)。
 * - 游標停在某件獎勵上:遊戲說明框會蓋住別的格子 → 停滿 `RITUAL_HOVER_MS` 才只留那一件(快速掃過不跟著切換),期間不重讀。
 * - 面板還在不在:格線之外還要「原本的獎勵至少一件沒變」或「重找得到獎勵格」。只看格線不夠:換成別的畫面時碰巧有幾條直線就
 *   一直當成開著、不停重讀(2026-12-28 使用者的記錄:0 件、認不出 120 格,近兩分鐘)。游標停在獎勵位置上時也照樣檢查。
 * - 使用者框了區域(`region`)→ 只在框附近找,獎勵格不在框內就不算;沒框 = 自動找。
 * - 熱鍵 `refresh()`:不管有沒有看到變化,重找面板並重讀一次。按下當下就收起標籤,結果一律經 `onRefresh` 回報(main 顯示右下角提示):
 *   2026-12-29 使用者回報「熱鍵似乎沒有反應」——結果相同、找不到面板、被暫停、游標停在獎勵上時原本都沒有任何表示。
 */
import type { OcrRegion, RitualScanEvent, RuneshapeUiState } from '@ipc/types'
import { COLS, ROWS, cellRect, changedCells, findRitualGrid, gridInRegion, gridShare, panelPrint, ritualSearchRect, type Pixels, type RitualGrid } from '../../../core/src/ritual/grid'
import type { RitualMatcher, RitualReading } from '../../../core/src/ritual/read'
import { HOTKEY_HOLD_RETRY_MS, yieldToEvents } from '../hotkey-priority'
import { BLOCKED_FALLBACK_MS, frameDiff, isChanged, isLargeChange, type Fingerprint, type ScanCapture, type ScanClock, type ScanEnv } from './panel-scan'
import type { PhysRect } from './strategy'

export const RITUAL_IDLE_MS = 2000
export const RITUAL_SHOWN_MS = 400
export const RITUAL_CURSOR_MS = 50
/** 游標停在同一件(或離開)這麼久才切換徽章 */
export const RITUAL_HOVER_MS = 200
/** 顯示中:看得到的格線少於這個比例 = 面板關了(說明框蓋住一大塊時仍高於此) */
export const RITUAL_MIN_SHARE = 0.15
export const RITUAL_MISS_LIMIT = 2
/** 面板剛開還在淡入 → 有認不出的格子就再讀幾次才顯示 */
const FIRST_READ_TRIES = 3
const FIRST_READ_RETRY_MS = 300
/** 收起徽章後多久才看畫面(renderer 已回報畫完,再留幾幀) */
const PEEK_MS = 200
/** 等畫面停下來:每隔多久看一次、最多等多久 */
const SETTLE_MS = 150
const SETTLE_MAX_MS = 1200
/** 面板剛消失:可能只是左右移動(開了背包)→ 很快再找一次 */
const REFIND_MS = 300
/** 獎勵格上方那一條(格長):骰子、「1,037 貢禮」、沙漏 */
const HEADER_CELLS = 1.7
/** 重讀時上方文字讀不到,幾次才算面板不在 */
const HEADER_LIMIT = 2
const isTribute = (text: string): boolean => /[貢贡]|tr[i1l]bu/i.test(text)
/** 重讀結果相同的格:下次隔多久才再看(每次加倍) */
const NOISE_MIN_MS = 1000
const NOISE_MAX_MS = 8000

export type RitualBlock = 'disabled' | 'not-poe2' | 'not-overlay' | 'no-window' | 'game-inactive' | 'ui-open' | 'capture-black'
/** 停用 / 不是 PoE2 / 台服(沒有 poe.ninja 價格)→ 不排計時器,等設定改變 */
const IDLE_STOP: ReadonlySet<RitualBlock> = new Set<RitualBlock>(['disabled', 'not-poe2'])
const CLEARING: ReadonlySet<RitualBlock> = new Set<RitualBlock>(['disabled', 'not-poe2', 'not-overlay', 'no-window'])

export interface RitualScanConfig { enabled: boolean, game: string, region?: OcrRegion | null }

export function ritualBlock (cfg: RitualScanConfig, env: ScanEnv, ui: RuneshapeUiState): RitualBlock | null {
  if (!cfg.enabled) return 'disabled'
  if (cfg.game !== 'poe2') return 'not-poe2'
  if (!env.overlay) return 'not-overlay'
  if (!env.bounds || !(env.bounds.width > 0 && env.bounds.height > 0)) return 'no-window'
  if (!env.gameActive) return 'game-inactive'
  if (ui.panel || ui.settings || ui.picker) return 'ui-open'
  return null
}

/** 按了重新辨識的結果;`hover` = 游標停在獎勵上(說明框會蓋住別的格子),移開後才讀 */
export type RitualRefreshResult =
  | { kind: 'read', count: number }
  | { kind: 'hover' }
  | { kind: 'none', region: boolean }
  | { kind: 'blocked', block: RitualBlock }
  | { kind: 'error' }

export interface RitualScanDeps {
  clock?: ScanClock
  config: () => RitualScanConfig
  env: () => ScanEnv
  capture: (bounds: PhysRect) => Promise<ScanCapture>
  /** 擷取全黑(獨占全螢幕)還要等幾毫秒 */
  captureBlackMs?: () => number
  hotkeyHold?: () => boolean
  /** renderer 還沒畫完上一個事件 */
  drawPending?: () => boolean
  /** 圖示庫(第一次找到面板才讀;讀不到 = null) */
  matcher: () => RitualMatcher | null
  /** 游標(螢幕實體像素) */
  cursor: () => { x: number, y: number }
  send: (ev: RitualScanEvent) => void
  onRefresh?: (r: RitualRefreshResult) => void
  log?: (msg: string) => void
}

const REAL_CLOCK: ScanClock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => { clearTimeout(h as ReturnType<typeof setTimeout>) }
}

interface Shown {
  grid: RitualGrid
  client: { w: number, h: number }
  rewards: RitualScanEvent['rewards']
  /** 畫面上只留哪一件 */
  hover: number | null
  /** 游標現在在哪一件、從何時開始 */
  over: number | null
  overAt: number
  /** 讀這次內容時每格的顏色(當時沒有自己的徽章) */
  print: Float32Array
  /** 已請 renderer 收起徽章,等重讀;值 = 送出時間 */
  peekAt: number | null
  /** 收起後上一張畫面;與現在相同 = 停下來了 */
  settle: Float32Array | null
  /** 這次重讀是哪幾格引起的 */
  cause: number[]
  /** 每格:何時起才再看、連續幾次重讀都一樣 */
  quietUntil: Float64Array
  sameReads: Uint8Array
}

export type RitualTickResult = 'overlap' | 'blocked' | 'waiting' | 'unchanged' | 'none' | 'retry' | 'shown' | 'kept' | 'peek' | 'settling' | 'miss' | 'hidden' | 'error'

export class RitualScan {
  private readonly clock: ScanClock
  private timer: unknown = null
  private cursorTimer: unknown = null
  private running = false
  private ticking = false
  private lastError: string | null = null
  private ui: RuneshapeUiState = { panel: false, settings: false, picker: false }
  private block: RitualBlock | null = null
  private blackMs = 0
  private shown: Shown | null = null
  private idlePrint: { key: string, print: Fingerprint } | null = null
  private misses = 0
  private headerMisses = 0
  /** 辨識不能用只記一次 */
  private noOcr = false
  /** 目前的格子已判定不是祭祀(同一個畫面只記一次) */
  private notRitual = false
  private tries = 0
  /** 使用者按了重新辨識 */
  private forced = false
  /** 按了重新辨識、還沒回報結果 */
  private asked = false
  private seq = 0

  constructor (private readonly deps: RitualScanDeps) {
    this.clock = deps.clock ?? REAL_CLOCK
  }

  get showing (): boolean { return this.shown != null }

  start (firstDelayMs = 0): void {
    if (this.running) return
    this.running = true
    this.schedule(firstDelayMs)
  }

  stop (): void {
    this.running = false
    if (this.timer != null) this.clock.clearTimeout(this.timer)
    this.timer = null
    this.stopCursor()
  }

  /** 會改變 `ritualBlock` 結果的事情發生了 → 立刻重看 */
  poke (): void {
    if (this.running && !this.ticking) this.schedule(0)
  }

  /** 使用者按熱鍵:重找面板並重讀(游標停在獎勵上時等移開才讀) */
  refresh (): void {
    this.deps.log?.(`[ritual] 使用者要求重新辨識(${this.shown ? '顯示中' : this.block ? `暫停中:${this.block}` : '沒有面板'})`)
    this.forced = this.shown != null
    this.asked = true
    this.idlePrint = null
    this.tries = 0
    const sh = this.shown
    if (sh && !this.block) {
      this.trackCursor(sh, this.clock.now())
      if (sh.over != null) {
        this.deps.onRefresh?.({ kind: 'hover' })
      } else if (sh.hover == null && sh.peekAt == null) {
        this.beginPeek(sh, [], this.clock.now())
        if (this.running && !this.ticking) this.schedule(PEEK_MS)
        return
      }
    }
    this.poke()
  }

  private answer (r: RitualRefreshResult): void {
    if (!this.asked) return
    this.asked = false
    this.deps.onRefresh?.(r)
  }

  /** 請 renderer 收起徽章,之後用乾淨的畫面重讀 */
  private beginPeek (sh: Shown, cause: number[], now: number): void {
    sh.cause = cause
    sh.peekAt = now
    sh.settle = null
    this.emit()
  }

  /** 視窗事件:只在被擋下時才重看 */
  wake (): void { if (this.block) this.poke() }

  setUiState (s: RuneshapeUiState): void {
    this.ui = { panel: s.panel === true, settings: s.settings === true, picker: s.picker === true }
    this.poke()
  }

  private schedule (ms: number): void {
    if (this.timer != null) this.clock.clearTimeout(this.timer)
    this.timer = this.clock.setTimeout(() => {
      this.timer = null
      void this.tick().then(r => {
        if (!this.running || this.timer != null) return
        if (r === 'blocked') {
          if (this.block && IDLE_STOP.has(this.block)) return
          this.schedule(this.block === 'capture-black' ? Math.min(BLOCKED_FALLBACK_MS, this.blackMs) : BLOCKED_FALLBACK_MS)
        } else if (r === 'waiting') this.schedule(HOTKEY_HOLD_RETRY_MS)
        else if (r === 'retry') this.schedule(FIRST_READ_RETRY_MS)
        else if (r === 'peek') this.schedule(PEEK_MS)
        else if (r === 'settling') this.schedule(SETTLE_MS)
        else if (r === 'hidden') this.schedule(REFIND_MS)
        else this.schedule(this.shown ? RITUAL_SHOWN_MS : RITUAL_IDLE_MS)
      })
    }, ms)
  }

  /** 一次掃描(測試直接呼叫) */
  async tick (): Promise<RitualTickResult> {
    if (this.ticking) return 'overlap'
    this.ticking = true
    try {
      const r = await this.run()
      this.lastError = null
      return r
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      // 連續同一種錯誤只記一次,不然會把記錄洗掉
      if (message !== this.lastError) this.deps.log?.(`[ritual] 掃描失敗:${message}`)
      this.lastError = message
      this.answer({ kind: 'error' })
      return 'error'
    } finally {
      this.ticking = false
    }
  }

  private async run (): Promise<RitualTickResult> {
    const env = this.deps.env()
    this.blackMs = this.deps.captureBlackMs?.() ?? 0
    const block = ritualBlock(this.deps.config(), env, this.ui) ?? (this.blackMs > 0 ? 'capture-black' : null)
    if (block) {
      if (block !== this.block) this.deps.log?.(`[ritual] 暫停:${block}`)
      this.block = block
      this.idlePrint = null
      if (CLEARING.has(block)) this.hide(`停止:${block}`)
      this.answer({ kind: 'blocked', block })
      return 'blocked'
    }
    if (this.block) { this.block = null; this.deps.log?.('[ritual] 繼續掃描') }
    if (this.hold() || this.deps.drawPending?.()) return 'waiting'

    const cap = await this.deps.capture(env.bounds!)
    if (!cap.pixels) { this.answer({ kind: 'error' }); return 'error' }
    if (this.deps.hotkeyHold) {
      await yieldToEvents()
      if (this.hold()) return 'waiting'
    }
    const region = this.deps.config().region
    if (this.shown && region && !gridInRegion(this.shown.grid, region, cap.client)) this.hide('不在框選區域內')
    if (this.shown && (this.shown.client.w !== cap.client.w || this.shown.client.h !== cap.client.h)) this.hide('遊戲視窗大小改變')
    if (this.shown) return this.watch(cap, this.shown)
    const r = await this.find(cap)
    if (r === 'none' || r === 'unchanged') this.answer({ kind: 'none', region: region != null })
    return r
  }

  /** 要讓查價熱鍵先走。使用者按了重新辨識 → 這一次不讓:熱鍵常含 Ctrl,還按著會等到 1.5 秒 */
  private hold (): boolean {
    return !(this.asked && this.shown?.over == null) && this.deps.hotkeyHold?.() === true
  }

  private searchArea (cap: ScanCapture): PhysRect {
    return toImage(cap, ritualSearchRect(cap.client, this.deps.config().region))
  }

  private locate (p: Pixels, cap: ScanCapture): RitualGrid | null {
    const region = this.deps.config().region
    const grid = findRitualGrid(p, cap.client.h)
    return grid && region && !gridInRegion(grid, region, cap.client) ? null : grid
  }

  /** 獎勵格上方有「貢禮 / Tribute」;辨識不能用 = 不能判斷,當成有 */
  private async hasTribute (cap: ScanCapture, g: RitualGrid): Promise<boolean> {
    const rect = toImage(cap, { x: g.x, y: g.y - HEADER_CELLS * g.pitch, w: COLS * g.pitch, h: (HEADER_CELLS - 0.1) * g.pitch })
    if (rect.width < g.pitch || rect.height < g.pitch / 2) return true
    try {
      return (await cap.recognize(rect, 1)).lines.some(l => isTribute(l.text))
    } catch (e) {
      if (!this.noOcr) this.deps.log?.(`[ritual] 文字辨識不能用,只看格子判斷:${e instanceof Error ? e.message : String(e)}`)
      this.noOcr = true
      return true
    }
  }

  /** 沒顯示:找面板 */
  private async find (cap: ScanCapture): Promise<RitualTickResult> {
    const area = this.searchArea(cap)
    const key = `${cap.client.w}x${cap.client.h}@${cap.offset.x},${cap.offset.y}|${area.x},${area.width}`
    const print = cap.fingerprint(area)
    const prev = this.idlePrint?.key === key ? this.idlePrint.print : null
    this.idlePrint = { key, print }
    if (prev && !differs(prev, print)) return 'unchanged'
    const p = grab(cap, area)
    const grid = this.locate(p, cap)
    if (!grid) { this.tries = 0; this.notRitual = false; return 'none' }
    if (!await this.hasTribute(cap, grid)) {
      // 剛打開還在淡入時可能讀不到 → 多看幾次
      if (++this.tries < FIRST_READ_TRIES) { this.idlePrint = null; return 'retry' }
      this.tries = 0
      if (!this.notRitual) this.deps.log?.('[ritual] 格子像祭祀面板,但上方沒有「貢禮」→ 不是(商店、倉庫等)')
      this.notRitual = true
      return 'none'
    }
    this.notRitual = false
    if (this.hold()) { this.idlePrint = null; return 'waiting' }
    const matcher = this.deps.matcher()
    if (!matcher) return 'none'
    const t0 = performance.now()
    const reading = matcher.read(p, grid, cap.client.h)
    if (!reading.rewards.length || reading.unknownCells > 0) {
      if (++this.tries < FIRST_READ_TRIES) { this.idlePrint = null; return 'retry' }
    }
    this.tries = 0
    if (!reading.rewards.length) return 'none'
    this.misses = 0
    this.shown = {
      grid, client: { ...cap.client }, rewards: toRewards(grid, reading), hover: null, over: null, overAt: this.clock.now(),
      print: panelPrint(p, grid), peekAt: null, settle: null, cause: [],
      quietUntil: new Float64Array(COLS * ROWS), sameReads: new Uint8Array(COLS * ROWS)
    }
    this.forced = false
    this.logReading('找到祭祀面板', cap, grid, reading, performance.now() - t0)
    this.emit()
    this.startCursor()
    this.answer({ kind: 'read', count: this.shown.rewards.length })
    return 'shown'
  }

  /** 顯示中:面板還在嗎、內容變了嗎 */
  private async watch (cap: ScanCapture, sh: Shown): Promise<RitualTickResult> {
    const g = sh.grid
    const p = grab(cap, this.forced
      ? this.searchArea(cap)
      : toImage(cap, { x: g.x - g.pitch / 2, y: g.y - g.pitch / 2, w: (COLS + 1) * g.pitch, h: (ROWS + 1) * g.pitch }))
    const skip = (cap.maskRects ?? []).map(m => ({ x: m.x + cap.offset.x, y: m.y + cap.offset.y, w: m.w, h: m.h }))
    const print = panelPrint(p, g)
    const cells = changedCells(sh.print, print, g, skip)
    const open = gridShare(p, g, cap.client.h, skip) >= RITUAL_MIN_SHARE &&
      (anyUnchanged(sh, cells) || this.locate(this.forced ? p : grab(cap, this.searchArea(cap)), cap) != null)
    if (!open) {
      if (++this.misses < RITUAL_MISS_LIMIT) return 'miss'
      this.hide('面板關閉')
      return 'hidden'
    }
    this.misses = 0
    const now = this.clock.now()
    this.trackCursor(sh, now)
    // 說明框蓋著別的格子(剛移開時可能還沒消失)→ 先不看;已經收起的徽章也不放回來,內容可能已經不是那些了
    if (sh.over != null || sh.hover != null || now - sh.overAt < RITUAL_HOVER_MS) return sh.peekAt != null ? 'settling' : 'kept'
    if (sh.peekAt == null) {
      if (!this.forced && !cells.some(c => now >= sh.quietUntil[c])) return 'kept'
      this.beginPeek(sh, cells, now)
      return 'peek'
    }
    const still = sh.settle != null && !changedCells(sh.settle, print, g).length
    sh.settle = print
    if (!still && now - sh.peekAt < SETTLE_MAX_MS) return 'settling'
    const grid = this.forced ? this.locate(p, cap) ?? g : g
    if (!await this.hasTribute(cap, grid)) {
      if (++this.headerMisses < HEADER_LIMIT) return 'settling'
      this.hide('上方沒有「貢禮」')
      return 'hidden'
    }
    this.headerMisses = 0
    if (this.hold()) return 'waiting'
    this.reread(cap, sh, p, this.clock.now(), grid)
    return 'shown'
  }

  /** 徽章已收起、畫面停下來了 → 重讀 */
  private reread (cap: ScanCapture, sh: Shown, p: Pixels, now: number, grid: RitualGrid): void {
    const forced = this.forced
    this.forced = false
    sh.peekAt = null
    sh.grid = grid
    const matcher = this.deps.matcher()
    if (matcher) {
      const t0 = performance.now()
      const reading = matcher.read(p, sh.grid, cap.client.h)
      const rewards = toRewards(sh.grid, reading)
      sh.print = panelPrint(p, sh.grid)
      if (JSON.stringify(rewards) !== JSON.stringify(sh.rewards) || forced) {
        sh.quietUntil.fill(0)
        sh.sameReads.fill(0)
        this.logReading(forced ? '重新辨識' : '內容改變', cap, sh.grid, reading, performance.now() - t0)
      } else {
        for (const c of sh.cause) {
          sh.sameReads[c] = Math.min(sh.sameReads[c] + 1, 10)
          sh.quietUntil[c] = now + Math.min(NOISE_MAX_MS, NOISE_MIN_MS * 2 ** sh.sameReads[c])
        }
        this.deps.log?.(`[ritual] 畫面有變(${sh.cause.length} 格),重讀結果相同`)
      }
      sh.rewards = rewards
    }
    sh.hover = null
    sh.over = this.overIndex()
    sh.overAt = now
    this.emit()
    if (forced) this.answer({ kind: 'read', count: sh.rewards.length })
  }

  private hide (why: string): void {
    if (!this.shown) return
    const client = this.shown.client
    this.shown = null
    this.forced = false
    this.misses = 0
    this.headerMisses = 0
    this.idlePrint = null
    this.stopCursor()
    this.deps.log?.(`[ritual] 收起祭祀價格(${why})`)
    this.deps.send({ seq: ++this.seq, ts: this.clock.now(), reason: 'hide', client, rewards: [], hover: null })
  }

  private emit (): void {
    const sh = this.shown!
    this.deps.send({ seq: ++this.seq, ts: this.clock.now(), reason: 'show', client: sh.client, rewards: sh.rewards, panel: cellRect(sh.grid, 0, 0, COLS, ROWS), hover: sh.hover, ...(sh.peekAt != null ? { peek: true } : {}) })
  }

  /** 游標現在在哪一件獎勵上 */
  private overIndex (): number | null {
    const b = this.deps.env().bounds
    if (!this.shown || !b) return null
    const c = this.deps.cursor()
    const i = this.shown.rewards.findIndex(r => c.x - b.x >= r.x && c.x - b.x < r.x + r.w && c.y - b.y >= r.y && c.y - b.y < r.y + r.h)
    return i < 0 ? null : i
  }

  private trackCursor (sh: Shown, now: number): void {
    const over = this.overIndex()
    if (over !== sh.over) { sh.over = over; sh.overAt = now }
  }

  private startCursor (): void {
    this.stopCursor()
    this.cursorTimer = this.clock.setTimeout(() => {
      this.cursorTimer = null
      const sh = this.shown
      if (!sh || !this.running) return
      const now = this.clock.now()
      if (!this.block) this.trackCursor(sh, now)
      if (sh.peekAt == null && sh.over !== sh.hover && now - sh.overAt >= RITUAL_HOVER_MS) { sh.hover = sh.over; this.emit() }
      this.startCursor()
    }, RITUAL_CURSOR_MS)
  }

  private stopCursor (): void {
    if (this.cursorTimer != null) this.clock.clearTimeout(this.cursorTimer)
    this.cursorTimer = null
  }

  private logReading (what: string, cap: ScanCapture, g: RitualGrid, r: RitualReading, ms: number): void {
    const list = r.rewards.map(x => `${x.col},${x.row} ${x.items.join(' / ')} ${x.score.toFixed(2)}${x.deferred ? ' 延後' : x.grey ? ' 灰' : ''}`).join(';')
    this.deps.log?.(`[ritual] ${what}(client ${cap.client.w}×${cap.client.h},第一格 ${Math.round(g.x)},${Math.round(g.y)},格長 ${g.pitch.toFixed(1)},${Math.round(ms)} ms):${r.rewards.length} 件${r.unknownCells ? `、認不出 ${r.unknownCells} 格` : ''}:${list}`)
  }
}

const differs = (a: Fingerprint, b: Fingerprint): boolean => isChanged(frameDiff(a, b)) || isLargeChange(a, b)

/** client 範圍 → 擷取影像範圍 */
function toImage (cap: ScanCapture, r: { x: number, y: number, w: number, h: number }): PhysRect {
  const x = Math.max(0, Math.floor(r.x - cap.offset.x)); const y = Math.max(0, Math.floor(r.y - cap.offset.y))
  return { x, y, width: Math.min(cap.size.w, Math.ceil(r.x - cap.offset.x + r.w)) - x, height: Math.min(cap.size.h, Math.ceil(r.y - cap.offset.y + r.h)) - y }
}
/** 原本的獎勵至少還有一件(有一格)跟上次讀的時候一樣 */
function anyUnchanged (sh: Shown, changed: number[]): boolean {
  const set = new Set(changed); const g = sh.grid
  return sh.rewards.some(r => {
    const c0 = Math.round((r.x - g.x) / g.pitch); const r0 = Math.round((r.y - g.y) / g.pitch)
    for (let y = r0; y < r0 + Math.round(r.h / g.pitch); y++) for (let x = c0; x < c0 + Math.round(r.w / g.pitch); x++) if (!set.has(y * COLS + x)) return true
    return false
  })
}

function grab (cap: ScanCapture, area: PhysRect): Pixels {
  const p = cap.pixels!(area)
  return { data: p.data, width: p.width, height: p.height, channels: p.channels, bgr: true, x: p.x + cap.offset.x, y: p.y + cap.offset.y }
}

function toRewards (g: RitualGrid, r: RitualReading): RitualScanEvent['rewards'] {
  return r.rewards.map(x => ({ ...cellRect(g, x.col, x.row, x.w, x.h), items: x.items, unique: x.unique, ...(x.deferred ? { deferred: true } : {}) }))
}

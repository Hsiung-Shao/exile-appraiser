/**
 * 2026-12-21 使用者要求:熱鍵可以設定成手把按鍵(查價、鎖定查價、懸浮選單)。
 *
 * 讀法同 `ctrl-watch.ts`:常駐 PowerShell + `Add-Type` C# 輪詢 XInput(`XInputGetState`),只有按鍵組合改變才印一行。
 * - Electron `globalShortcut` / uiohook 都收不到手把;Chromium Gamepad API 只給有焦點的頁面(overlay 平常沒焦點、閒置還會藏起來)。
 * - XInput = Xbox 手把;PS / Switch 手把經 Steam Input 或 DS4Windows 轉成 XInput 也收得到。直接用 DirectInput 的手把收不到。
 * - 只在「overlay 模式 + 有設定手把按鍵 + 遊戲在前景」或設定頁正在錄製時輪詢;其他時候停在 WaitHandle 上,10 分鐘不需要就關掉行程。
 * - 沒插手把的槽位每 2 秒才檢查一次(XInputGetState 對沒連接的槽位很慢)。
 * - 不送任何輸入、不裝掛鉤。用不了(沒有 PowerShell、沒有 XInput DLL)→ `unavailable`,鍵盤熱鍵照常。
 *
 * 協定:stdout `ready` / `m<十進位遮罩>`;stdin `1`(開始輪詢,馬上回報目前組合)/ `0`(停止)。
 * 純邏輯(按鍵名稱 ↔ 遮罩、組合觸發判斷、輪詢器狀態機)有測試 `main/test/gamepad.test.ts`(假行程 + 假時鐘)。
 */
import { spawnPsPoller, START_TIMEOUT_MS, IDLE_EXIT_MS, MAX_FAILURES, type CtrlProc } from './ctrl-watch'

/** XInput `wButtons` 位元;LT / RT 是類比板機,超過門檻當成按下,放在 16 / 17 位 */
export const GAMEPAD_BUTTONS = [
  ['LB', 0x0100], ['RB', 0x0200], ['LT', 0x10000], ['RT', 0x20000],
  ['A', 0x1000], ['B', 0x2000], ['X', 0x4000], ['Y', 0x8000],
  ['Back', 0x0020], ['Start', 0x0010], ['LS', 0x0040], ['RS', 0x0080],
  ['Up', 0x0001], ['Down', 0x0002], ['Left', 0x0004], ['Right', 0x0008]
] as const

export type GamepadButton = typeof GAMEPAD_BUTTONS[number][0]

/** 可以綁手把的動作(與鍵盤熱鍵同一個動作) */
export const GAMEPAD_ACTIONS = ['price', 'priceLocked', 'menu'] as const
export type GamepadAction = typeof GAMEPAD_ACTIONS[number]
export type GamepadBindings = Partial<Record<GamepadAction, string>>

/** 輪詢間隔:按下到觸發最壞約 30 ms + 計時器刻度 + 管線 */
export const GAMEPAD_POLL_MS = 30
/** 板機按下門檻(0–255) */
export const TRIGGER_THRESHOLD = 100

export const GAMEPAD_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -TypeDefinition @'",
  'using System;',
  'using System.Runtime.InteropServices;',
  'using System.Threading;',
  'public static class PpzPad {',
  '  [StructLayout(LayoutKind.Sequential)] public struct Pad { public ushort b; public byte lt; public byte rt; public short lx; public short ly; public short rx; public short ry; }',
  '  [StructLayout(LayoutKind.Sequential)] public struct St { public uint packet; public Pad pad; }',
  '  [DllImport("xinput1_4.dll", EntryPoint = "XInputGetState")] static extern int Get14(int i, out St s);',
  '  [DllImport("xinput9_1_0.dll", EntryPoint = "XInputGetState")] static extern int Get910(int i, out St s);',
  '  static bool old = false;',
  '  static int Get(int i, out St s) { if (!old) { try { return Get14(i, out s); } catch (DllNotFoundException) { old = true; } } return Get910(i, out s); }',
  '  static volatile bool on = false;',
  '  static volatile bool quit = false;',
  '  static readonly AutoResetEvent wake = new AutoResetEvent(false);',
  '  public static void Run(int ms, int trig) {',
  '    var reader = new Thread(() => {',
  '      string l;',
  '      while ((l = Console.In.ReadLine()) != null) { l = l.Trim(); if (l == "1") on = true; else if (l == "0") on = false; wake.Set(); }',
  '      quit = true; wake.Set();',
  '    });',
  '    reader.IsBackground = true; reader.Start();',
  '    St probe; Get(0, out probe);',
  '    Console.Out.WriteLine("ready"); Console.Out.Flush();',
  '    long last = -1; var conn = new bool[4]; var next = new DateTime[4];',
  '    while (!quit) {',
  '      if (!on) { last = -1; wake.WaitOne(); continue; }',
  '      long mask = 0; var now = DateTime.UtcNow;',
  '      for (int i = 0; i < 4; i++) {',
  '        if (!conn[i] && now < next[i]) continue;',
  '        St s; int r = Get(i, out s);',
  '        if (r != 0) { conn[i] = false; next[i] = now.AddSeconds(2); continue; }',
  '        conn[i] = true;',
  '        mask |= s.pad.b; if (s.pad.lt > trig) mask |= 0x10000; if (s.pad.rt > trig) mask |= 0x20000;',
  '      }',
  '      if (mask != last) { last = mask; Console.Out.WriteLine("m" + mask); Console.Out.Flush(); }',
  '      wake.WaitOne(ms);',
  '    }',
  '  }',
  '}',
  "'@",
  `[PpzPad]::Run(${GAMEPAD_POLL_MS}, ${TRIGGER_THRESHOLD})`
].join('\n')

/** stdout 一行 → 事件 */
export function parseGamepadLine (line: string): { type: 'ready' } | { type: 'mask', mask: number } | null {
  const s = line.trim()
  if (s === 'ready') return { type: 'ready' }
  const m = /^m(\d+)$/.exec(s)
  return m ? { type: 'mask', mask: Number(m[1]) } : null
}

const BY_NAME = new Map<string, number>(GAMEPAD_BUTTONS.map(([n, bit]) => [n.toLowerCase(), bit]))

/** `"LB + RB + A"` → 遮罩;有不認得的按鍵或空字串 → 0(不綁) */
export function comboMask (combo: string | undefined): number {
  if (!combo) return 0
  let mask = 0
  for (const part of combo.split('+').map(s => s.trim().toLowerCase()).filter(Boolean)) {
    const bit = BY_NAME.get(part)
    if (bit == null) return 0
    mask |= bit
  }
  return mask
}

/** 遮罩 → 固定順序的文字(`GAMEPAD_BUTTONS` 的順序;肩鍵在前) */
export function maskToCombo (mask: number): string {
  return GAMEPAD_BUTTONS.filter(([, bit]) => (mask & bit) === bit).map(([n]) => n).join(' + ')
}

/** 設定值正規化(大小寫、順序、空白);不認得 → '' */
export function normGamepadCombo (combo: unknown): string {
  return typeof combo === 'string' ? maskToCombo(comboMask(combo)) : ''
}

/**
 * 組合觸發:某個組合的按鍵「這一刻剛好全部按下」才觸發(按著不重複觸發)。
 * 同時成立好幾個組合(LB + A 與 LB + RB + A)→ 只觸發按鍵最多的那些,避免按大組合時連小組合一起觸發。
 */
export function newlyPressed (bindings: GamepadBindings, prev: number, mask: number): GamepadAction[] {
  const hits: Array<{ action: GamepadAction, bits: number }> = []
  for (const action of GAMEPAD_ACTIONS) {
    const c = comboMask(bindings[action])
    if (!c) continue
    if ((mask & c) === c && (prev & c) !== c) hits.push({ action, bits: popcount(c) })
  }
  const most = Math.max(0, ...hits.map(h => h.bits))
  return hits.filter(h => h.bits === most).map(h => h.action)
}

function popcount (n: number): number {
  let c = 0
  for (let x = n; x; x &= x - 1) c++
  return c
}

/**
 * 錄製:從第一個按鍵按下起,記住同時按著最多的組合;全部放開時結束。
 * 回傳 `{ live, done }`:`live` = 目前畫面要顯示的組合,`done` = 完成的組合(還沒完成為 null)。
 */
export function recordStep (state: { best: number }, mask: number): { live: string, done: string | null } {
  if (mask) {
    if (popcount(mask) >= popcount(state.best)) state.best = mask
    return { live: maskToCombo(state.best), done: null }
  }
  const done = state.best ? maskToCombo(state.best) : null
  return { live: done ?? '', done }
}

export type GamepadState = 'idle' | 'ready' | 'unavailable'

export interface GamepadWatcherDeps {
  spawn?: () => CtrlProc
  platform?: NodeJS.Platform
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (t: unknown) => void
  log?: (msg: string) => void
}

/** 手把輪詢器的行程管理(與 `CtrlWatcher` 同一套:需要才輪詢、閒置關行程、失敗 3 次放棄) */
export class GamepadWatcher {
  private proc: CtrlProc | null = null
  private ready = false
  private wanted = false
  private failures = 0
  private _state: GamepadState = 'idle'
  private startTimer: unknown = null
  private idleTimer: unknown = null
  private readonly maskFns: Array<(mask: number) => void> = []
  private readonly spawnFn: () => CtrlProc
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (t: unknown) => void
  private readonly log: (msg: string) => void

  constructor (deps: GamepadWatcherDeps = {}) {
    this.spawnFn = deps.spawn ?? (() => spawnPsPoller(GAMEPAD_SCRIPT))
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = deps.clearTimer ?? ((t) => { clearTimeout(t as ReturnType<typeof setTimeout>) })
    this.log = deps.log ?? ((m) => { console.log(m) })
    if ((deps.platform ?? process.platform) !== 'win32') this.fail('不是 Windows')
  }

  get state (): GamepadState { return this._state }
  get running (): boolean { return this.proc != null }

  /** 按鍵組合改變(只在需要輪詢期間) */
  onMask (fn: (mask: number) => void): void { this.maskFns.push(fn) }

  setWanted (on: boolean): void {
    if (this._state === 'unavailable' || this.wanted === on) return
    this.wanted = on
    if (on) {
      this.cancel('idle')
      if (!this.proc) this.start()
      else if (this.ready) this.proc.write('1')
    } else {
      if (this.proc && this.ready) this.proc.write('0')
      this.emit(0)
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
      const ev = parseGamepadLine(line)
      if (ev?.type === 'ready') {
        this.ready = true
        this.failures = 0
        this.cancel('start')
        this._state = 'ready'
        this.log('[gamepad] 手把輪詢器就緒')
        if (this.wanted) p.write('1')
      } else if (ev?.type === 'mask' && this.wanted) {
        this.emit(ev.mask)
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

  private emit (mask: number): void { for (const f of this.maskFns) f(mask) }

  private onProcFailed (reason: string): void {
    this.failures++
    this.emit(0)
    if (this.failures >= MAX_FAILURES) { this.fail(reason); return }
    this.log(`[gamepad] 手把輪詢器結束(${reason}),第 ${this.failures} 次`)
    if (this.wanted) this.start()
  }

  private fail (reason: string): void {
    this.log(`[gamepad] 無法讀取手把(${reason}),手把按鍵不會觸發;鍵盤熱鍵照常`)
    this.cancel('start'); this.cancel('idle')
    if (this.proc) { const p = this.proc; this.proc = null; p.kill() }
    this._state = 'unavailable'
  }

  private stop (reason: string): void {
    this.cancel('start')
    if (!this.proc) return
    const p = this.proc
    this.proc = null
    this.ready = false
    this._state = 'idle'
    p.kill()
    this.log(`[gamepad] 關閉手把輪詢器(${reason})`)
  }

  private cancel (which: 'start' | 'idle'): void {
    const t = which === 'start' ? this.startTimer : this.idleTimer
    if (t == null) return
    this.clearTimer(t)
    if (which === 'start') this.startTimer = null
    else this.idleTimer = null
  }
}

/**
 * 手把熱鍵:綁定 + 遊戲前景 + 錄製 → 要不要輪詢;組合成立 → 動作;錄製中 → 把目前組合交給設定頁。
 */
export class GamepadHotkeys {
  private bindings: GamepadBindings = {}
  private gameActive = false
  private recording: { best: number } | null = null
  private recordTimer: unknown = null
  private prev = 0

  constructor (private readonly deps: {
    watcher: Pick<GamepadWatcher, 'setWanted' | 'onMask' | 'state'>
    onAction: (action: GamepadAction) => void
    /** 錄製中目前的組合(`done` = 錄好了) */
    onRecord: (e: { live: string, done: boolean, unavailable?: boolean }) => void
    setTimer?: (fn: () => void, ms: number) => unknown
    clearTimer?: (t: unknown) => void
  }) {
    deps.watcher.onMask((mask) => { this.onMask(mask) })
  }

  setBindings (b: GamepadBindings | undefined): void {
    const next: GamepadBindings = {}
    for (const a of GAMEPAD_ACTIONS) { const c = normGamepadCombo(b?.[a]); if (c) next[a] = c }
    this.bindings = next
    this.sync()
  }

  setGameActive (on: boolean): void {
    this.gameActive = on
    this.sync()
  }

  get hasBindings (): boolean { return GAMEPAD_ACTIONS.some(a => this.bindings[a]) }

  /** 設定頁「錄製」:開始(最多 15 秒)/ 取消 */
  record (on: boolean): void {
    this.stopRecordTimer()
    if (!on) { this.recording = null; this.sync(); return }
    if (this.deps.watcher.state === 'unavailable') { this.deps.onRecord({ live: '', done: true, unavailable: true }); return }
    this.recording = { best: 0 }
    const set = this.deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.recordTimer = set(() => { this.recordTimer = null; this.recording = null; this.deps.onRecord({ live: '', done: true }); this.sync() }, 15_000)
    this.sync()
  }

  private stopRecordTimer (): void {
    if (this.recordTimer == null) return
    ;(this.deps.clearTimer ?? ((t) => { clearTimeout(t as ReturnType<typeof setTimeout>) }))(this.recordTimer)
    this.recordTimer = null
  }

  private sync (): void {
    this.deps.watcher.setWanted(this.recording != null || (this.hasBindings && this.gameActive))
  }

  private onMask (mask: number): void {
    const prev = this.prev
    this.prev = mask
    if (this.recording) {
      // 錄製開始前就按著的鍵先放開才算(避免把剛才按的鍵錄進去)
      if (!this.recording.best && prev && mask) return
      const r = recordStep(this.recording, mask)
      this.deps.onRecord({ live: r.live, done: r.done != null })
      if (r.done != null) { this.stopRecordTimer(); this.recording = null; this.sync() }
      return
    }
    if (!this.gameActive) return
    for (const action of newlyPressed(this.bindings, prev, mask)) this.deps.onAction(action)
  }
}

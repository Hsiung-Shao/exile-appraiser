/**
 * 2026-12-21 使用者要求:熱鍵可以設定成手把按鍵(查價、鎖定查價、懸浮選單);使用者裁定一定要支援 DS4。
 *
 * 讀法同 `ctrl-watch.ts`:常駐 PowerShell + `Add-Type` C#,只有按鍵組合改變才印一行。
 * - Electron `globalShortcut` / uiohook 都收不到手把;Chromium Gamepad API 只給有焦點的頁面(overlay 平常沒焦點、閒置還會藏起來)。
 * - Xbox 手把:輪詢 XInput(`XInputGetState`)。
 * - PS4 / PS5 手把(DS4、DualSense,USB 或藍牙):直接讀 HID 輸入報告(SetupDi 找 VID 054C 的裝置 → 共用讀寫開啟 → 每支一個執行緒 ReadFile),
 *   不需要 Steam Input / DS4Windows,也不影響遊戲或 Steam 讀同一支手把;按鍵兩個位元組送給 TS 換成與 Xbox 相同位置的按鍵(`sonyMask`)。
 *   被 DS4Windows 獨占時開不了 → 改讀它轉出的 XInput。其他 DirectInput 手把(Switch Pro 等)不支援。
 * - 只在「overlay 模式 + 有設定手把按鍵 + 遊戲在前景」或設定頁正在錄製時輪詢;其他時候停在 WaitHandle 上,10 分鐘不需要就關掉行程。
 * - 沒插手把的槽位每 2 秒才檢查一次(XInputGetState 對沒連接的槽位很慢)。
 * - 不送任何輸入、不裝掛鉤。用不了(沒有 PowerShell、沒有 XInput DLL)→ `unavailable`,鍵盤熱鍵照常。
 *
 * 協定:stdout `ready` / `m<十進位遮罩>`;stdin `1`(開始輪詢,馬上回報目前組合)/ `0`(停止)。
 * 純邏輯(按鍵名稱 ↔ 遮罩、組合觸發判斷、輪詢器狀態機)有測試 `main/test/gamepad.test.ts`(假行程 + 假時鐘)。
 */
import { psCompile } from './ps-modules'
import { spawnPsPoller, START_TIMEOUT_MS, IDLE_EXIT_MS, MAX_FAILURES, type CtrlProc } from './ctrl-watch'

/** 沒有綁任何手把熱鍵、只因為開過介面才啟動的行程,多久沒用就關 */
export const UNBOUND_IDLE_EXIT_MS = 60_000

/** XInput `wButtons` 位元;LT / RT 是類比板機,超過門檻當成按下,放在 16 / 17 位 */
export const GAMEPAD_BUTTONS = [
  ['LB', 0x0100], ['RB', 0x0200], ['LT', 0x10000], ['RT', 0x20000],
  ['A', 0x1000], ['B', 0x2000], ['X', 0x4000], ['Y', 0x8000],
  ['Back', 0x0020], ['Start', 0x0010], ['LS', 0x0040], ['RS', 0x0080],
  ['Up', 0x0001], ['Down', 0x0002], ['Left', 0x0004], ['Right', 0x0008]
] as const

export type GamepadButton = typeof GAMEPAD_BUTTONS[number][0]

/** 可以綁熱鍵的按鍵位元(搖桿方向不算) */
export const BUTTON_BITS = GAMEPAD_BUTTONS.reduce((m, [, bit]) => m | bit, 0)

/**
 * 2026-12-21 介面操控用的搖桿方向(超過一半行程當成按下;不能綁熱鍵、錄製時忽略)。
 * Sony 手把在按鍵值的第 16 位以上依同樣順序送來(`sonyMask` 左移 2 位即可)。
 */
export const STICK_BITS = { LUp: 0x40000, LDown: 0x80000, LLeft: 0x100000, LRight: 0x200000, RUp: 0x400000, RDown: 0x800000 } as const

/** 可以綁手把的動作(與鍵盤熱鍵同一個動作) */
export const GAMEPAD_ACTIONS = ['price', 'priceLocked', 'menu'] as const
export type GamepadAction = typeof GAMEPAD_ACTIONS[number]
export type GamepadBindings = Partial<Record<GamepadAction, string>>

/** 輪詢間隔:按下到觸發最壞約 30 ms + 計時器刻度 + 管線 */
export const GAMEPAD_POLL_MS = 30
/** 板機按下門檻(0–255) */
export const TRIGGER_THRESHOLD = 100

/**
 * Sony 手把(原生 HID,不需要 Steam Input / DS4Windows):VID 054C。
 * DS4 第一代 05C4、第二代 09CC、無線接收器 0BA0;DualSense 0CE6、DualSense Edge 0DF2。
 */
export const SONY_PIDS = { ds4: ['05c4', '09cc', '0ba0'], dualsense: ['0ce6', '0df2'] } as const

/**
 * 輸入報告裡按鍵三個位元組的起點(第 0 個位元組 = report id):
 * - 0x01 DS4 USB / 藍牙簡短報告、DualSense 藍牙簡短報告 → 5;DualSense USB(64 位元組)→ 8
 * - 0x11 DS4 藍牙完整報告 → 7;0x31 DualSense 藍牙完整報告 → 9
 * 三個位元組的排法兩代相同:[方向鍵(低 4 位)+ □✕○△] [L1 R1 L2 R2 Share Options L3 R3] [PS 觸控板 …]
 */
export function sonyButtonOffset (dualsense: boolean, bluetooth: boolean, reportId: number): number {
  if (reportId === 0x11) return 7
  if (reportId === 0x31) return 9
  if (reportId === 0x01) return dualsense && !bluetooth ? 8 : 5
  return -1
}

/**
 * HID 裝置路徑 → Sony 手把種類(小寫路徑)。USB:`vid_054c&pid_0ce6`;藍牙:`vid&0002054c_pid&0ce6`(2026-12-21 使用者的 DualSense 藍牙)。
 * 藍牙時 ReadFile 一律回最大報告長度,不能用長度分 USB / 藍牙,要看路徑。
 */
export function sonyKind (path: string): { kind: 'ds4' | 'dualsense', bluetooth: boolean } | null {
  const p = path.toLowerCase()
  const bluetooth = p.includes('vid&0002054c')
  if (!bluetooth && !p.includes('vid_054c')) return null
  const hasPid = (pid: string) => p.includes(`pid_${pid}`) || p.includes(`pid&${pid}`)
  if (SONY_PIDS.ds4.some(hasPid)) return { kind: 'ds4', bluetooth }
  if (SONY_PIDS.dualsense.some(hasPid)) return { kind: 'dualsense', bluetooth }
  return null
}

export const GAMEPAD_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$src = @'",
  'using System;',
  'using System.Collections.Generic;',
  'using System.Runtime.InteropServices;',
  'using System.Threading;',
  'public static class PpzPad {',
  '  [StructLayout(LayoutKind.Sequential)] public struct Pad { public ushort b; public byte lt; public byte rt; public short lx; public short ly; public short rx; public short ry; }',
  '  [StructLayout(LayoutKind.Sequential)] public struct St { public uint packet; public Pad pad; }',
  '  [DllImport("xinput1_4.dll", EntryPoint = "XInputGetState")] static extern int Get14(int i, out St s);',
  '  [DllImport("xinput9_1_0.dll", EntryPoint = "XInputGetState")] static extern int Get910(int i, out St s);',
  '  [StructLayout(LayoutKind.Sequential)] struct IfData { public int cbSize; public Guid cls; public int flags; public IntPtr reserved; }',
  '  [DllImport("hid.dll")] static extern void HidD_GetHidGuid(out Guid g);',
  '  [DllImport("setupapi.dll", CharSet = CharSet.Unicode)] static extern IntPtr SetupDiGetClassDevs(ref Guid g, IntPtr e, IntPtr p, int f);',
  '  [DllImport("setupapi.dll")] static extern bool SetupDiEnumDeviceInterfaces(IntPtr s, IntPtr d, ref Guid g, int i, ref IfData data);',
  '  [DllImport("setupapi.dll", CharSet = CharSet.Unicode)] static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr s, ref IfData data, IntPtr detail, int size, out int req, IntPtr dev);',
  '  [DllImport("setupapi.dll")] static extern bool SetupDiDestroyDeviceInfoList(IntPtr s);',
  '  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateFile(string p, uint acc, uint share, IntPtr sa, uint disp, uint flags, IntPtr t);',
  '  [DllImport("kernel32.dll")] static extern bool ReadFile(IntPtr h, byte[] b, int n, out int read, IntPtr ov);',
  '  [DllImport("kernel32.dll")] static extern bool CancelIoEx(IntPtr h, IntPtr ov);',
  '  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);',
  '  static bool old = false;',
  '  static int Get(int i, out St s) { if (!old) { try { return Get14(i, out s); } catch (DllNotFoundException) { old = true; } } return Get910(i, out s); }',
  '  static volatile bool on = false;',
  '  static volatile bool quit = false;',
  '  static readonly AutoResetEvent wake = new AutoResetEvent(false);',
  '  static readonly object outLock = new object();',
  '  static void Out(string s) { lock (outLock) { Console.Out.WriteLine(s); Console.Out.Flush(); } }',
  '  class Dev { public string path; public int id; public IntPtr h; public bool ds; public bool bt; public volatile bool closed; }',
  '  static readonly Dictionary<string, Dev> devs = new Dictionary<string, Dev>();',
  '  static readonly Dictionary<string, DateTime> failed = new Dictionary<string, DateTime>();',
  '  static int nextId = 0;',
  `  static readonly string[] ds4 = { ${SONY_PIDS.ds4.map(p => `"${p}"`).join(', ')} };`,
  `  static readonly string[] dsense = { ${SONY_PIDS.dualsense.map(p => `"${p}"`).join(', ')} };`,
  '  static bool Bt(string p) { return p.IndexOf("vid&0002054c") >= 0; }',
  '  static bool Pid(string p, string x) { return p.IndexOf("pid_" + x) >= 0 || p.IndexOf("pid&" + x) >= 0; }',
  '  static int Kind(string p) { if (p.IndexOf("vid_054c") < 0 && !Bt(p)) return 0; foreach (var x in ds4) if (Pid(p, x)) return 1; foreach (var x in dsense) if (Pid(p, x)) return 2; return 0; }',
  '  static int Off(bool ds, bool bt, int rid) { if (rid == 0x11) return 7; if (rid == 0x31) return 9; if (rid == 0x01) return ds && !bt ? 8 : 5; return -1; }',
  '  static List<string> Paths() {',
  '    var list = new List<string>(); Guid g; HidD_GetHidGuid(out g);',
  '    IntPtr set = SetupDiGetClassDevs(ref g, IntPtr.Zero, IntPtr.Zero, 0x12);',
  '    if (set == new IntPtr(-1)) return list;',
  '    try {',
  '      for (int i = 0; ; i++) {',
  '        var d = new IfData(); d.cbSize = Marshal.SizeOf(d);',
  '        if (!SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref g, i, ref d)) break;',
  '        int req; SetupDiGetDeviceInterfaceDetail(set, ref d, IntPtr.Zero, 0, out req, IntPtr.Zero);',
  '        if (req <= 4) continue;',
  '        IntPtr buf = Marshal.AllocHGlobal(req);',
  '        try {',
  '          Marshal.WriteInt32(buf, IntPtr.Size == 8 ? 8 : 6);',
  '          if (SetupDiGetDeviceInterfaceDetail(set, ref d, buf, req, out req, IntPtr.Zero)) list.Add(Marshal.PtrToStringUni(new IntPtr(buf.ToInt64() + 4)).ToLowerInvariant());',
  '        } finally { Marshal.FreeHGlobal(buf); }',
  '      }',
  '    } finally { SetupDiDestroyDeviceInfoList(set); }',
  '    return list;',
  '  }',
  '  static void Scan() {',
  '    var now = DateTime.UtcNow;',
  '    foreach (var p in Paths()) {',
  '      int k = Kind(p); if (k == 0) continue;',
  '      lock (devs) { if (devs.ContainsKey(p)) continue; }',
  '      DateTime t; if (failed.TryGetValue(p, out t) && now < t) continue;',
  '      IntPtr h = CreateFile(p, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);',
  '      if (h == new IntPtr(-1)) h = CreateFile(p, 0x80000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);',
  '      if (h == new IntPtr(-1)) { failed[p] = now.AddSeconds(30); Out("e" + (k == 2 ? "dualsense" : "ds4")); continue; }',
  '      var d = new Dev(); d.path = p; d.h = h; d.ds = k == 2; d.bt = Bt(p); d.id = nextId++;',
  '      lock (devs) devs[p] = d;',
  '      Out("o" + d.id + " " + (d.ds ? "dualsense" : "ds4") + (d.bt ? " bt" : " usb"));',
  '      var th = new Thread(() => Read(d)); th.IsBackground = true; th.Start();',
  '    }',
  '  }',
  '  static void Read(Dev d) {',
  '    var b = new byte[1024]; int last = -1;',
  '    while (!d.closed) {',
  '      int n; if (!ReadFile(d.h, b, b.Length, out n, IntPtr.Zero) || n <= 0) break;',
  '      int off = Off(d.ds, d.bt, b[0]); if (off < 0 || off + 2 > n) continue;',
  '      int sb = b[0] == 0x11 ? 3 : b[0] == 0x31 ? 2 : 1;',
  '      int st = 0; if (sb + 3 < n) { if (b[sb + 1] < 64) st |= 1; if (b[sb + 1] > 192) st |= 2; if (b[sb] < 64) st |= 4; if (b[sb] > 192) st |= 8; if (b[sb + 3] < 64) st |= 16; if (b[sb + 3] > 192) st |= 32; }',
  '      int key = b[off] | (b[off + 1] << 8) | (st << 16);',
  '      if (key != last) { last = key; if (!d.closed) Out("h" + d.id + " " + key); }',
  '    }',
  '    lock (devs) { Dev cur; if (devs.TryGetValue(d.path, out cur) && cur == d) devs.Remove(d.path); }',
  '    CloseHandle(d.h);',
  '    Out("g" + d.id);',
  '  }',
  '  static void CloseAll() { lock (devs) { foreach (var d in devs.Values) { d.closed = true; CancelIoEx(d.h, IntPtr.Zero); } devs.Clear(); } }',
  '  public static void Run(int ms, int trig) {',
  '    var reader = new Thread(() => {',
  '      string l;',
  '      while ((l = Console.In.ReadLine()) != null) { l = l.Trim(); if (l == "1") on = true; else if (l == "0") on = false; wake.Set(); }',
  '      quit = true; wake.Set();',
  '    });',
  '    reader.IsBackground = true; reader.Start();',
  '    St probe; Get(0, out probe);',
  '    Out("ready");',
  '    long last = -1; var conn = new bool[4]; var next = new DateTime[4]; var nextScan = DateTime.MinValue;',
  '    while (!quit) {',
  '      if (!on) { last = -1; CloseAll(); nextScan = DateTime.MinValue; wake.WaitOne(); continue; }',
  '      long mask = 0; var now = DateTime.UtcNow;',
  '      if (now >= nextScan) { nextScan = now.AddSeconds(2); try { Scan(); } catch (Exception) { } }',
  '      for (int i = 0; i < 4; i++) {',
  '        if (!conn[i] && now < next[i]) continue;',
  '        St s; int r = Get(i, out s);',
  '        if (r != 0) { conn[i] = false; next[i] = now.AddSeconds(2); continue; }',
  '        conn[i] = true;',
  '        mask |= s.pad.b; if (s.pad.lt > trig) mask |= 0x10000; if (s.pad.rt > trig) mask |= 0x20000;',
  '        if (s.pad.ly > 16000) mask |= 0x40000; if (s.pad.ly < -16000) mask |= 0x80000; if (s.pad.lx < -16000) mask |= 0x100000; if (s.pad.lx > 16000) mask |= 0x200000;',
  '        if (s.pad.ry > 16000) mask |= 0x400000; if (s.pad.ry < -16000) mask |= 0x800000;',
  '      }',
  '      if (mask != last) { last = mask; Out("x" + mask); }',
  '      wake.WaitOne(ms);',
  '    }',
  '    CloseAll();',
  '  }',
  '}',
  "'@",
  psCompile('PpzPad'),
  `$type::Run(${GAMEPAD_POLL_MS}, ${TRIGGER_THRESHOLD})`
].join('\n')

/** stdout 一行 → 事件 */
export type GamepadLine =
  | { type: 'ready' }
  | { type: 'xinput', mask: number }
  | { type: 'hid', id: number, key: number }
  | { type: 'open', id: number, kind: string, bluetooth: boolean }
  | { type: 'gone', id: number }
  | { type: 'error', kind: string }

/**
 * stdout 一行 → 事件:`ready`、`x<XInput 遮罩>`、`h<裝置> <按鍵兩個位元組>`(Sony 手把)、
 * `o<裝置> <ds4|dualsense>` 開啟、`g<裝置>` 拔掉 / 關閉、`e<ds4|dualsense>` 開不了(被別的程式獨占)
 */
export function parseGamepadLine (line: string): GamepadLine | null {
  const s = line.trim()
  if (s === 'ready') return { type: 'ready' }
  let m = /^x(\d+)$/.exec(s)
  if (m) return { type: 'xinput', mask: Number(m[1]) }
  m = /^h(\d+) (\d+)$/.exec(s)
  if (m) return { type: 'hid', id: Number(m[1]), key: Number(m[2]) }
  m = /^o(\d+) (\w+)(?: (bt|usb))?$/.exec(s)
  if (m) return { type: 'open', id: Number(m[1]), kind: m[2], bluetooth: m[3] === 'bt' }
  m = /^g(\d+)$/.exec(s)
  if (m) return { type: 'gone', id: Number(m[1]) }
  m = /^e(\w+)$/.exec(s)
  return m ? { type: 'error', kind: m[1] } : null
}

const BIT = Object.fromEntries(GAMEPAD_BUTTONS) as Record<GamepadButton, number>
/** 方向鍵(0 = 上,順時針,8 = 沒按) */
const HAT = [BIT.Up, BIT.Up | BIT.Right, BIT.Right, BIT.Down | BIT.Right, BIT.Down, BIT.Down | BIT.Left, BIT.Left, BIT.Up | BIT.Left]

/**
 * Sony 手把按鍵兩個位元組 → 與 XInput 相同的遮罩(位置對應:✕ = A、○ = B、□ = X、△ = Y、L1 / R1 = LB / RB、
 * L2 / R2 = LT / RT、Share(Create)= Back、Options = Start、L3 / R3 = LS / RS)。
 */
export function sonyMask (key: number): number {
  const b0 = key & 0xff
  const b1 = (key >> 8) & 0xff
  let m = 0
  const hat = b0 & 0x0f
  if (hat < 8) m |= HAT[hat]
  if (b0 & 0x10) m |= BIT.X
  if (b0 & 0x20) m |= BIT.A
  if (b0 & 0x40) m |= BIT.B
  if (b0 & 0x80) m |= BIT.Y
  const order: GamepadButton[] = ['LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS']
  order.forEach((n, i) => { if (b1 & (1 << i)) m |= BIT[n] })
  // 搖桿方向(第 16–21 位:左上 / 左下 / 左左 / 左右 / 右上 / 右下)= STICK_BITS 的位置往右 2 位
  m |= ((key >> 16) & 0x3f) << 18
  return m
}

/** 設定頁顯示用的按鍵名稱(存檔一律是 Xbox 名稱) */
export const PS_LABELS: Record<GamepadButton, string> = {
  LB: 'L1', RB: 'R1', LT: 'L2', RT: 'R2', A: '✕', B: '○', X: '□', Y: '△',
  Back: 'Share', Start: 'Options', LS: 'L3', RS: 'R3', Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right'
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
export function recordStep (state: { best: number }, rawMask: number): { live: string, done: string | null } {
  const mask = rawMask & BUTTON_BITS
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
  private readonly maskFns: Array<(mask: number, sony: boolean) => void> = []
  /** XInput 合併遮罩、每支 Sony 手把的遮罩;回報的是全部 OR 起來的 */
  private xMask = 0
  private readonly hid = new Map<number, number>()
  private lastEmitted = -1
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

  /** 按鍵組合改變(只在需要輪詢期間);`sony` = 有 Sony 手把的按鍵按著(設定頁顯示 PS 名稱) */
  onMask (fn: (mask: number, sony: boolean) => void): void { this.maskFns.push(fn) }

  /** `idleMs`:不需要之後多久關行程 */
  setWanted (on: boolean, idleMs = IDLE_EXIT_MS): void {
    if (this._state === 'unavailable' || this.wanted === on) return
    this.wanted = on
    if (on) {
      this.cancel('idle')
      if (!this.proc) this.start()
      else if (this.ready) this.proc.write('1')
    } else {
      if (this.proc && this.ready) this.proc.write('0')
      this.reset()
      this.cancel('idle')
      this.idleTimer = this.setTimer(() => { this.idleTimer = null; this.stop('閒置') }, idleMs)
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
      } else if (!this.wanted || !ev) {
        // 不需要期間收到的行不回報
      } else if (ev.type === 'xinput') {
        this.xMask = ev.mask
        this.emitCombined()
      } else if (ev.type === 'hid') {
        this.hid.set(ev.id, sonyMask(ev.key))
        this.emitCombined()
      } else if (ev.type === 'gone') {
        if (this.hid.delete(ev.id)) this.emitCombined()
      } else if (ev.type === 'open') {
        this.log(`[gamepad] 讀到 ${ev.kind === 'dualsense' ? 'DualSense' : 'DS4'} 手把(${ev.bluetooth ? '藍牙' : 'USB'})`)
      } else if (ev.type === 'error') {
        this.log(`[gamepad] ${ev.kind === 'dualsense' ? 'DualSense' : 'DS4'} 手把開不了(可能被 DS4Windows 等程式獨占;那時改讀它轉出的 XInput)`)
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

  private emitCombined (): void {
    let sony = 0
    for (const m of this.hid.values()) sony |= m
    const mask = this.xMask | sony
    if (mask === this.lastEmitted) return
    this.lastEmitted = mask
    for (const f of this.maskFns) f(mask, sony !== 0)
  }

  /** 不需要 / 行程結束:全部當成放開 */
  private reset (): void {
    this.xMask = 0
    this.hid.clear()
    this.emitCombined()
    this.lastEmitted = -1
  }

  private onProcFailed (reason: string): void {
    this.failures++
    this.reset()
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
 * 2026-12-21 介面操控:overlay 可互動(懸浮選單、鎖定的查價面板、設定)時也輪詢,狀態整個交給 renderer(`onNav`),
 * 只有 ○ / B 在 main 處理(= overlay 裡按 Esc:焦點還給遊戲,`onBack`)。
 */
export class GamepadHotkeys {
  private bindings: GamepadBindings = {}
  private gameActive = false
  private uiActive = false
  private backArmed = false
  private recording: { best: number, sony: boolean } | null = null
  private recordTimer: unknown = null
  private prev = 0

  constructor (private readonly deps: {
    watcher: Pick<GamepadWatcher, 'setWanted' | 'onMask' | 'state'>
    onAction: (action: GamepadAction) => void
    /** 錄製中目前的組合(`done` = 錄好了) */
    onRecord: (e: { live: string, done: boolean, unavailable?: boolean, sony?: boolean }) => void
    /** 介面操控:目前的手把狀態(按鍵 + 搖桿方向;變了才呼叫,離開時送 0) */
    onNav?: (mask: number) => void
    /** 介面操控:○ / B 剛按下 */
    onBack?: () => void
    setTimer?: (fn: () => void, ms: number) => unknown
    clearTimer?: (t: unknown) => void
  }) {
    deps.watcher.onMask((mask, sony) => { this.onMask(mask, sony) })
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

  /** overlay 可互動(使用者可以操控介面)→ 輪詢並把狀態交給 renderer */
  setUiActive (on: boolean): void {
    if (this.uiActive === on) return
    this.uiActive = on
    this.backArmed = false
    if (!on) this.deps.onNav?.(0)
    this.sync()
  }

  get hasBindings (): boolean { return GAMEPAD_ACTIONS.some(a => this.bindings[a]) }

  /** 設定頁「錄製」:開始(最多 15 秒)/ 取消 */
  record (on: boolean): void {
    this.stopRecordTimer()
    if (!on) { this.recording = null; this.sync(); return }
    if (this.deps.watcher.state === 'unavailable') { this.deps.onRecord({ live: '', done: true, unavailable: true }); return }
    // 錄製期間不轉送遮罩:先告訴畫面「全放開」,否則用手把按「錄製」的那個鍵會一直算按著
    if (this.uiActive) this.deps.onNav?.(0)
    this.recording = { best: 0, sony: false }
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
    // 沒綁手把熱鍵的人多半沒在用手把:關掉介面 1 分鐘就結束行程(約 86 MB),不等 10 分鐘
    this.deps.watcher.setWanted(this.recording != null || this.uiActive || (this.hasBindings && this.gameActive), this.hasBindings ? IDLE_EXIT_MS : UNBOUND_IDLE_EXIT_MS)
  }

  private onMask (mask: number, sony = false): void {
    const prev = this.prev
    this.prev = mask
    if (this.recording) {
      // 錄製開始前就按著的鍵先放開才算(避免把剛才按的鍵錄進去);搖桿方向不算
      if ((mask & BUTTON_BITS) === (prev & BUTTON_BITS) && mask !== 0) return
      if (!this.recording.best && (prev & BUTTON_BITS) && (mask & BUTTON_BITS)) return
      const before = this.recording.best
      const r = recordStep(this.recording, mask)
      if (this.recording.best !== before) this.recording.sony = sony
      this.deps.onRecord({ live: r.live, done: r.done != null, sony: this.recording.sony })
      if (r.done != null) { this.stopRecordTimer(); this.recording = null; this.sync() }
      return
    }
    if (this.uiActive) {
      // ○ / B 放開才回遊戲(2026-12-21 使用者回報:按下就交還焦點,遊戲拿到焦點時 ○ 還按著,
      // 遊戲自己的「○ = 關閉視窗」把背包也關了)。按下時記下、按著期間不轉送,全部放開才交還
      const B = 0x2000
      if ((mask & B) && !(prev & B)) this.backArmed = true
      if (this.backArmed) {
        if ((mask & BUTTON_BITS) === 0) { this.backArmed = false; this.deps.onBack?.() }
        return
      }
      this.deps.onNav?.(mask)
      return
    }
    if (!this.gameActive) return
    for (const action of newlyPressed(this.bindings, prev, mask)) this.deps.onAction(action)
  }
}

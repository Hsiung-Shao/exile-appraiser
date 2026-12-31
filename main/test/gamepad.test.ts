// 2026-12-21 手把熱鍵(gamepad.ts)—— 假行程 + 假時鐘,不跑真的 PowerShell、不讀真的手把、不送任何輸入。
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CtrlProc } from '../src/ctrl-watch'
import { IDLE_EXIT_MS, MAX_FAILURES } from '../src/ctrl-watch'
import {
  BUTTON_BITS, STICK_BITS, PS_LABELS, sonyButtonOffset, sonyKind, sonyMask, GamepadHotkeys, GamepadWatcher, comboMask, maskToCombo, newlyPressed, normGamepadCombo, parseGamepadLine, recordStep, type GamepadAction
} from '../src/gamepad'
import { sonyKey, xinputMask } from '../src/gamepad-native'
import { buildShortcutActions, gamepadEntry } from '../src/shortcut-actions'
import { PS_LABELS as RENDERER_PS_LABELS } from '../../renderer/src/web/gamepad-bindings'

class FakeProc implements CtrlProc {
  written: string[] = []
  killed = false
  private lines: Array<(l: string) => void> = []
  private exits: Array<(r: string) => void> = []
  write (l: string) { this.written.push(l) }
  kill () { this.killed = true }
  onLine (fn: (l: string) => void) { this.lines.push(fn) }
  onExit (fn: (r: string) => void) { this.exits.push(fn) }
  emit (l: string) { for (const f of this.lines) f(l) }
  exit (r = 'exit 1') { for (const f of this.exits) f(r) }
}

function watcher (platform: NodeJS.Platform = 'win32') {
  const procs: FakeProc[] = []
  const masks: number[] = []
  const w = new GamepadWatcher({ platform, spawn: () => { const p = new FakeProc(); procs.push(p); return p }, log: () => {} })
  w.onMask(m => { masks.push(m) })
  return { w, procs, masks, last: () => procs[procs.length - 1] }
}

const LB = comboMask('LB'); const RB = comboMask('RB'); const A = comboMask('A'); const Y = comboMask('Y')

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('按鍵名稱與組合', () => {
  it('名稱 ↔ 遮罩、大小寫 / 順序 / 空白正規化,不認得的整組不綁', () => {
    expect(comboMask('LB + RB + A')).toBe(0x0100 | 0x0200 | 0x1000)
    expect(comboMask('lt+rt')).toBe(0x30000)
    expect(maskToCombo(comboMask('a + rb +lb'))).toBe('LB + RB + A')
    expect(normGamepadCombo(' y + start ')).toBe('Y + Start')
    expect(comboMask('LB + Foo')).toBe(0)
    expect(normGamepadCombo('')).toBe('')
    expect(normGamepadCombo(42)).toBe('')
  })
  it('parseGamepadLine', () => {
    expect(parseGamepadLine('ready\r')).toEqual({ type: 'ready' })
    expect(parseGamepadLine('x4352')).toEqual({ type: 'xinput', mask: 4352 })
    expect(parseGamepadLine('h3 8232')).toEqual({ type: 'hid', id: 3, key: 8232 })
    expect(parseGamepadLine('o0 dualsense bt')).toEqual({ type: 'open', id: 0, kind: 'dualsense', bluetooth: true })
    expect(parseGamepadLine('o1 ds4 usb')).toEqual({ type: 'open', id: 1, kind: 'ds4', bluetooth: false })
    expect(parseGamepadLine('g2')).toEqual({ type: 'gone', id: 2 })
    expect(parseGamepadLine('eds4')).toEqual({ type: 'error', kind: 'ds4' })
    expect(parseGamepadLine('lfail 開不了 X EACCES')).toEqual({ type: 'status', state: 'fail', text: '開不了 X EACCES' })
    expect(parseGamepadLine('#< CLIXML')).toBeNull()
  })
  it('只讀手把,不裝掛鉤、不送輸入、不寫裝置;共用開啟不獨占', () => {
    const src = readFileSync(new URL('../src/gamepad-native.ts', import.meta.url), 'utf8')
    expect(src).toContain('const SHARE_READ_WRITE = 3')
    expect(src).toContain('createFile(p, access, SHARE_READ_WRITE,')
    for (const bad of ['WriteFile', 'HidD_Set', 'SetWindowsHookEx', 'SendInput', 'XInputSetState', 'keybd_event']) expect(src).not.toContain(bad)
  })
})

describe('Sony 手把(DS4 / DualSense)', () => {
  it('按鍵起點:DS4 USB / 藍牙簡短 5、DS4 藍牙 7、DualSense USB 8、DualSense 藍牙 9 / 簡短 5', () => {
    expect(sonyButtonOffset(false, false, 0x01)).toBe(5)
    expect(sonyButtonOffset(false, true, 0x11)).toBe(7)
    expect(sonyButtonOffset(true, false, 0x01)).toBe(8)
    // 藍牙簡短報告:ReadFile 回的長度是最大報告長度(78),不能拿長度判斷(2026-12-21 實機 DualSense 藍牙)
    expect(sonyButtonOffset(true, true, 0x01)).toBe(5)
    expect(sonyButtonOffset(true, true, 0x31)).toBe(9)
    expect(sonyButtonOffset(false, false, 0x05)).toBe(-1)
  })
  it('裝置路徑:USB 與藍牙兩種寫法都認得(實機藍牙 DualSense 的路徑)', () => {
    expect(sonyKind('\\\\?\\hid#{00001124-0000-1000-8000-00805f9b34fb}_vid&0002054c_pid&0ce6#c&1a2a64cb&1&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}')).toEqual({ kind: 'dualsense', bluetooth: true })
    expect(sonyKind('\\\\?\\HID#VID_054C&PID_09CC&MI_03#7&1&0000#{4d1e55b2}')).toEqual({ kind: 'ds4', bluetooth: false })
    expect(sonyKind('\\\\?\\hid#vid_1532&pid_0088&mi_00#a')).toBeNull()
    expect(sonyKind('\\\\?\\hid#vid_054c&pid_0268#a')).toBeNull()
  })
  it('按鍵位元 → 與 Xbox 相同位置的按鍵', () => {
    const none = 0x08 // 方向鍵沒按
    expect(sonyMask(none)).toBe(0)
    expect(maskToCombo(sonyMask(none | 0x20))).toBe('A') // ✕
    // 2026-12-21 實機 DualSense 藍牙讀到的值:40 = ✕、136 = △、72 = ○、6 = 方向鍵左
    expect([40, 136, 72, 6, 2].map(k => maskToCombo(sonyMask(k)))).toEqual(['A', 'Y', 'B', 'Left', 'Right'])
    expect(maskToCombo(sonyMask(none | 0x40))).toBe('B') // ○
    expect(maskToCombo(sonyMask(none | 0x10))).toBe('X') // □
    expect(maskToCombo(sonyMask(none | 0x80))).toBe('Y') // △
    expect(maskToCombo(sonyMask(none | (0xff << 8)))).toBe('LB + RB + LT + RT + Back + Start + LS + RS')
    expect(maskToCombo(sonyMask(0))).toBe('Up')
    expect(maskToCombo(sonyMask(3))).toBe('Down + Right')
    expect(maskToCombo(sonyMask(7))).toBe('Up + Left')
  })
  it('設定頁 PS 名稱與 renderer 那份相同', () => {
    expect(RENDERER_PS_LABELS).toEqual(PS_LABELS)
  })
  it('XInput 與 Sony 手把合併;拔掉的手把按鍵當放開;回報有沒有 Sony 按鍵', () => {
    const s = watcher()
    const sony: boolean[] = []
    s.w.onMask((_m, ps) => { sony.push(ps) })
    s.w.setWanted(true); s.last().emit('ready')
    s.last().emit('o0 ds4')
    s.last().emit(`h0 ${0x08 | 0x20}`)
    expect(s.masks.at(-1)).toBe(A); expect(sony.at(-1)).toBe(true)
    s.last().emit(`x${LB}`)
    expect(s.masks.at(-1)).toBe(LB | A)
    // 搖桿抖動等同一個組合不重複回報
    const n = s.masks.length
    s.last().emit(`h0 ${0x08 | 0x20}`)
    expect(s.masks.length).toBe(n)
    s.last().emit('g0')
    expect(s.masks.at(-1)).toBe(LB); expect(sony.at(-1)).toBe(false)
  })
})

describe('搖桿方向(介面操控用)', () => {
  it('Sony 第 16 位以上 → STICK_BITS;不出現在組合文字、不影響熱鍵', () => {
    expect(sonyMask(8 | (1 << 16))).toBe(STICK_BITS.LUp)
    expect(sonyMask(8 | (0x20 << 16))).toBe(STICK_BITS.RDown)
    expect(maskToCombo(STICK_BITS.LUp | A)).toBe('A')
    expect(newlyPressed({ menu: 'Y' }, 0, STICK_BITS.LLeft)).toEqual([])
    expect(STICK_BITS.LUp & BUTTON_BITS).toBe(0)
  })
  it('XInput 狀態 → 按鍵、板機、搖桿方向', () => {
    const st = (o: { b?: number, lt?: number, rt?: number, lx?: number, ly?: number, rx?: number, ry?: number }) => {
      const s = Buffer.alloc(16)
      s.writeUInt16LE(o.b ?? 0, 4); s[6] = o.lt ?? 0; s[7] = o.rt ?? 0
      s.writeInt16LE(o.lx ?? 0, 8); s.writeInt16LE(o.ly ?? 0, 10); s.writeInt16LE(o.rx ?? 0, 12); s.writeInt16LE(o.ry ?? 0, 14)
      return xinputMask(s)
    }
    expect(st({ b: 0x1100, lt: 100 })).toBe(0x1100)
    expect(st({ lt: 101, rt: 255 })).toBe(0x30000)
    expect([st({ ly: 20000 }), st({ ly: -20000 }), st({ lx: -20000 }), st({ lx: 20000 }), st({ ry: 20000 }), st({ ry: -20000 })])
      .toEqual([STICK_BITS.LUp, STICK_BITS.LDown, STICK_BITS.LLeft, STICK_BITS.LRight, STICK_BITS.RUp, STICK_BITS.RDown])
    expect(st({ lx: 9000, ly: -9000, rx: 32000 })).toBe(0)
  })
  it('Sony 輸入報告:USB / 藍牙各種報告的按鍵與搖桿位置;別種報告不算', () => {
    const rep = (id: number, stick: number, key: number, lx = 128, ly = 128, ry = 128) => {
      const b = Buffer.alloc(78)
      b[0] = id; b[stick] = lx; b[stick + 1] = ly; b[stick + 2] = 128; b[stick + 3] = ry; b[key] = 0x28; b[key + 1] = 0x01
      return b
    }
    const cross = (k: number | null) => maskToCombo(sonyMask(k!) & BUTTON_BITS)
    for (const [id, s, k, ds, bt] of [[0x01, 1, 5, false, false], [0x11, 3, 7, false, true], [0x01, 1, 8, true, false], [0x31, 2, 9, true, true], [0x01, 1, 5, true, true]] as const) {
      expect(cross(sonyKey(rep(id, s, k), 78, ds, bt)), `${id} ${ds} ${bt}`).toBe('LB + A')
    }
    expect(sonyMask(sonyKey(rep(0x31, 2, 9, 0, 128, 255), 78, true, true)!) & ~BUTTON_BITS).toBe(STICK_BITS.LLeft | STICK_BITS.RDown)
    expect(sonyKey(rep(0x05, 1, 5), 78, false, false)).toBeNull()
    expect(sonyKey(rep(0x31, 2, 9), 10, true, true)).toBeNull()
  })
  it('錄製時推搖桿不算按鍵', () => {
    const s = hotkeys()
    s.h.record(true); s.last().emit('ready')
    s.last().emit(`x${STICK_BITS.LUp}`)
    s.last().emit(`x${STICK_BITS.LUp | A}`)
    s.last().emit(`x${STICK_BITS.LUp}`)
    s.last().emit('x0')
    expect(s.records.at(-1)).toEqual({ live: 'A', done: true, sony: false })
  })
})

describe('介面操控(overlay 可互動)', () => {
  function ui () {
    const s = watcher()
    const nav: number[] = []
    let back = 0
    const actions: GamepadAction[] = []
    const h = new GamepadHotkeys({ watcher: s.w, onAction: a => { actions.push(a) }, onRecord: () => {}, onNav: m => { nav.push(m) }, onBack: () => { back++ } })
    return { ...s, h, nav, actions, back: () => back }
  }
  it('沒有綁定也輪詢;狀態交給 renderer;○ / B 在 main 處理、不轉送;離開時送 0 並停止輪詢', () => {
    const s = ui()
    s.h.setUiActive(true)
    expect(s.procs.length).toBe(1)
    s.last().emit('ready')
    s.last().emit(`x${A}`)
    s.last().emit(`x${comboMask('B')}`)
    expect(s.nav).toEqual([A])
    // 按下還不回遊戲(否則遊戲拿到焦點時 ○ 還按著、自己的「關閉視窗」把背包也關了),放開才回
    expect(s.back()).toBe(0)
    s.last().emit('x0')
    expect(s.back()).toBe(1)
    expect(s.nav).toEqual([A])
    s.h.setUiActive(false)
    expect(s.nav.at(-1)).toBe(0)
    expect(s.last().written.at(-1)).toBe('0')
  })
  it('○ 按著期間其他鍵不轉送、全部放開才回遊戲;離開介面操控就作廢', () => {
    const s = ui()
    s.h.setUiActive(true)
    s.last().emit('ready')
    s.last().emit(`x${comboMask('B')}`)
    s.last().emit(`x${comboMask('B + A')}`)
    s.last().emit(`x${A}`)
    expect(s.back()).toBe(0)
    expect(s.nav).toEqual([])
    s.last().emit('x0')
    expect(s.back()).toBe(1)
    s.last().emit(`x${comboMask('B')}`)
    s.h.setUiActive(false); s.h.setUiActive(true)
    s.last().emit('x0')
    expect(s.back()).toBe(1)
  })
  it('介面操控中不觸發手把熱鍵', () => {
    const s = ui()
    s.h.setBindings({ menu: 'Y' }); s.h.setGameActive(true); s.h.setUiActive(true)
    s.last().emit('ready')
    s.last().emit(`x${Y}`)
    expect(s.actions).toEqual([])
  })
  it('main:overlay 可互動狀態接到手把(保留原本的閒置隱藏通知)、○ = 回遊戲', () => {
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
    expect(main).toMatch(/overlay\.onInteractableChange = \(v\) => \{ prevInteractable\?\.\(v\); if \(!v\) recordEsc\?\.unregisterAll\(\); gamepad\.setUiActive\(v\); if \(process\.platform === 'linux'\) gamepadWatcher\?\.setGrab\(v\) \}/)
    expect(main).toContain("onBack: () => { console.log('[gamepad] ○ / B → 回遊戲'); overlay?.assertGameActive() }")
  })
})

describe('newlyPressed:組合剛好全部按下才觸發', () => {
  const b = { price: 'LB + A', priceLocked: 'LB + RB + A', menu: 'Y' }
  it('按著不重複觸發,放開再按才再觸發', () => {
    expect(newlyPressed(b, 0, Y)).toEqual(['menu'])
    expect(newlyPressed(b, Y, Y)).toEqual([])
    expect(newlyPressed(b, Y, 0)).toEqual([])
    expect(newlyPressed(b, 0, Y)).toEqual(['menu'])
  })
  it('依序按 LB → A 才觸發一次;大組合成立時只觸發按鍵最多的那組', () => {
    expect(newlyPressed(b, 0, LB)).toEqual([])
    expect(newlyPressed(b, LB, LB | A)).toEqual(['price'])
    expect(newlyPressed(b, LB | RB, LB | RB | A)).toEqual(['priceLocked'])
    // 已經觸發過小組合,再按上 RB → 大組合
    expect(newlyPressed(b, LB | A, LB | RB | A)).toEqual(['priceLocked'])
  })
  it('沒綁或綁到不認得的按鍵 = 不觸發', () => {
    expect(newlyPressed({ price: '' }, 0, A)).toEqual([])
    expect(newlyPressed({ price: 'A + Foo' }, 0, A)).toEqual([])
  })
})

describe('recordStep:記住同時按著最多的組合,全部放開時完成', () => {
  it('LB → LB+A → A → 放開 = LB + A', () => {
    const st = { best: 0 }
    expect(recordStep(st, LB)).toEqual({ live: 'LB', done: null })
    expect(recordStep(st, LB | A)).toEqual({ live: 'LB + A', done: null })
    expect(recordStep(st, A)).toEqual({ live: 'LB + A', done: null })
    expect(recordStep(st, 0)).toEqual({ live: 'LB + A', done: 'LB + A' })
  })
})

describe('GamepadWatcher', () => {
  it('不需要時不啟動;需要時啟動,ready 後送 1;不需要時送 0、10 分鐘後關行程', () => {
    const s = watcher()
    expect(s.procs.length).toBe(0)
    s.w.setWanted(true)
    s.last().emit('ready')
    expect(s.last().written).toEqual(['1'])
    s.last().emit('x256')
    expect(s.masks).toEqual([256])
    s.w.setWanted(false)
    expect(s.last().written).toEqual(['1', '0'])
    expect(s.masks.at(-1)).toBe(0)
    vi.advanceTimersByTime(IDLE_EXIT_MS)
    expect(s.last().killed).toBe(true)
    expect(s.w.running).toBe(false)
  })
  it('不需要期間收到的行不回報', () => {
    const s = watcher()
    s.w.setWanted(true); s.last().emit('ready'); s.w.setWanted(false)
    const n = s.masks.length
    s.last().emit('x4096')
    expect(s.masks.length).toBe(n)
  })
  it(`連續失敗 ${MAX_FAILURES} 次 → unavailable,之後不再啟動`, () => {
    const s = watcher()
    s.w.setWanted(true)
    for (let i = 0; i < MAX_FAILURES; i++) s.last().exit()
    expect(s.w.state).toBe('unavailable')
    const n = s.procs.length
    s.w.setWanted(false); s.w.setWanted(true)
    expect(s.procs.length).toBe(n)
  })
  it('不是 Windows = unavailable,不啟動行程', () => {
    const s = watcher('darwin')
    s.w.setWanted(true)
    expect(s.w.state).toBe('unavailable')
    expect(s.procs.length).toBe(0)
  })
})

function hotkeys () {
  const s = watcher()
  const actions: GamepadAction[] = []
  const records: Array<{ live: string, done: boolean, unavailable?: boolean }> = []
  const h = new GamepadHotkeys({ watcher: s.w, onAction: a => { actions.push(a) }, onRecord: e => { records.push(e) } })
  return { ...s, h, actions, records }
}

describe('GamepadHotkeys', () => {
  it('有綁定且遊戲在前景才輪詢;組合成立 → 動作', () => {
    const s = hotkeys()
    s.h.setBindings({ menu: 'Y' })
    expect(s.procs.length).toBe(0)
    s.h.setGameActive(true)
    expect(s.procs.length).toBe(1)
    s.last().emit('ready')
    s.last().emit(`x${Y}`)
    expect(s.actions).toEqual(['menu'])
    s.h.setGameActive(false)
    expect(s.last().written.at(-1)).toBe('0')
  })
  it('沒綁定只開過介面:關掉 1 分鐘後結束行程;有綁定維持 10 分鐘', () => {
    const s = hotkeys()
    s.h.setBindings({}); s.h.setUiActive(true); s.last().emit('ready'); s.h.setUiActive(false)
    vi.advanceTimersByTime(60_000)
    expect(s.w.running).toBe(false)
    s.h.setBindings({ menu: 'Y' }); s.h.setUiActive(true); s.last().emit('ready'); s.h.setUiActive(false)
    vi.advanceTimersByTime(60_000)
    expect(s.w.running).toBe(true)
  })
  it('介面操控中按「錄製」:先告訴畫面全放開,免得那個鍵一直算按著', () => {
    const w = watcher(); const nav: number[] = []
    const h = new GamepadHotkeys({ watcher: w.w, onAction: () => {}, onRecord: () => {}, onNav: m => { nav.push(m) } })
    h.setUiActive(true); w.last().emit('ready'); w.last().emit(`x${A}`)
    h.record(true)
    expect(nav.at(-1)).toBe(0)
  })
  it('沒有綁定時遊戲前景也不輪詢', () => {
    const s = hotkeys()
    s.h.setBindings({ price: 'Foo' })
    s.h.setGameActive(true)
    expect(s.procs.length).toBe(0)
  })
  it('錄製:沒綁定也輪詢、完成回報正規化的組合、不觸發動作,結束後恢復原狀', () => {
    const s = hotkeys()
    s.h.setBindings({ menu: 'Y' })
    s.h.setGameActive(true)
    s.last().emit('ready')
    s.h.record(true)
    s.last().emit(`x${Y}`)
    s.last().emit(`x${Y | LB}`)
    s.last().emit('x0')
    expect(s.actions).toEqual([])
    expect(s.records.at(-1)).toEqual({ live: 'LB + Y', done: true, sony: false })
    s.last().emit(`x${Y}`)
    expect(s.actions).toEqual(['menu'])
  })
  it('錄製開始時手把上還按著的鍵要先放開才開始記', () => {
    const s = hotkeys()
    s.h.setBindings({ menu: 'Y' }); s.h.setGameActive(true); s.last().emit('ready')
    s.last().emit(`x${Y}`)
    s.h.record(true)
    s.last().emit(`x${Y | A}`)
    expect(s.records).toEqual([])
    s.last().emit('x0')
    s.last().emit(`x${A}`)
    s.last().emit('x0')
    expect(s.records.at(-1)).toEqual({ live: 'A', done: true, sony: false })
  })
  it('用 Sony 手把錄 → sony: true', () => {
    const s = hotkeys()
    s.h.record(true); s.last().emit('ready')
    s.last().emit(`h0 ${0x08 | 0x80 | (0x01 << 8)}`)
    s.last().emit('h0 8')
    expect(s.records.at(-1)).toEqual({ live: 'LB + Y', done: true, sony: true })
  })
  it('錄製 15 秒沒完成 → 結束(空組合)', () => {
    const s = hotkeys()
    s.h.record(true)
    expect(s.procs.length).toBe(1)
    vi.advanceTimersByTime(15_000)
    expect(s.records.at(-1)).toEqual({ live: '', done: true })
  })
})

describe('手把叫出 overlay 不改點擊穿透(PoE2 切回鍵盤介面,使用者回報)', () => {
  it('OverlayWindow:mouse: false 只拿焦點、不呼叫 activateOverlay / setIgnoreMouseEvents', () => {
    const src = readFileSync(new URL('../src/windowing/OverlayWindow.ts', import.meta.url), 'utf8')
    const body = src.slice(src.indexOf('assertOverlayActive = (opts?: { mouse?: boolean })'), src.indexOf('assertGameActive = () =>'))
    const branch = body.slice(body.indexOf("if (opts?.mouse === false"), body.indexOf('} else if')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n')
    expect(branch).toContain('this.window.focus()')
    expect(branch).toContain("focusNext = 'overlay'")
    expect(branch).not.toContain('setIgnoreMouseEvents')
    expect(branch).not.toContain('activateOverlay')
  })
  it('Shortcuts:手把查價沒讀到物品不切換焦點重送(沒開背包時會讓 PoE2 切回鍵盤介面)', () => {
    const src = readFileSync(new URL('../src/Shortcuts.ts', import.meta.url), 'utf8')
    expect(src).toContain('const refocus = fromGamepad ? Promise.resolve(false) : this.refocusOnMiss(poll, entry)')
  })
  it('Shortcuts:手把叫出選單、鎖定查價都帶 mouse: false;鍵盤熱鍵照舊', () => {
    const src = readFileSync(new URL('../src/Shortcuts.ts', import.meta.url), 'utf8')
    expect(src).toContain('this.opts.overlay?.toggleActiveState(fromGamepad ? { mouse: false } : undefined)')
    expect(src).toContain('overlay.assertOverlayActive(fromGamepad ? { mouse: false } : undefined)')
  })
})

describe('接到 Shortcuts', () => {
  const cfg = { hotkey: 'D', hotkeyHold: 'Ctrl', hotkeyLocked: 'Ctrl + Alt + D', overlayKey: 'Shift + Space', game: 'poe2' } as Parameters<typeof buildShortcutActions>[0]
  it('手把動作對到鍵盤熱鍵的同一個動作,清掉 shortcut / keepModKeys', () => {
    const list = buildShortcutActions(cfg, 'overlay')
    expect(gamepadEntry(list, 'price')).toMatchObject({ shortcut: '', keepModKeys: false, action: { type: 'copy-item', focusOverlay: false } })
    expect(gamepadEntry(list, 'priceLocked')).toMatchObject({ action: { type: 'copy-item', focusOverlay: true } })
    expect(gamepadEntry(list, 'priceLocked')?.action).not.toHaveProperty('target')
    expect(gamepadEntry(list, 'menu')).toMatchObject({ action: { type: 'toggle-overlay' } })
    expect(gamepadEntry(buildShortcutActions(cfg, 'window'), 'menu')).toBeNull()
  })
  it('Shortcuts 手把觸發不放開鍵盤按鍵、只在已註冊時觸發;main 只在 overlay 建立、錄製 IPC 不開放給預覽', () => {
    const src = readFileSync(new URL('../src/Shortcuts.ts', import.meta.url), 'utf8')
    expect(src).toMatch(/triggerGamepad[\s\S]{0,200}if \(!this\.isRegistered\) return/)
    expect(src).toMatch(/if \(fromGamepad\) \{[\s\S]{0,80}\} else if \(entry\.keepModKeys/)
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
    expect(main).toMatch(/windowMode === 'overlay' && poeWindow \? new GamepadWatcher\(\{ spawn: spawnGamepadProc \}\)/)
    expect(main).toMatch(/'gamepad-record': \{\s*kind: 'send',\s*preview: false/)
    expect(main).toContain('gamepad?.setBindings(cfg.gamepad)')
  })
})

// 2026-12-21 手把熱鍵(gamepad.ts)—— 假行程 + 假時鐘,不跑真的 PowerShell、不讀真的手把、不送任何輸入。
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CtrlProc } from '../src/ctrl-watch'
import { IDLE_EXIT_MS, MAX_FAILURES } from '../src/ctrl-watch'
import {
  GAMEPAD_POLL_MS, GAMEPAD_SCRIPT, GamepadHotkeys, GamepadWatcher, comboMask, maskToCombo, newlyPressed, normGamepadCombo, parseGamepadLine, recordStep, type GamepadAction
} from '../src/gamepad'
import { buildShortcutActions, gamepadEntry } from '../src/shortcut-actions'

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
    expect(parseGamepadLine('m4352')).toEqual({ type: 'mask', mask: 4352 })
    expect(parseGamepadLine('#< CLIXML')).toBeNull()
  })
  it('腳本只讀 XInput 狀態,不裝掛鉤、不送輸入;stdin 關閉就結束', () => {
    expect(GAMEPAD_SCRIPT).toContain('XInputGetState')
    expect(GAMEPAD_SCRIPT).toContain(`[PpzPad]::Run(${GAMEPAD_POLL_MS}`)
    for (const bad of ['SetWindowsHookEx', 'SendInput', 'XInputSetState', 'keybd_event', 'SendKeys']) expect(GAMEPAD_SCRIPT).not.toContain(bad)
    expect(GAMEPAD_SCRIPT).toContain('quit = true')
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
    s.last().emit('m256')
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
    s.last().emit('m4096')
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
    s.last().emit(`m${Y}`)
    expect(s.actions).toEqual(['menu'])
    s.h.setGameActive(false)
    expect(s.last().written.at(-1)).toBe('0')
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
    s.last().emit(`m${Y}`)
    s.last().emit(`m${Y | LB}`)
    s.last().emit('m0')
    expect(s.actions).toEqual([])
    expect(s.records.at(-1)).toEqual({ live: 'LB + Y', done: true })
    s.last().emit(`m${Y}`)
    expect(s.actions).toEqual(['menu'])
  })
  it('錄製開始時手把上還按著的鍵要先放開才開始記', () => {
    const s = hotkeys()
    s.h.setBindings({ menu: 'Y' }); s.h.setGameActive(true); s.last().emit('ready')
    s.last().emit(`m${Y}`)
    s.h.record(true)
    s.last().emit(`m${Y | A}`)
    expect(s.records).toEqual([])
    s.last().emit('m0')
    s.last().emit(`m${A}`)
    s.last().emit('m0')
    expect(s.records.at(-1)).toEqual({ live: 'A', done: true })
  })
  it('錄製 15 秒沒完成 → 結束(空組合)', () => {
    const s = hotkeys()
    s.h.record(true)
    expect(s.procs.length).toBe(1)
    vi.advanceTimersByTime(15_000)
    expect(s.records.at(-1)).toEqual({ live: '', done: true })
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
    expect(main).toMatch(/windowMode === 'overlay' && poeWindow \? new GamepadWatcher\(\)/)
    expect(main).toMatch(/'gamepad-record': \{\s*kind: 'send',\s*preview: false/)
    expect(main).toContain('gamepad?.setBindings(cfg.gamepad)')
  })
})

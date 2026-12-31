/**
 * Linux 送鍵與熱鍵。
 * - 送鍵用 XTest(與真的鍵盤事件相同);uiohook-napi 在 Linux 編的是 XSendEvent,事件帶「假的」標記,遊戲可以不理。
 * - 遊戲模式的熱鍵:Electron `globalShortcut` 只聽得到自己的畫面 → 在遊戲的畫面攔截組合鍵。
 */
import { koffi } from '../win-native'
import { inputDisplay } from './session'
import type { XConn } from './xcb'

/** 按鍵名稱(同 uiohook `UiohookKey`)→ keysym */
const SYMS: Record<string, number> = {
  Ctrl: 0xffe3, CtrlRight: 0xffe4, Shift: 0xffe1, ShiftRight: 0xffe2, Alt: 0xffe9, AltRight: 0xffea, Meta: 0xffeb, MetaRight: 0xffec,
  Enter: 0xff0d, Escape: 0xff1b, Backspace: 0xff08, Tab: 0xff09, Space: 0x20, CapsLock: 0xffe5,
  Home: 0xff50, ArrowLeft: 0xff51, ArrowUp: 0xff52, ArrowRight: 0xff53, ArrowDown: 0xff54, PageUp: 0xff55, PageDown: 0xff56, End: 0xff57,
  Insert: 0xff63, Delete: 0xffff, PrintScreen: 0xff61, ScrollLock: 0xff14, NumLock: 0xff7f,
  Semicolon: 0x3b, Equal: 0x3d, Comma: 0x2c, Minus: 0x2d, Period: 0x2e, Slash: 0x2f, Backquote: 0x60,
  BracketLeft: 0x5b, Backslash: 0x5c, BracketRight: 0x5d, Quote: 0x27,
  NumpadMultiply: 0xffaa, NumpadAdd: 0xffab, NumpadSubtract: 0xffad, NumpadDecimal: 0xffae, NumpadDivide: 0xffaf, NumpadEnter: 0xff8d
}
export function keysym (name: string): number {
  if (/^[A-Z]$/.test(name)) return name.toLowerCase().charCodeAt(0)
  if (/^[0-9]$/.test(name)) return name.charCodeAt(0)
  const f = /^F([1-9]|1\d|2[0-4])$/.exec(name)
  if (f) return 0xffbd + Number(f[1])
  const n = /^Numpad([0-9])$/.exec(name)
  return n ? 0xffb0 + Number(n[1]) : SYMS[name] ?? 0
}

let sender: { name: string, dpy: unknown } | null = null
let xtest: { open: (n: string) => unknown, close: (d: unknown) => void, code: (d: unknown, sym: number) => number, key: (d: unknown, code: number, down: number, delay: number) => number, flush: (d: unknown) => void } | undefined

/** 對遊戲所在的畫面送一個鍵 */
export function sendKey (name: string, down: boolean): void {
  const target = inputDisplay()?.name
  if (!target) throw new Error('沒有 X 畫面可以送鍵')
  if (!xtest) {
    const k = koffi()
    const x = k.load('libX11.so.6'); const t = k.load('libXtst.so.6')
    xtest = {
      open: x.func('void* XOpenDisplay(const char* n)'),
      close: x.func('int XCloseDisplay(void* d)'),
      code: x.func('uint8_t XKeysymToKeycode(void* d, unsigned long sym)'),
      key: t.func('int XTestFakeKeyEvent(void* d, unsigned int code, int down, unsigned long delay)'),
      flush: x.func('int XFlush(void* d)')
    }
  }
  if (sender?.name !== target) {
    if (sender) xtest.close(sender.dpy)
    const dpy = xtest.open(target)
    sender = dpy ? { name: target, dpy } : null
    if (!sender) throw new Error(`開不了 X 畫面 ${target}`)
  }
  const code = xtest.code(sender.dpy, keysym(name))
  if (!code) { console.warn(`[linux] 目前的鍵盤配置沒有 ${name} 這個鍵`); return }
  xtest.key(sender.dpy, code, down ? 1 : 0, 0)
  xtest.flush(sender.dpy)
}

/** 現在有沒有按著 Ctrl(遊戲所在的畫面) */
export function ctrlDown (): () => boolean {
  if (!inputDisplay()) throw new Error('沒有 X 畫面')
  let codes: { x: XConn, list: number[] } | null = null
  return () => {
    const x = inputDisplay()
    if (!x) return false
    if (codes?.x !== x) { const code = x.keycodes(); codes = { x, list: [code(SYMS.Ctrl), code(SYMS.CtrlRight)] } }
    const down = x.keysDown()
    return codes.list.some(down)
  }
}

const MODS: Record<string, number> = { shift: 1, ctrl: 4, control: 4, commandorcontrol: 4, alt: 8, super: 64, meta: 64 }
/** Electron 快捷鍵的鍵名和 uiohook 不同的部分 */
const ACCEL: Record<string, string> = {
  Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight', Return: 'Enter', Esc: 'Escape', Plus: 'Equal',
  ';': 'Semicolon', '=': 'Equal', ',': 'Comma', '-': 'Minus', '.': 'Period', '/': 'Slash', '`': 'Backquote', '[': 'BracketLeft', '\\': 'Backslash', ']': 'BracketRight', "'": 'Quote',
  nummult: 'NumpadMultiply', numadd: 'NumpadAdd', numsub: 'NumpadSubtract', numdec: 'NumpadDecimal', numdiv: 'NumpadDivide'
}
/** Electron 快捷鍵字串 → 修飾鍵位元 + keysym;不認得 → null */
export function parseAccelerator (accel: string): { mods: number, sym: number } | null {
  let mods = 0
  const parts = accel.split('+').map(s => s.trim())
  const key = parts.pop() ?? ''
  for (const p of parts) {
    const m = MODS[p.toLowerCase()]
    if (!m) return null
    mods |= m
  }
  const sym = keysym(ACCEL[key] ?? key.replace(/^num(\d)$/, 'Numpad$1'))
  return sym ? { mods, sym } : null
}

/** CapsLock / NumLock 開著時修飾鍵狀態會多一個位元,要各攔一次 */
const LOCKS = [0, 2, 16, 18]
const MOD_MASK = 1 | 4 | 8 | 64
const POLL_MS = 15

/** `globalShortcut` 的替身(只用到這兩個方法);在遊戲所在的畫面攔截 */
export class GameHotkeys {
  private readonly keys: Array<{ mods: number, sym: number, fn: () => void }> = []
  private grabbed: { x: XConn, codes: number[] } | null = null
  private timer: NodeJS.Timeout | undefined

  register (accel: string, fn: () => void): boolean {
    const k = parseAccelerator(accel)
    if (!k) return false
    this.keys.push({ ...k, fn })
    this.release()
    this.timer ??= setInterval(() => { this.poll() }, POLL_MS)
    return true
  }

  unregisterAll (): void {
    this.release()
    this.keys.length = 0
    clearInterval(this.timer)
    this.timer = undefined
  }

  private release (): void {
    const g = this.grabbed
    this.grabbed = null
    if (!g?.x.alive) return
    g.codes.forEach((c, i) => { for (const l of LOCKS) g.x.ungrabKey(c, this.keys[i].mods | l) })
    g.x.flush()
  }

  private poll (): void {
    const x = inputDisplay()
    if (!x) return
    if (this.grabbed?.x !== x) {
      this.release()
      const code = x.keycodes()
      const codes = this.keys.map(k => code(k.sym))
      codes.forEach((c, i) => { if (c) for (const l of LOCKS) x.grabKey(c, this.keys[i].mods | l) })
      x.flush()
      this.grabbed = { x, codes }
    }
    for (const e of x.keyPresses()) {
      const i = this.grabbed.codes.findIndex((c, n) => c === e.keycode && this.keys[n].mods === (e.state & MOD_MASK))
      if (i >= 0) this.keys[i].fn()
    }
  }
}

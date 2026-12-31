/**
 * Linux 讀手把(`/dev/input/event*`),輸出與 Windows 版(`gamepad-native.ts`)相同的 `x<遮罩>`;在手把子行程裡跑。
 *
 * `setGrab(true)`:只有 SteamOS 遊戲模式操作介面時用 —— 那裡遊戲一直收得到手把,不暫時獨占的話操作面板時角色也會動。
 * 獨占 / 放開都等按鍵全部放開才做,否則遊戲收不到「放開」,會以為按鍵一直按著。
 */
import { closeSync, constants, openSync, readFileSync, readSync } from 'node:fs'
import { koffi } from '../win-native'
import { STICK_BITS } from '../gamepad'

const RESCAN_MS = 2000
const EVIOCGRAB = 0x40044590
const EVIOCGABS = 0x80184540
const EV_KEY = 1
const EV_ABS = 3
const BTN_GAMEPAD = 0x130
const EVENT_SIZE = 24
const ABS = { X: 0, Y: 1, Z: 2, RX: 3, RY: 4, RZ: 5, HAT_X: 16, HAT_Y: 17 } as const

/** 按鍵碼 → XInput 位元(0x133 / 0x134 兩家位置相反,見 `keyBit`) */
const KEYS: Record<number, number> = {
  0x130: 0x1000, 0x131: 0x2000, 0x136: 0x0100, 0x137: 0x0200, 0x138: 0x10000, 0x139: 0x20000,
  0x13a: 0x0020, 0x13b: 0x0010, 0x13d: 0x0040, 0x13e: 0x0080, 0x220: 0x0001, 0x221: 0x0002, 0x222: 0x0004, 0x223: 0x0008
}
const SONY = '054c'
function keyBit (code: number, vendor: string): number {
  // 驅動程式的「北 / 西」:Xbox 是 X / Y,Sony 是 △ / □
  if (code === 0x133) return vendor === SONY ? 0x8000 : 0x4000
  if (code === 0x134) return vendor === SONY ? 0x4000 : 0x8000
  return KEYS[code] ?? 0
}

export interface PadInfo { name: string, path: string, vendor: string, product: string }
/** `/proc/bus/input/devices` → 手把(有 BTN_GAMEPAD 這個鍵的裝置) */
export function parsePads (text: string): PadInfo[] {
  const out: PadInfo[] = []
  for (const block of text.split(/\n\s*\n/)) {
    const event = /^H: Handlers=.*\b(event\d+)/m.exec(block)?.[1]
    const words = /^B: KEY=(.+)$/m.exec(block)?.[1].trim().split(/\s+/).reverse()
    if (!event || !words) continue
    const word = words[BTN_GAMEPAD >> 6]
    if (!word || ((BigInt(`0x${word}`) >> BigInt(BTN_GAMEPAD & 63)) & 1n) === 0n) continue
    out.push({ name: /^N: Name="(.*)"$/m.exec(block)?.[1] ?? '', path: `/dev/input/${event}`, vendor: /Vendor=([0-9a-f]{4})/i.exec(block)?.[1].toLowerCase() ?? '', product: /Product=([0-9a-f]{4})/i.exec(block)?.[1].toLowerCase() ?? '' })
  }
  return out
}

/** Steam 輸入開著時它會做一支虛擬手把(按鍵照使用者的 Steam 設定)→ 只讀那支,免得同一次按鍵算成兩種 */
export function pickPads (pads: PadInfo[]): PadInfo[] {
  const virtual = pads.filter(p => p.vendor === '28de' && p.product === '11ff')
  return virtual.length ? virtual : pads
}

export type Range = { min: number, max: number }
/** 一支手把的狀態:吃進事件、給出遮罩 */
export class PadState {
  private keys = 0
  private readonly axes = new Map<number, number>()
  constructor (private readonly vendor: string, private readonly range: (axis: number) => Range) {}

  feed (type: number, code: number, value: number): void {
    if (type === EV_KEY) {
      const bit = keyBit(code, this.vendor)
      this.keys = value ? this.keys | bit : this.keys & ~bit
    } else if (type === EV_ABS) this.axes.set(code, value)
  }

  get mask (): number {
    /** 軸的位置 0–1;還沒動過 → 搖桿中間、板機 0 */
    const pos = (a: number, rest: number): number => {
      const v = this.axes.get(a)
      const r = this.range(a)
      return v == null || r.max <= r.min ? rest : (v - r.min) / (r.max - r.min)
    }
    let m = this.keys
    if (pos(ABS.Z, 0) > 0.4) m |= 0x10000
    if (pos(ABS.RZ, 0) > 0.4) m |= 0x20000
    const hx = this.axes.get(ABS.HAT_X) ?? 0; const hy = this.axes.get(ABS.HAT_Y) ?? 0
    if (hy < 0) m |= 1
    if (hy > 0) m |= 2
    if (hx < 0) m |= 4
    if (hx > 0) m |= 8
    const x = pos(ABS.X, 0.5); const y = pos(ABS.Y, 0.5); const ry = pos(ABS.RY, 0.5)
    if (y < 0.25) m |= STICK_BITS.LUp
    if (y > 0.75) m |= STICK_BITS.LDown
    if (x < 0.25) m |= STICK_BITS.LLeft
    if (x > 0.75) m |= STICK_BITS.LRight
    if (ry < 0.25) m |= STICK_BITS.RUp
    if (ry > 0.75) m |= STICK_BITS.RDown
    return m
  }
}

export function createEvdevReader (out: (line: string) => void, now: () => number = Date.now): { tick: () => void, close: () => void, setGrab: (on: boolean) => void } {
  const libc = koffi().load('libc.so.6')
  const ioctlPtr = libc.func('int ioctl(int fd, unsigned long req, void* arg)')
  const ioctlInt = libc.func('ioctl', 'int', ['int', 'unsigned long', 'intptr_t'])
  const devs = new Map<string, { fd: number, state: PadState, grabbed: boolean }>()
  const buf = Buffer.alloc(EVENT_SIZE * 64)
  let nextScan = 0
  let last = -1
  let grab = false
  let said = ''
  /** 狀態有變才說一次 */
  const say = (state: 'ok' | 'fail' | 'wait', text: string): void => {
    const line = `l${state} ${text}`
    if (line !== said) out(said = line)
  }

  const setGrabbed = (d: { fd: number, grabbed: boolean }): void => {
    if (ioctlInt(d.fd, EVIOCGRAB, grab ? 1 : 0) >= 0) { d.grabbed = grab; out(`lok ${grab ? '操作面板期間獨占手把' : '手把已還給遊戲'}`); said = '' } else say('fail', '無法獨占手把(被別的程式獨占?),操作面板時遊戲也會收到按鍵')
  }

  const drop = (path: string): void => {
    const d = devs.get(path)
    devs.delete(path)
    if (d) try { closeSync(d.fd) } catch {} // 裝置已拔掉,關不關得成都一樣
  }

  function scan (): void {
    const all = parsePads(readFileSync('/proc/bus/input/devices', 'utf8'))
    const pads = pickPads(all)
    const failed: string[] = []
    const label = (p: PadInfo): string => `${p.name}(${p.vendor}:${p.product})`
    for (const path of [...devs.keys()]) if (!pads.some(p => p.path === path)) drop(path)
    for (const p of pads) {
      if (devs.has(p.path)) continue
      try {
        const fd = openSync(p.path, constants.O_RDONLY | constants.O_NONBLOCK)
        const ranges = new Map<number, Range>()
        const info = Buffer.alloc(24)
        for (const a of Object.values(ABS)) if (ioctlPtr(fd, EVIOCGABS + a, info) >= 0) ranges.set(a, { min: info.readInt32LE(4), max: info.readInt32LE(8) })
        devs.set(p.path, { fd, state: new PadState(p.vendor, a => ranges.get(a) ?? { min: 0, max: 0 }), grabbed: false })
      } catch (e) {
        failed.push(`${label(p)} ${(e as NodeJS.ErrnoException).code ?? String(e)}`)
      }
    }
    const open = pads.filter(p => devs.has(p.path)).map(label)
    say(failed.length ? 'fail' : open.length ? 'ok' : 'wait', !all.length ? '沒有接手把' : `讀取 ${open.join('、') || '無'}${failed.length ? `;開不了 ${failed.join('、')}(EACCES = 沒有讀取權限)` : ''}${all.length > pads.length ? `;Steam 虛擬手把以外的 ${all.length - pads.length} 支不讀` : ''}`)
  }

  return {
    tick () {
      const t = now()
      if (t >= nextScan) { nextScan = t + RESCAN_MS; scan() }
      let mask = 0
      for (const [path, d] of [...devs]) {
        try {
          for (let n = buf.length; n === buf.length;) {
            n = readSync(d.fd, buf, 0, buf.length, null)
            for (let o = 0; o + EVENT_SIZE <= n; o += EVENT_SIZE) d.state.feed(buf.readUInt16LE(o + 16), buf.readUInt16LE(o + 18), buf.readInt32LE(o + 20))
          }
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EAGAIN') { drop(path); continue } // EAGAIN = 沒有新事件
        }
        mask |= d.state.mask
      }
      if (mask === 0) for (const d of devs.values()) if (d.grabbed !== grab) setGrabbed(d)
      if (mask !== last) { last = mask; out(`x${mask}`) }
    },
    // 關閉檔案時系統會自動放開獨占
    close () { for (const path of [...devs.keys()]) drop(path); last = -1; nextScan = 0 },
    setGrab (on) { grab = on }
  }
}

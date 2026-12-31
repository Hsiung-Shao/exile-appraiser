// Linux / SteamOS 的純邏輯。真的 X server、手把、送鍵不在這裡測(不送任何輸入)。
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, screen: {}, safeStorage: {}, BrowserWindow: class {} }))

import { KeyToElectron } from '../../ipc/KeyToCode'
import { linuxDesktopEntry } from '../src/desktop-shortcut'
import { resolveClientLogPath } from '../src/game-log'
import { GAMEPAD_BUTTONS, STICK_BITS } from '../src/gamepad'
import { mergeMasks, PadState, parsePads } from '../src/linux/evdev'
import { gameFocused } from '../src/linux/gamescope-overlay'
import { GameHotkeys, keysym, modsReleased, parseAccelerator } from '../src/linux/keys'
import { parseLibraries } from '../src/linux/paths'
import { displayNames } from '../src/linux/session'
import { distro, inputNames, steamInputLog } from '../src/linux/diag'
import { needsX11Relaunch, relaunchArgs } from '../src/linux/setup'
import { ITEMS, StatusBoard } from '../src/linux/status'
import type { XConn } from '../src/linux/xcb'

describe('熱鍵', () => {
  it('設定頁能選的鍵都轉得出來', () => {
    const bad = Object.entries(KeyToElectron).filter(([, e]) => !['Ctrl', 'Shift', 'Alt', 'Meta', 'Super', 'CommandOrControl'].includes(e) && !parseAccelerator(e))
    expect(bad).toEqual([])
  })
  it('修飾鍵', () => {
    expect(parseAccelerator('Ctrl+Shift+D')).toEqual({ mods: 5, sym: 0x64 })
    expect(parseAccelerator('Alt+F5')).toEqual({ mods: 8, sym: 0xffc2 })
    expect(parseAccelerator('Hyper+D')).toBeNull()
  })
  it('送給遊戲的鍵都有 keysym', () => {
    for (const k of ['Ctrl', 'C', 'V', 'A', 'F', 'Enter', 'Home', 'Delete', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Escape', 'AltRight', 'ShiftRight']) expect(keysym(k), k).toBeGreaterThan(0)
  })
})

describe('在遊戲的畫面攔截熱鍵', () => {
  /** 假的 X 畫面:keycode = keysym & 0xff;`taken` 的 keycode 被別的程式佔用 */
  const fakeX = (log: string[], taken: number[] = []) => {
    const queue: Array<{ keycode: number, state: number }> = []
    const x = {
      name: ':0', alive: true, queue,
      keycodes: () => (sym: number) => sym & 0xff,
      grabKey: (code: number, mods: number) => { log.push(`grab ${code}/${mods}`); return !taken.includes(code) },
      ungrabKey: (code: number, mods: number) => { log.push(`ungrab ${code}/${mods}`) },
      ungrabKeyboard: () => { log.push('放開鍵盤') },
      flush: () => {},
      keyPresses: () => queue.splice(0)
    }
    return x as typeof x & XConn
  }
  const D = 0x64

  it('先把鍵盤還給遊戲才執行動作,否則補送的 Ctrl + C 進不了遊戲', () => {
    vi.useFakeTimers()
    try {
      const log: string[] = []
      const x = fakeX(log)
      const h = new GameHotkeys(() => x)
      expect(h.register('Ctrl+D', () => { log.push('查價') })).toBe(true)
      log.length = 0
      x.queue.push({ keycode: D, state: 4 | 16 }) // NumLock 開著
      vi.advanceTimersByTime(20)
      expect(log).toEqual(['放開鍵盤', '查價'])
      vi.advanceTimersByTime(100)
      expect(log).toHaveLength(2)
      h.unregisterAll()
      expect(log.slice(2)).toEqual([4, 6, 20, 22].map(m => `ungrab ${D}/${m}`))
    } finally { vi.useRealTimers() }
  })
  it('等修飾鍵放開才繼續;一直不放也有期限', async () => {
    vi.useFakeTimers()
    try {
      let held = true
      const x = { alive: true, keycodes: () => (sym: number) => sym & 0xff, keysDown: () => (code: number) => held && code === 0xe9 } as unknown as XConn
      let done = 0
      void modsReleased(['Ctrl', 'Alt'], 500, x).then(() => { done++ })
      await vi.advanceTimersByTimeAsync(200)
      expect(done).toBe(0)
      held = false
      await vi.advanceTimersByTimeAsync(20)
      expect(done).toBe(1)
      held = true
      void modsReleased(['Alt'], 500, x).then(() => { done++ })
      await vi.advanceTimersByTimeAsync(600)
      expect(done).toBe(2)
    } finally { vi.useRealTimers() }
  })
  it('被別的程式佔用、不認得的組合鍵、沒有畫面 → false', () => {
    const h = new GameHotkeys(() => fakeX([], [D]))
    expect(h.register('Ctrl+D', () => {})).toBe(false)
    expect(h.register('Hyper+D', () => {})).toBe(false)
    expect(new GameHotkeys(() => null).register('Ctrl+D', () => {})).toBe(false)
  })
  it('遊戲換了畫面就改在新的畫面攔截', () => {
    vi.useFakeTimers()
    try {
      const logs: [string[], string[]] = [[], []]
      const xs = [fakeX(logs[0]), fakeX(logs[1])]
      let now = 0
      let hits = 0
      const h = new GameHotkeys(() => xs[now])
      h.register('F5', () => { hits++ })
      now = 1
      vi.advanceTimersByTime(20)
      expect(logs[0].filter(l => l.startsWith('ungrab'))).toHaveLength(4)
      xs[1].queue.push({ keycode: 0xc2, state: 0 })
      vi.advanceTimersByTime(20)
      expect(hits).toBe(1)
      h.unregisterAll()
    } finally { vi.useRealTimers() }
  })
})

describe('手把', () => {
  const block = (vendor: string, product: string, event: string, key: string) =>
    `I: Bus=0003 Vendor=${vendor} Product=${product} Version=0110\nN: Name="pad"\nH: Handlers=kbd ${event} js0 \nB: PROP=0\nB: EV=20000b\nB: KEY=${key}\n`
  const PAD_KEYS = '7cdb000000000000 0 0 0 0'
  const devices = [block('28de', '11ff', 'event9', PAD_KEYS), block('045e', '028e', 'event7', PAD_KEYS), block('046d', 'c31c', 'event3', '1000000000007 ff9f207ac14057ff febeffdfffefffff fffffffffffffffe')].join('\n')

  it('只挑手把', () => {
    const pads = parsePads(devices)
    expect(pads.map(p => p.path)).toEqual(['/dev/input/event9', '/dev/input/event7'])
  })
  it('Steam 虛擬手把有在用就只看它;沒動靜才看實體手把', () => {
    const real = { virtual: false, used: true, mask: 0x1000 }
    expect(mergeMasks([{ virtual: true, used: true, mask: 0x2000 }, real])).toBe(0x2000)
    expect(mergeMasks([{ virtual: true, used: false, mask: 0 }, real])).toBe(0x1000)
    expect(mergeMasks([real])).toBe(0x1000)
    expect(mergeMasks([])).toBe(0)
  })
  it('任天堂:北 = X 鍵的位置 = Xbox 的 Y', () => {
    const p = new PadState('057e', () => ({ min: 0, max: 0 }))
    p.feed(1, 0x133, 1)
    expect(p.mask).toBe(bit('Y'))
  })
  const range = (a: number) => a === 2 || a === 5 ? { min: 0, max: 255 } : { min: -32768, max: 32767 }
  const bit = (n: string) => GAMEPAD_BUTTONS.find(b => b[0] === n)![1]
  it('Xbox 按鍵、板機、十字鍵、搖桿', () => {
    const p = new PadState('045e', range)
    expect(p.mask).toBe(0)
    p.feed(1, 0x133, 1); expect(p.mask).toBe(bit('X'))
    p.feed(1, 0x133, 0); p.feed(1, 0x134, 1); expect(p.mask).toBe(bit('Y'))
    p.feed(1, 0x134, 0); p.feed(3, 5, 255); expect(p.mask).toBe(bit('RT'))
    p.feed(3, 5, 0); p.feed(3, 17, -1); expect(p.mask).toBe(bit('Up'))
    p.feed(3, 17, 0); p.feed(3, 1, -32768); expect(p.mask).toBe(STICK_BITS.LUp)
    p.feed(3, 1, 0); expect(p.mask).toBe(0)
  })
  it('Sony:△ = Y、□ = X;搖桿 0–255', () => {
    const p = new PadState('054c', () => ({ min: 0, max: 255 }))
    p.feed(1, 0x133, 1); expect(p.mask).toBe(bit('Y'))
    p.feed(1, 0x133, 0); p.feed(1, 0x134, 1); expect(p.mask).toBe(bit('X'))
    p.feed(1, 0x134, 0); p.feed(3, 0, 128); expect(p.mask).toBe(0)
  })
})

describe('環境', () => {
  it('遊戲在另一個 X 畫面', () => {
    expect(displayNames(['X1', 'X0', '.lock', 'X10'], ':0.0')).toEqual([':1', ':10'])
  })
  it('前景要視窗編號與畫面都對', () => {
    expect(gameFocused(7, ':1', 7, ':1')).toBe(true)
    expect(gameFocused(7, ':0', 7, ':1')).toBe(false)
    expect(gameFocused(null, null, 7, ':1')).toBe(false)
  })
  it('Wayland 桌面才改用 X11 重新啟動,只做一次', () => {
    expect(needsX11Relaunch('linux', { WAYLAND_DISPLAY: 'wayland-0' }, ['app'])).toBe(true)
    expect(needsX11Relaunch('linux', { WAYLAND_DISPLAY: 'wayland-0' }, ['app', '--ozone-platform=x11'])).toBe(false)
    expect(needsX11Relaunch('linux', {}, ['app'])).toBe(false)
    expect(needsX11Relaunch('win32', { WAYLAND_DISPLAY: 'x' }, ['app'])).toBe(false)
  })
})

describe('AppImage 重新啟動', () => {
  it('檔名與參數不經過 shell 解讀', () => {
    const a = relaunchArgs(42, '/home/u/my $(x)/a.AppImage', ['--game=a b'])
    expect(a[1]).not.toContain('AppImage')
    expect(a.slice(2)).toEqual(['sh', '42', '/home/u/my $(x)/a.AppImage', '--game=a b'])
  })
})

describe('路徑', () => {
  it('libraryfolders.vdf', () => {
    expect(parseLibraries('"0"\n{\n\t"path"\t\t"/home/deck/.local/share/Steam"\n}\n"1"\n{\n\t"path"\t\t"/run/media/a \\"b\\""\n}')).toEqual(['/home/deck/.local/share/Steam', '/run/media/a "b"'])
  })
  it('Client.txt 在遊戲資料夾的 logs 底下', () => {
    const want = '/g/Path of Exile 2/logs/Client.txt'
    expect(resolveClientLogPath({ manual: '', processExes: ['/g/Path of Exile 2/PathOfExileSteam.exe'], exists: p => p === want, defaults: [] })).toBe(want)
  })
  it('捷徑:路徑含空白、百分號', () => {
    expect(linuxDesktopEntry('/home/u/my apps/100%.AppImage', '/i.png')).toContain('Exec="/home/u/my apps/100%%.AppImage" --ozone-platform=x11\n')
  })
})

describe('診斷記錄', () => {
  it('狀態有變才記;失敗用警告;every 每次都記', () => {
    const out: Array<[string, boolean]> = []
    const b = new StatusBoard((l, f) => { out.push([l, f]) })
    b.note('送鍵', 'ok', '有送到 :1')
    b.note('送鍵', 'ok', '有送到 :1')
    b.note('送鍵', 'fail', '沒有送到')
    b.note('複製物品', 'fail', '逾時', true)
    b.note('複製物品', 'fail', '逾時', true)
    expect(out).toEqual([['[linux] ✓ 送鍵:有送到 :1', false], ['[linux] ✗ 送鍵:沒有送到', true], ['[linux] ✗ 複製物品:逾時', true], ['[linux] ✗ 複製物品:逾時', true]])
  })
  it('匯出列出每一項,沒發生過的也看得到', () => {
    const b = new StatusBoard(() => {})
    b.note('手把', 'fail', '開不了')
    expect(b.lines()).toHaveLength(ITEMS.length)
    expect(b.lines().filter(l => l.endsWith('還沒發生'))).toHaveLength(ITEMS.length - 1)
    expect(b.lines().find(l => l.startsWith('✗ 手把:開不了'))).toBeTruthy()
  })
  it('發行版名稱', () => {
    expect(distro('NAME="SteamOS"\nPRETTY_NAME="SteamOS"\nVERSION_ID="3.7"\nBUILD_ID=20250101.1\n')).toBe('SteamOS 3.7 20250101.1')
    expect(distro('')).toBe('不明')
  })
})

describe('Steam 手把配置切換', () => {
  it('輸入裝置只留名稱與編號,不含藍牙位址', () => {
    expect(inputNames('I: Bus=0005 Vendor=054c Product=0ce6 Version=8100\nN: Name="DualSense"\nP: Phys=aa:bb:cc\nU: Uniq=11:22:33\n\nI: Bus=0003 Vendor=28de Product=11ff Version=0001\nN: Name="Pad 0"\n')).toBe('DualSense(054c:0ce6)、Pad 0(28de:11ff)')
    expect(inputNames('')).toBe('無')
  })
  it('只留時間與編號,桌面配置標出來', () => {
    const log = '[2026-12-31 15:58:00] Queueing activation for controller: 0 app: 2694490\n[2026-12-31 15:58:01] Loaded /home/someone/x.vdf\n[2026-12-31 15:58:02] Queueing activation for controller: 0 app: 413080\n'
    expect(steamInputLog(log)).toBe('2026-12-31 15:58:00 手把 0 → 2694490、2026-12-31 15:58:02 手把 0 → 413080(桌面配置)')
    expect(steamInputLog('別的內容')).toBe('沒有切換記錄')
    expect(steamInputLog('')).toBe('讀不到 controller.txt')
  })
})

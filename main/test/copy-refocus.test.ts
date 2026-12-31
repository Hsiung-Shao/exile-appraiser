// 聊天輸入框有游標時查價熱鍵沒反應(2026-12-13):切換一次焦點再重送複製鍵。
// 2026-12-25 起也守住「送給遊戲的一律是乾淨的 Ctrl + C」(不含 Alt:會叫出 QQ 截圖等用 Ctrl + Alt + C 的程式)。
// 假遊戲 + 假剪貼簿 + 假計時器:不開視窗、不碰系統剪貼簿、不送任何真實輸入。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ITEM = '物品種類: 法杖\r\n稀有度: 稀有\r\n腐屍 戰具\r\n調和法杖'

/** 假遊戲:聊天輸入框有游標 → 複製鍵無效;失去焦點後游標消失 */
const g = vi.hoisted(() => ({
  hotkeys: new Map<string, () => void>(),
  clip: '',
  caret: false,
  hover: true,
  gameFocus: true,
  overlayFocus: false,
  /** overlay 取得焦點失敗(Windows 拒絕前景切換) */
  denyOverlay: false,
  /** overlay 取得焦點後,使用者切到別的程式 */
  userLeaves: false,
  copyLatency: 15,
  /** 失去焦點多久聊天游標才消失 */
  caretClearMs: 0,
  down: new Set<string>(),
  /** 遊戲在前景時 Alt 改變的次數(浮窗每次都會切換格式 = 閃爍) */
  altToggles: 0,
  /** 程式自己按下過 Alt 的次數 */
  altPresses: 0,
  copies: 0,
  /** 最近一次按下 C 時遊戲看到的按鍵 */
  heldAtCopy: [] as string[],
  overlayActivations: 0,
  /** 遊戲收到單獨的 C(沒有 Ctrl) */
  bareC: 0,
  listeners: new Map<string, (e: any) => void>(),
  hookRunning: false
}))
/** 假全域掛鉤:事件非同步送到 JS,帶系統當下的修飾鍵 */
const emitKey = vi.hoisted(() => (type: string) => {
  if (!g.hookRunning) return
  const e = { ctrlKey: g.down.has('Ctrl'), altKey: g.down.has('Alt'), shiftKey: g.down.has('Shift'), keycode: 0 }
  setTimeout(() => { g.listeners.get(type)?.(e) }, 1)
})

vi.mock('electron', () => ({
  clipboard: { readText: async () => g.clip, writeText: async (t: string) => { g.clip = t } },
  globalShortcut: {
    register: (k: string, cb: () => void) => { g.hotkeys.set(k, cb); return true },
    unregisterAll: () => { g.hotkeys.clear() }
  },
  screen: { getCursorScreenPoint: () => ({ x: 10, y: 20 }) }
}))
// Linux 用自己的熱鍵攔截(linux/keys.ts):換成同一套假熱鍵,測試在哪個平台跑都一樣
vi.mock('../src/linux/keys', async (original) => {
  const { globalShortcut } = await import('electron')
  return { ...await original<object>(), GameHotkeys: function () { return globalShortcut }, modsReleased: async () => {} }
})
vi.mock('uiohook-napi', () => ({
  UiohookKey: new Proxy({}, { get: (_t, k) => k }),
  uIOhook: {
    on: (t: string, cb: (e: any) => void) => { g.listeners.set(t, cb) },
    off: (t: string) => { g.listeners.delete(t) },
    start: () => { g.hookRunning = true },
    stop: () => { g.hookRunning = false },
    keyToggle: (k: string, s: 'down' | 'up') => {
      if (k.startsWith('Alt') && s === 'down') g.altPresses++
      if (k === 'Alt' && g.gameFocus && g.down.has(k) !== (s === 'down')) g.altToggles++
      if (s === 'down') g.down.add(k); else g.down.delete(k)
      emitKey(s === 'down' ? 'keydown' : 'keyup')
    },
    keyTap: (k: string) => {
      if (k !== 'C') return
      g.copies++
      g.heldAtCopy = [...g.down].sort()
      if (g.gameFocus && !g.down.has('Ctrl')) g.bareC++
      emitKey('keydown')
      const ok = g.gameFocus && g.hover && !g.caret && g.down.has('Ctrl')
      if (ok) setTimeout(() => { g.clip = ITEM }, g.copyLatency)
    }
  }
}))
// 在 Linux 跑測試時送鍵出口走 X11 → 一律接到上面的假鍵盤
vi.mock('../src/key-out', async () => {
  const { uIOhook } = await import('uiohook-napi')
  return { keyTap: (k: never) => { uIOhook.keyTap(k) }, keyToggle: (k: never, s: 'down' | 'up') => { uIOhook.keyToggle(k, s) } }
})

import { uIOhook } from 'uiohook-napi'
import { Shortcuts } from '../src/Shortcuts'
import { UiohookGate } from '../src/uiohook-gate'
import { MISS_MS } from '../src/copy-refocus'

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
const setPlatform = (p: string) => { Object.defineProperty(process, 'platform', { value: p, configurable: true }) }

function setup (cfg: Record<string, unknown> = {}) {
  const items: Array<{ clipboard: string, focusOverlay: boolean, at: number, interactable: boolean }> = []
  const listeners: Array<(v: boolean) => void> = []
  const poeWindow = {
    isActive: true,
    get targetHasFocus () { return g.gameFocus },
    on: (_e: string, cb: (v: boolean) => void) => { listeners.push(cb) }
  }
  const setActive = (v: boolean) => { if (poeWindow.isActive !== v) { poeWindow.isActive = v; listeners.forEach(cb => { cb(v) }) } }
  const overlay = {
    wasUsedRecently: true,
    isInteractable: false,
    window: { isDestroyed: () => false, isFocused: () => g.overlayFocus },
    assertOverlayActive: () => {
      if (overlay.isInteractable) return
      overlay.isInteractable = true
      g.overlayActivations++
      setActive(false)
      if (g.denyOverlay) return
      // 原生事件晚一點才到;遊戲失焦 → 聊天游標消失
      setTimeout(() => { g.gameFocus = false; g.overlayFocus = !g.userLeaves; setTimeout(() => { if (!g.gameFocus) g.caret = false }, g.caretClearMs) }, 15)
    },
    assertGameActive: () => {
      if (!overlay.isInteractable) return
      overlay.isInteractable = false
      setActive(true)
      setTimeout(() => { g.gameFocus = true; g.overlayFocus = false }, 15)
    }
  }
  const s = new Shortcuts({
    mode: 'overlay',
    overlay: overlay as any,
    poeWindow: poeWindow as any,
    areaTracker: { removeListeners: () => {} } as any,
    gate: new UiohookGate(uIOhook, { log: () => {} }),
    onItem: (e) => { items.push({ clipboard: e.clipboard, focusOverlay: e.focusOverlay, at: Date.now(), interactable: overlay.isInteractable }) }
  })
  s.updateActions({ game: 'poe2', hotkey: 'D', hotkeyHold: 'Ctrl', hotkeyLocked: 'Ctrl + Alt + D', overlayKey: 'Shift + Space', restoreClipboard: false, ...cfg } as any)
  /** 使用者按下某個熱鍵;down = 手實際按著的鍵(省略 = 熱鍵本身) */
  const pressKeys = (accelerator: RegExp, down: string[]) => {
    const key = [...g.hotkeys.keys()].find(k => accelerator.test(k))
    if (!key) throw new Error(`沒有註冊 ${accelerator}:${[...g.hotkeys.keys()].join(' ')}`)
    g.down = new Set(down)
    g.hotkeys.get(key)!()
  }
  const press = (combo: 'quick' | 'locked') => {
    const key = [...g.hotkeys.keys()].find(k => /D$/.test(k) && /Alt/.test(k) === (combo === 'locked'))!
    g.down = new Set(combo === 'quick' ? ['Ctrl', 'D'] : ['Ctrl', 'Alt', 'D'])
    g.hotkeys.get(key)!()
  }
  return { items, overlay, press, pressKeys, shortcuts: s }
}

/** 使用者的手放開修飾鍵 */
const release = () => { for (const k of ['Alt', 'Ctrl']) { if (g.down.delete(k)) emitKey('keyup') } }

beforeEach(() => {
  vi.useFakeTimers()
  setPlatform('win32')
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  g.hotkeys.clear()
  Object.assign(g, { clip: '', caret: false, hover: true, gameFocus: true, overlayFocus: false, denyOverlay: false, userLeaves: false, copyLatency: 15, caretClearMs: 0, down: new Set(), altToggles: 0, altPresses: 0, copies: 0, overlayActivations: 0, bareC: 0, hookRunning: false })
  g.listeners.clear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  Object.defineProperty(process, 'platform', realPlatform)
})

describe('查價熱鍵:聊天輸入框有游標', () => {
  it.each(['quick', 'locked'] as const)('%s:切換焦點後讀到物品,開鎖定面板,按鍵全部放開', async (combo) => {
    g.caret = true
    const { items, overlay, press } = setup()
    press(combo)
    setTimeout(() => { release() }, 60)
    await vi.advanceTimersByTimeAsync(2000)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ clipboard: ITEM, focusOverlay: true, interactable: false })
    // 先還給遊戲、再由鎖定面板取得焦點
    expect(overlay.isInteractable).toBe(true)
    expect(g.overlayActivations).toBe(2)
    expect([...g.down]).toEqual([])
  })

  it('Ctrl+Alt+D:先放開 Alt 再送 Ctrl + C;Alt 只變一次、不重按;Ctrl 停 10 ms 才放開,放開後才開面板', async () => {
    const { items, press } = setup()
    g.copyLatency = 1
    press('locked')
    await vi.advanceTimersByTimeAsync(5)
    expect(g.copies).toBe(1)
    expect(g.heldAtCopy).toEqual(['Ctrl'])
    expect([...g.down]).toEqual(['Ctrl'])
    // 8 ms 就讀到物品,但 Ctrl 還沒放開 → 面板先不開(焦點一走,遊戲就收不到放開)
    await vi.advanceTimersByTimeAsync(4)
    expect(items).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(items).toHaveLength(1)
    expect(g.altToggles).toBe(1)
    expect(g.altPresses).toBe(0)
    expect([...g.down]).toEqual([])
  })

  it('Ctrl+Alt+D 送鍵前就放開修飾鍵:仍送出整組、不殘留', async () => {
    const { items, press } = setup()
    press('locked')
    g.down.clear()
    await vi.advanceTimersByTimeAsync(2000)
    expect(items).toHaveLength(1)
    // 不對遊戲送出單獨的 C(會打進聊天框 / 觸發遊戲按鍵),第一次就複製成功
    expect(g.bareC).toBe(0)
    expect(g.copies).toBe(1)
    expect([...g.down]).toEqual([])
  })

  it('正常查價不切換焦點、不多等', async () => {
    const { items, press } = setup()
    const t0 = Date.now()
    press('quick')
    await vi.advanceTimersByTimeAsync(2000)
    expect(items).toHaveLength(1)
    expect(items[0].focusOverlay).toBe(false)
    expect(items[0].at - t0).toBeLessThan(40)
    expect(g.copies).toBe(1)
    expect(g.overlayActivations).toBe(0)
  })

  it('第一輪切換太快、游標沒消失 → 第二輪停久一點就成功', async () => {
    g.caret = true
    g.caretClearMs = 100
    const { items, press } = setup()
    const t0 = Date.now()
    press('quick')
    setTimeout(() => { release() }, 300)
    await vi.advanceTimersByTimeAsync(3000)
    expect(items).toHaveLength(1)
    expect(items[0].at - t0).toBeLessThan(1200)
    expect(g.copies).toBe(3)
    expect([...g.down]).toEqual([])
  })

  it('游標下沒有物品:最多切換兩次,焦點在遊戲,之後還能再查', async () => {
    g.hover = false
    const { items, overlay, press } = setup()
    press('quick')
    await vi.advanceTimersByTimeAsync(3000)
    expect(items).toEqual([])
    expect(g.overlayActivations).toBe(2)
    expect(overlay.isInteractable).toBe(false)
    expect(g.gameFocus).toBe(true)
    g.hover = true
    press('quick')
    await vi.advanceTimersByTimeAsync(500)
    expect(items).toHaveLength(1)
  })

  it.each([['一直按著', 0, ['Ctrl']], ['重送前放開', 200, []], ['兩輪之間放開', 500, []]] as const)('Ctrl+D 落空、%s:系統的 Ctrl 與使用者的手一致', async (_n, releaseAt, left) => {
    g.hover = false
    const { items, press } = setup()
    press('quick')
    if (releaseAt) setTimeout(() => { release() }, releaseAt)
    await vi.advanceTimersByTimeAsync(3000)
    expect(items).toEqual([])
    expect(g.copies).toBe(3)
    expect(g.bareC).toBe(0)
    expect([...g.down]).toEqual(left)
    await vi.advanceTimersByTimeAsync(10000)
    expect(g.hookRunning).toBe(false) // 用完就關掉全域掛鉤
    expect(g.listeners.has('keyup')).toBe(false)
  })

  it('Ctrl+Alt+D 落空:按鍵全部放開', async () => {
    g.hover = false
    const { press } = setup()
    press('locked')
    await vi.advanceTimersByTimeAsync(3000)
    expect([...g.down]).toEqual([])
  })

  it('切換到一半才讀到(遊戲很慢):等焦點還給遊戲才開面板,不重送', async () => {
    g.copyLatency = MISS_MS + 30
    const { items, press } = setup()
    press('quick')
    await vi.advanceTimersByTimeAsync(2000)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ focusOverlay: false, interactable: false })
    expect(g.gameFocus).toBe(true)
    expect(g.copies).toBe(1)
  })

  it('使用者切到別的程式:不把遊戲拉回前景、不送鍵', async () => {
    g.caret = true
    g.userLeaves = true
    const { items, press } = setup()
    press('quick')
    await vi.advanceTimersByTimeAsync(3000)
    expect(items).toEqual([])
    expect(g.gameFocus).toBe(false)
    expect(g.copies).toBe(1)
  })

  it('overlay 拿不到焦點:放棄,互動狀態還原', async () => {
    g.caret = true
    g.denyOverlay = true
    const { overlay, press } = setup()
    press('quick')
    await vi.advanceTimersByTimeAsync(3000)
    expect(g.copies).toBe(1)
    expect(overlay.isInteractable).toBe(false)
  })

  it('非 Windows 不切換焦點', async () => {
    setPlatform('darwin')
    g.caret = true
    const { items, press } = setup()
    press('quick')
    await vi.advanceTimersByTimeAsync(2000)
    expect(items).toEqual([])
    expect(g.overlayActivations).toBe(0)
  })
})

describe('送給遊戲的複製鍵一律是 Ctrl + C(不叫出用 Ctrl + Alt + C 的程式)', () => {
  /** [說明, 設定, 熱鍵, 手按著的鍵] */
  const cases: Array<[string, Record<string, unknown>, RegExp, string[]]> = [
    ['快速 Ctrl + D', {}, /^(?!.*Alt).*D$/, ['Ctrl', 'D']],
    ['鎖定 Ctrl + Alt + D', {}, /Alt.*D$/, ['Ctrl', 'Alt', 'D']],
    ['鎖定 Ctrl + Alt + D(按右邊的 Alt)', {}, /Alt.*D$/, ['Ctrl', 'AltRight', 'D']],
    ['鎖定 Alt + D', { hotkeyLocked: 'Alt + D' }, /Alt.*D$/, ['Alt', 'D']],
    ['鎖定 Ctrl + Shift + D', { hotkeyLocked: 'Ctrl + Shift + D' }, /Shift.*D$/, ['Ctrl', 'Shift', 'D']],
    ['鎖定 Ctrl + Shift + D(按右邊的 Shift)', { hotkeyLocked: 'Ctrl + Shift + D' }, /Shift.*D$/, ['Ctrl', 'ShiftRight', 'D']],
    ['開 poedb Alt + W', { hotkeyPoedb: 'Alt + W' }, /Alt.*W$/, ['Alt', 'W']],
    ['單鍵 F6', { hotkeyLocked: 'F6' }, /^F6$/, ['F6']]
  ]
  for (const game of ['poe1', 'poe2']) {
    it.each(cases)(`${game} %s`, async (_n, cfg, accelerator, down) => {
      const { items, pressKeys } = setup({ game, ...cfg })
      pressKeys(accelerator, down)
      await vi.advanceTimersByTimeAsync(5)
      expect(g.copies).toBe(1)
      expect(g.heldAtCopy.filter(k => /^(Ctrl|Alt|Shift)/.test(k))).toEqual(['Ctrl'])
      release()
      await vi.advanceTimersByTimeAsync(1000)
      expect(items).toHaveLength(1)
      expect(g.altPresses).toBe(0)
      expect([...g.down]).toEqual([])
    })
  }

  it.each(['quick', 'locked'] as const)('聊天輸入框有游標而重送時也不送 Alt(%s)', async (combo) => {
    g.caret = true
    const { items, press } = setup()
    press(combo)
    await vi.advanceTimersByTimeAsync(2000)
    expect(g.copies).toBeGreaterThan(1)
    expect(g.heldAtCopy).toEqual(['Ctrl'])
    expect(g.altPresses).toBe(0)
    expect(items).toHaveLength(1)
  })

  it('重送時手還按著 D(自動重複):不會湊成 Ctrl + D 再觸發一次', async () => {
    g.caret = true
    const { items, press } = setup()
    const quick = [...g.hotkeys.entries()].find(([k]) => /D$/.test(k) && !/Alt/.test(k))![0]
    press('locked')
    // 每 1 ms 看一次:系統看到 Ctrl 按著、沒有 Alt = 自動重複的 D 會觸發快速查價
    let repeats = 0
    const repeat = setInterval(() => { if (g.gameFocus && g.down.has('Ctrl') && !g.down.has('Alt')) { repeats++; g.hotkeys.get(quick)?.() } }, 1)
    await vi.advanceTimersByTimeAsync(2000)
    clearInterval(repeat)
    expect(repeats).toBeGreaterThan(0)
    expect(items).toHaveLength(1)
    expect(g.copies).toBe(2)
    expect(g.bareC).toBe(0)
    expect([...g.down]).toEqual([])
  })

  it('手把觸發:Ctrl + C,按鍵全部放開後才開面板', async () => {
    const { items, shortcuts } = setup({ gamepad: { priceLocked: 'LB + A' } })
    shortcuts.triggerGamepad('priceLocked')
    await vi.advanceTimersByTimeAsync(5)
    expect(g.heldAtCopy).toEqual(['Ctrl'])
    await vi.advanceTimersByTimeAsync(1000)
    expect(items).toHaveLength(1)
    expect([...g.down]).toEqual([])
  })

  it('按住鍵選 Alt(Alt + D):不動使用者按著的 Alt(「按住鍵」追蹤要用),程式自己不按 Alt', async () => {
    const { items, pressKeys } = setup({ hotkeyHold: 'Alt', hotkeyLocked: '' })
    pressKeys(/Alt.*D$/, ['Alt', 'D'])
    await vi.advanceTimersByTimeAsync(1000)
    expect(items).toHaveLength(1)
    expect(items[0].focusOverlay).toBe(false)
    expect(g.altPresses).toBe(0)
    expect([...g.down]).toEqual(['Alt'])
  })
})

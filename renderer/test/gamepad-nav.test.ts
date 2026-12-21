// 2026-12-21 手把操控介面:方向挑選、按鍵邊緣 / 重複 / 捲動(純邏輯,假計時器)與接線
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAD, REPEAT_DELAY_MS, REPEAT_MS, createNavInput, dirOf, pickInDirection, type NavDir, type Rect } from '../src/web/gamepad-nav'

const box = (left: number, top: number, w = 40, h = 20): Rect => ({ left, top, right: left + w, bottom: top + h })

describe('dirOf', () => {
  it('方向鍵與左搖桿都算', () => {
    expect(dirOf(PAD.Up)).toBe('up')
    expect(dirOf(PAD.LDown)).toBe('down')
    expect(dirOf(PAD.LLeft)).toBe('left')
    expect(dirOf(PAD.Right)).toBe('right')
    expect(dirOf(PAD.A | PAD.RUp)).toBeNull()
  })
})

describe('pickInDirection', () => {
  // 兩欄三列的按鈕格
  const grid = [box(0, 0), box(100, 0), box(0, 40), box(100, 40), box(0, 80), box(100, 80)]
  const from = (i: number) => grid[i]
  const pick = (i: number, d: NavDir) => {
    const others = grid.filter((_, j) => j !== i)
    const k = pickInDirection(from(i), others, d)
    return k < 0 ? -1 : grid.indexOf(others[k])
  }
  it('上下左右走到同一欄 / 同一列的鄰居', () => {
    expect(pick(0, 'down')).toBe(2)
    expect(pick(2, 'down')).toBe(4)
    expect(pick(3, 'up')).toBe(1)
    expect(pick(2, 'right')).toBe(3)
    expect(pick(3, 'left')).toBe(2)
  })
  it('該方向沒有東西 = -1', () => {
    expect(pick(0, 'up')).toBe(-1)
    expect(pick(1, 'right')).toBe(-1)
  })
  it('第一欄往左沒有東西 → 不跳到上方較窄、中心偏左的按鈕(實跑懸浮選單發現)', () => {
    const settingsBtn = box(20, 500, 90, 30)
    const narrowAbove = box(20, 100, 46, 24) // 「全部」膠囊:中心比設定鈕偏左
    expect(pickInDirection(settingsBtn, [narrowAbove], 'left')).toBe(-1)
  })
  it('寬的元件下面有兩個 → 選投影重疊的那個,不選斜下方較近的', () => {
    const wide = box(0, 0, 200, 20)
    const cands = [box(300, 25), box(150, 60)]
    expect(pickInDirection(wide, cands, 'down')).toBe(1)
  })
})

describe('createNavInput', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const timers = {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (t: unknown) => { clearTimeout(t as never) },
    setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
    clearInterval: (t: unknown) => { clearInterval(t as never) }
  }
  function setup () {
    const log: string[] = []
    const nav = createNavInput({
      move: d => { log.push(d) },
      activate: () => { log.push('A') },
      step: d => { log.push(d > 0 ? 'next' : 'prev') },
      tab: d => { log.push(d > 0 ? 'tab+' : 'tab-') },
      scroll: dy => { log.push(`scroll${dy > 0 ? '+' : '-'}`) }
    }, timers)
    return { nav, log }
  }
  it('方向按下移動一次,按住 350 ms 後每 110 ms 重複,放開停止', () => {
    const { nav, log } = setup()
    nav.update(PAD.Down)
    expect(log).toEqual(['down'])
    vi.advanceTimersByTime(REPEAT_DELAY_MS - 1)
    expect(log).toEqual(['down'])
    vi.advanceTimersByTime(1 + REPEAT_MS * 3)
    expect(log).toEqual(['down', 'down', 'down', 'down'])
    nav.update(0)
    vi.advanceTimersByTime(1000)
    expect(log.length).toBe(4)
  })
  it('換方向立刻換;方向鍵與左搖桿同方向不重複觸發', () => {
    const { nav, log } = setup()
    nav.update(PAD.Down)
    nav.update(PAD.Down | PAD.LDown)
    nav.update(PAD.Right)
    expect(log).toEqual(['down', 'right'])
  })
  it('✕ / A、L1 / R1 只在按下那一刻觸發', () => {
    const { nav, log } = setup()
    nav.update(PAD.A); nav.update(PAD.A); nav.update(0); nav.update(PAD.A)
    nav.update(PAD.A | PAD.RB); nav.update(PAD.LB)
    nav.update(PAD.RT); nav.update(PAD.RT | PAD.LT)
    expect(log).toEqual(['A', 'A', 'next', 'prev', 'tab+', 'tab-'])
  })
  it('右搖桿按住持續捲動,放開停', () => {
    const { nav, log } = setup()
    nav.update(PAD.RDown)
    vi.advanceTimersByTime(50)
    const n = log.length
    expect(n).toBeGreaterThan(2)
    expect(log.every(l => l === 'scroll+')).toBe(true)
    nav.update(0)
    vi.advanceTimersByTime(200)
    expect(log.length).toBe(n)
  })
})

describe('接線', () => {
  it('只在 overlay 掛上;按鍵位元與 main 相同', () => {
    expect(readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')).toContain('if (Host.isOverlay) installGamepadNav(Host)')
    const main = readFileSync(new URL('../../main/src/gamepad.ts', import.meta.url), 'utf8')
    expect(main).toContain(`LUp: 0x${PAD.LUp.toString(16)}, LDown: 0x${PAD.LDown.toString(16)}, LLeft: 0x${PAD.LLeft.toString(16)}, LRight: 0x${PAD.LRight.toString(16)}, RUp: 0x${PAD.RUp.toString(16)}, RDown: 0x${PAD.RDown.toString(16)}`)
  })
})

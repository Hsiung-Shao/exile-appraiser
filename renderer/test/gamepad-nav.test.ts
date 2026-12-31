// 2026-12-21 手把操控介面:方向挑選、按鍵邊緣 / 重複 / 捲動(純邏輯,假計時器)與接線
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAD, REPEAT_DELAY_MS, REPEAT_MS, bumpNumber, createNavInput, dirOf, pickInDirection, type NavDir, type Rect } from '../src/web/gamepad-nav'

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
  it('查價面板:從寬的元件往下,左邊的開關比右邊近 3 px 的數值框優先(實跑重現的版面)', () => {
    const wideCardHeader = box(122, 236, 400, 22)
    const numberInput = box(433, 307, 60, 20)
    const modSwitch = box(122, 310, 30, 18)
    expect(pickInDirection(wideCardHeader, [numberInput, modSwitch], 'down')).toBe(1)
    // 從開關往下仍是下一個開關,不跳到右邊的數值框
    expect(pickInDirection(modSwitch, [box(433, 357, 60, 20), box(122, 360, 30, 18)], 'down')).toBe(1)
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
      scroll: dy => { log.push(`scroll${dy > 0 ? '+' : '-'}`) },
      bump: d => { log.push(d > 0 ? '+1' : '-1') }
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
  it('△ / Y 加、□ / X 減,按住重複,放開停', () => {
    const { nav, log } = setup()
    nav.update(PAD.Y)
    vi.advanceTimersByTime(REPEAT_DELAY_MS + REPEAT_MS)
    nav.update(PAD.X)
    nav.update(0)
    vi.advanceTimersByTime(1000)
    expect(log).toEqual(['+1', '+1', '-1'])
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

describe('數值欄位加減', () => {
  const el = (value: string, step = '', min = '', max = '') => ({ value, step, min, max })
  it('照欄位的一格加減,不對齊格線、不超出範圍', () => {
    expect(bumpNumber(el('35'), 1)).toBe('36')
    expect(bumpNumber(el('0.29', '0.01'), 1)).toBe('0.3')
    expect(bumpNumber(el('7', '5'), -1)).toBe('2')
    expect(bumpNumber(el('10', '1', '0', '10'), 1)).toBe('10')
    expect(bumpNumber(el('0', '1', '0'), -1)).toBe('0')
    expect(bumpNumber(el('1.5', 'any'), 1)).toBe('2.5')
  })
  it('空的從最小值(沒有就 0)開始', () => {
    expect(bumpNumber(el('', '1', '20', '40'), 1)).toBe('20')
    expect(bumpNumber(el(''), -1)).toBe('0')
  })
})

describe('按下 = 滑鼠點擊(detail 1)', () => {
  it('不用 el.click()(detail 0 會被查價面板開關當成 Enter 誤觸略過);外框被 Vue 蓋掉會補回;只有真的滑鼠操作才清外框', () => {
    const src = readFileSync(new URL('../src/web/gamepad-nav.ts', import.meta.url), 'utf8')
    expect(src).toContain("new MouseEvent('click', opts)")
    expect(src).toMatch(/detail: 1/)
    expect(src).not.toMatch(/cur\.click\(\)/)
    expect(src).toContain('new MutationObserver')
    expect(src).toContain('if (e.isTrusted) clear()')
    // 會略過 detail 0 的上游寫法還在(所以手把一定要送 detail 1)
    expect(readFileSync(new URL('../../poe1/src/web/price-check/filters/FilterModifier.vue', import.meta.url), 'utf8')).toContain('if (e.detail === 0) return')
  })
})

describe('設定視窗左選單(使用者要求)', () => {
  it('開設定從左選單目前那一頁開始;上下只在選單裡移動並切換分頁;從內容往左回到目前那一頁', () => {
    const src = readFileSync(new URL('../src/web/gamepad-nav.ts', import.meta.url), 'utf8')
    expect(src).toContain("list.find(el => el.matches('.settings-window .sw-nav-item.on'))")
    expect(src).toContain('settingsOpen.observe(document.body')
    expect(src).toMatch(/cur\.matches\(NAV\) && \(dir === 'up' \|\| dir === 'down'\)/)
    expect(src).toContain('if (t) { pressElement(t); mark(t) }')
    expect(src).toContain("document.querySelector<HTMLElement>(`${NAV}.on`)")
  })
})

describe('接線', () => {
  it('只在 overlay 掛上;按鍵位元與 main 相同', () => {
    expect(readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')).toContain('if (Host.isOverlay) installGamepadNav(Host)')
    const main = readFileSync(new URL('../../main/src/gamepad.ts', import.meta.url), 'utf8')
    expect(main).toContain(`LUp: 0x${PAD.LUp.toString(16)}, LDown: 0x${PAD.LDown.toString(16)}, LLeft: 0x${PAD.LLeft.toString(16)}, LRight: 0x${PAD.LRight.toString(16)}, RUp: 0x${PAD.RUp.toString(16)}, RDown: 0x${PAD.RDown.toString(16)}`)
  })
})

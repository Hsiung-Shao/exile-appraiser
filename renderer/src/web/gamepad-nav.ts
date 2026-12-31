/**
 * 2026-12-21 使用者要求:overlay 可互動時(懸浮選單、鎖定的查價面板、設定視窗)用手把操控介面。
 * main(gamepad.ts)只在 overlay 可互動時送手把狀態(按鍵 + 搖桿方向遮罩);○ / B 在 main 當成 Esc(回遊戲),這裡收不到。
 *
 * - 方向鍵 / 左搖桿:往該方向最近的可操作元件移動(按住 350 ms 後每 110 ms 重複)
 * - ✕ / A:按下目前的元件(文字框 / 下拉選單只取得焦點)
 * - 右搖桿上下:捲動目前元件所在的捲動區(按住持續捲)
 * - L1 / R1(LB / RB):照畫面順序的上一個 / 下一個(方向找不到時的退路)
 * - L2 / R2(LT / RT):設定視窗的上一個 / 下一個分頁(左選單可能被懸浮選單蓋住)
 * - 焦點在下拉選單 / 滑桿上:左右改值,上下照常移動
 * - 焦點在數值欄位上:□ / X 減、△ / Y 加(按住連續變;左右留給移動,否則走不過整排數值框)
 * 目前的元件加 class `ppz-pad-focus`(外框),滑鼠一動就拿掉。
 *
 * 純邏輯(方向挑選、按鍵邊緣與重複)可測;DOM 接線在 `installGamepadNav`。
 */

export const PAD = {
  Up: 0x0001, Down: 0x0002, Left: 0x0004, Right: 0x0008,
  LB: 0x0100, RB: 0x0200, LT: 0x10000, RT: 0x20000, A: 0x1000, B: 0x2000, X: 0x4000, Y: 0x8000,
  LUp: 0x40000, LDown: 0x80000, LLeft: 0x100000, LRight: 0x200000, RUp: 0x400000, RDown: 0x800000
} as const

export type NavDir = 'up' | 'down' | 'left' | 'right'
export interface Rect { left: number, top: number, right: number, bottom: number }

/** 遮罩 → 目前按著的方向(方向鍵與左搖桿合併;斜向取第一個) */
export function dirOf (mask: number): NavDir | null {
  if (mask & (PAD.Up | PAD.LUp)) return 'up'
  if (mask & (PAD.Down | PAD.LDown)) return 'down'
  if (mask & (PAD.Left | PAD.LLeft)) return 'left'
  if (mask & (PAD.Right | PAD.LRight)) return 'right'
  return null
}

/**
 * 從 `from` 往 `dir` 挑最近的候選(回傳索引,沒有 = -1)。
 * 只看整個落在該方向的(容許 4 px 重疊);垂直方向的投影有重疊算 0 偏移,分數 = 主軸距離 + 偏移 × 2(偏向同一列 / 同一欄)。
 */
export function pickInDirection (from: Rect, cands: Rect[], dir: NavDir): number {
  const fc = { x: (from.left + from.right) / 2, y: (from.top + from.bottom) / 2 }
  let best = -1
  let bestScore = Infinity
  cands.forEach((r, i) => {
    const c = { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }
    let primary: number
    let secondary: number
    if (dir === 'up' || dir === 'down') {
      primary = dir === 'down' ? r.top - from.bottom : from.top - r.bottom
      // 要整個在那一邊(容許 4 px 重疊);只看中心會從第一欄往左跳到上面較窄的按鈕
      if (primary < -4 || (dir === 'down' ? c.y - fc.y : fc.y - c.y) <= 1) return
      const overlap = Math.min(r.right, from.right) - Math.max(r.left, from.left)
      secondary = overlap > 0 ? 0 : Math.abs(c.x - fc.x)
    } else {
      primary = dir === 'right' ? r.left - from.right : from.left - r.right
      if (primary < -4 || (dir === 'right' ? c.x - fc.x : fc.x - c.x) <= 1) return
      const overlap = Math.min(r.bottom, from.bottom) - Math.max(r.top, from.top)
      secondary = overlap > 0 ? 0 : Math.abs(c.y - fc.y)
    }
    // 上下移動時偏向左緣對齊的(閱讀順序):查價面板同一列左邊是開關、右邊是數值框,
    // 從寬的元件往下兩個都「投影重疊」,數值框只近 3 px 就一直被選到,開關永遠選不到(2026-12-21 使用者回報)
    const align = dir === 'up' || dir === 'down' ? Math.abs(r.left - from.left) * 0.1 : 0
    const score = Math.max(0, primary) + secondary * 2 + align
    if (score < bestScore) { bestScore = score; best = i }
  })
  return best
}

export interface NavActions {
  move: (dir: NavDir) => void
  activate: () => void
  step: (delta: 1 | -1) => void
  tab: (delta: 1 | -1) => void
  scroll: (dy: number) => void
  /** 數值欄位加減 */
  bump: (delta: 1 | -1) => void
}

export interface NavTimers {
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (t: unknown) => void
  setInterval: (fn: () => void, ms: number) => unknown
  clearInterval: (t: unknown) => void
}

export const REPEAT_DELAY_MS = 350
export const REPEAT_MS = 110
export const SCROLL_TICK_MS = 16
export const SCROLL_STEP_PX = 14

/** 手把遮罩 → 動作(邊緣觸發、方向按住重複、右搖桿持續捲動) */
export function createNavInput (act: NavActions, timers: NavTimers) {
  let prev = 0
  let repeat: unknown = null
  let repeatDir: NavDir | null = null
  let scrollTimer: unknown = null
  let scrollDir = 0
  let bump: unknown = null
  let bumpDir = 0

  const stopBump = () => {
    if (bump != null) { timers.clearTimeout(bump); timers.clearInterval(bump) }
    bump = null
    bumpDir = 0
  }
  const stopRepeat = () => {
    if (repeat != null) { timers.clearTimeout(repeat); timers.clearInterval(repeat) }
    repeat = null
    repeatDir = null
  }
  const startRepeat = (dir: NavDir) => {
    stopRepeat()
    repeatDir = dir
    repeat = timers.setTimeout(() => {
      repeat = timers.setInterval(() => { act.move(dir) }, REPEAT_MS)
    }, REPEAT_DELAY_MS)
  }

  return {
    update (mask: number): void {
      const pressed = mask & ~prev
      prev = mask
      const dir = dirOf(mask)
      if (dir !== repeatDir) {
        stopRepeat()
        if (dir) { act.move(dir); startRepeat(dir) }
      }
      if (pressed & PAD.A) act.activate()
      if (pressed & PAD.LB) act.step(-1)
      if (pressed & PAD.RB) act.step(1)
      if (pressed & PAD.LT) act.tab(-1)
      if (pressed & PAD.RT) act.tab(1)
      const bd = mask & PAD.Y ? 1 : mask & PAD.X ? -1 : 0
      if (bd !== bumpDir) {
        stopBump()
        bumpDir = bd
        if (bd) {
          act.bump(bd)
          bump = timers.setTimeout(() => { bump = timers.setInterval(() => { act.bump(bd) }, REPEAT_MS) }, REPEAT_DELAY_MS)
        }
      }
      const sd = mask & PAD.RUp ? -1 : mask & PAD.RDown ? 1 : 0
      if (sd !== scrollDir) {
        if (scrollTimer != null) timers.clearInterval(scrollTimer)
        scrollTimer = null
        scrollDir = sd
        if (sd) {
          act.scroll(sd * SCROLL_STEP_PX)
          scrollTimer = timers.setInterval(() => { act.scroll(sd * SCROLL_STEP_PX) }, SCROLL_TICK_MS)
        }
      }
    },
    dispose (): void {
      stopRepeat()
      stopBump()
      if (scrollTimer != null) timers.clearInterval(scrollTimer)
      scrollTimer = null
      prev = 0
      scrollDir = 0
    }
  }
}

const FOCUSABLE = [
  'button', 'a[href]', 'input:not([type="hidden"])', 'select', 'textarea', 'summary',
  '[tabindex]:not([tabindex="-1"])', '[role="button"]', '[role="switch"]', '[role="tab"]', '[role="radio"]', '[role="option"]', '[role="menuitem"]'
].join(',')

export const PAD_FOCUS_CLASS = 'ppz-pad-focus'

function visible (el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return false
  if (el.closest('[inert],[aria-hidden="true"]')) return false
  const r = el.getBoundingClientRect()
  if (r.width < 2 || r.height < 2) return false
  if (r.bottom < 0 || r.right < 0 || r.top > window.innerHeight || r.left > window.innerWidth) return false
  const cs = getComputedStyle(el)
  return cs.visibility !== 'hidden' && cs.pointerEvents !== 'none'
}

/** 操控範圍:開著的對話框(最上層那個)→ 整頁 */
function scopeRoot (): ParentNode {
  const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"], .modal')].filter(d => d.getBoundingClientRect().width > 0)
  return dialogs.length ? dialogs[dialogs.length - 1] : document
}

/**
 * 中心點真的看得到(沒被別的圖層蓋住、沒被捲動區切掉)。
 * 懸浮選單疊在設定視窗上(z 56)時,被選單蓋住的設定左選單不會被選到(2026-12-21 實跑發現)。
 */
function onTop (el: HTMLElement): boolean {
  const r = el.getBoundingClientRect()
  const x = Math.min(window.innerWidth - 1, Math.max(0, (r.left + r.right) / 2))
  const y = Math.min(window.innerHeight - 1, Math.max(0, (r.top + r.bottom) / 2))
  const top = document.elementFromPoint(x, y)
  return top != null && (top === el || el.contains(top))
}

function candidates (): HTMLElement[] {
  return [...scopeRoot().querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => visible(el) && onTop(el))
}

function scrollParent (el: Element | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const cs = getComputedStyle(p)
    if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1) return p
  }
  return null
}

/** 掛上手把介面操控(只在 Electron overlay;預覽收不到 gamepad-nav)。回傳解除函式 */
export function installGamepadNav (host: { onGamepadNav: (cb: (mask: number) => void) => () => void }): () => void {
  let current: HTMLElement | null = null
  let moved = 0

  // Vue 重新算 class 綁定時會把外框的 class 蓋掉(按下開關後外框消失)→ 盯著目前元件的 class,被拿掉就補回
  const keepClass = new MutationObserver(() => {
    if (current && !current.classList.contains(PAD_FOCUS_CLASS)) current.classList.add(PAD_FOCUS_CLASS)
  })
  const mark = (el: HTMLElement | null) => {
    keepClass.disconnect()
    current?.classList.remove(PAD_FOCUS_CLASS)
    current = el
    if (!el) return
    keepClass.observe(el, { attributes: true, attributeFilter: ['class'] })
    moved = 0
    el.classList.add(PAD_FOCUS_CLASS)
    el.focus({ preventScroll: true })
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const live = (): HTMLElement | null => {
    if (current && current.isConnected && visible(current) && scopeRoot().contains(current)) return current
    const a = document.activeElement as HTMLElement | null
    if (a && a !== document.body && a.matches(FOCUSABLE) && visible(a) && scopeRoot().contains(a)) return a
    return null
  }

  // 第一次按方向:設定視窗開著就從左選單目前那一頁開始(2026-12-21 使用者要求),再往右進內容
  const startOf = (list: HTMLElement[]): HTMLElement => {
    const tab = list.find(el => el.matches('.settings-window .sw-nav-item.on'))
    return tab ?? list[0]
  }
  // 設定視窗打開時外框還在別的地方(懸浮選單的「設定」鈕)→ 換到左選單目前那一頁
  let settingsWasOpen = false
  const settingsOpen = new MutationObserver(() => {
    const open = document.querySelector('.settings-window') != null
    if (open && !settingsWasOpen && current) {
      const tab = document.querySelector<HTMLElement>('.settings-window .sw-nav-item.on')
      if (tab && visible(tab)) mark(tab)
    }
    settingsWasOpen = open
  })
  settingsOpen.observe(document.body, { childList: true, subtree: true })

  const actions: NavActions = {
    move (dir) {
      const cur = live()
      const list = candidates()
      if (!list.length) return
      if (!cur) { mark(startOf(list)); return }
      if ((dir === 'left' || dir === 'right') && adjust(cur, dir === 'right' ? 1 : -1)) return
      // 設定視窗左選單(2026-12-21 使用者要求):上下只在選單裡移動並切換分頁,往右才進內容;從內容往左回到目前那一頁
      const NAV = '.settings-window .sw-nav-item'
      if (cur.matches(NAV) && (dir === 'up' || dir === 'down')) {
        const tabs = candidates().filter(el => el.matches(NAV))
        const i = tabs.indexOf(cur)
        const t = tabs[i + (dir === 'down' ? 1 : -1)]
        if (t) { pressElement(t); mark(t) }
        return
      }
      const pick = () => {
        const others = candidates().filter(el => el !== cur)
        const i = pickInDirection(cur.getBoundingClientRect(), others.map(el => el.getBoundingClientRect()), dir)
        return i >= 0 ? others[i] : null
      }
      let next = pick()
      if (next && dir === 'left' && next.matches(NAV) && !cur.matches(NAV)) next = document.querySelector<HTMLElement>(`${NAV}.on`) ?? next
      if (next) { mark(next); return }
      // 上下找不到:可能在捲動區外 → 先捲六成,下一幀再找一次
      const box = (dir === 'up' || dir === 'down') ? scrollParent(cur) : null
      if (!box) return
      const before = box.scrollTop
      box.scrollBy({ top: (dir === 'down' ? 1 : -1) * box.clientHeight * 0.6 })
      if (box.scrollTop === before) return
      requestAnimationFrame(() => { const n = pick(); if (n) mark(n) })
    },
    activate () {
      const cur = live()
      if (!cur) { const list = candidates(); if (list.length) mark(list[0]); return }
      if (cur instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(cur.type)) { cur.focus(); return }
      if (cur instanceof HTMLSelectElement || cur instanceof HTMLTextAreaElement) { cur.focus(); return }
      pressElement(cur)
    },
    step (delta) {
      const list = candidates()
      if (!list.length) return
      const i = current ? list.indexOf(current) : -1
      mark(list[(i + delta + list.length) % list.length] ?? list[0])
    },
    tab (delta) {
      const sw = document.querySelector<HTMLElement>('.settings-window')
      if (!sw) return
      const tabs = [...sw.querySelectorAll<HTMLElement>('.sw-nav-item')].filter(visible)
      if (!tabs.length) return
      const i = tabs.findIndex(t => t.classList.contains('on'))
      const next = tabs[(i + delta + tabs.length) % tabs.length]
      next.click()
      mark(next)
    },
    scroll (dy) {
      const box = scrollParent(live()) ?? scrollParent(candidates()[0] ?? null)
      box?.scrollBy({ top: dy })
    },
    bump (delta) {
      const el = live()
      if (!(el instanceof HTMLInputElement) || el.type !== 'number' || el.readOnly) return
      el.value = bumpNumber(el, delta)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }

  const nav = createNavInput(actions, {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (t) => { clearTimeout(t as ReturnType<typeof setTimeout>) },
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (t) => { clearInterval(t as ReturnType<typeof setInterval>) }
  })
  const off = host.onGamepadNav((mask) => { nav.update(mask) })
  const style = document.createElement('style')
  style.textContent = `.${PAD_FOCUS_CLASS} { outline: 2px solid var(--gold, #d4a640) !important; outline-offset: 2px; border-radius: 4px; }`
  document.head.appendChild(style)
  const clear = () => { mark(null) }
  // 滑鼠真的動了(累積 > 8 px)才拿掉外框:手把操控時滑鼠的小抖動 / 合成事件不算
  const onMove = (e: MouseEvent) => {
    if (!current || !e.isTrusted) return
    moved += Math.abs(e.movementX) + Math.abs(e.movementY)
    if (moved > 8) { moved = 0; clear() }
  }
  window.addEventListener('mousemove', onMove, { passive: true })
  // 手把按下時自己送的滑鼠事件(isTrusted false)不算
  const onDown = (e: MouseEvent) => { if (e.isTrusted) clear() }
  window.addEventListener('mousedown', onDown, { passive: true })
  return () => {
    off(); nav.dispose(); clear(); keepClass.disconnect(); settingsOpen.disconnect(); style.remove()
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mousedown', onDown)
  }
}

/**
 * 按下 = 一次滑鼠點擊(`detail: 1`)。不能用 `el.click()`:那是 detail 0,
 * 移植自 APT 的查價面板開關把 detail 0 當成鍵盤 Enter 誤觸而略過(FilterModifier `toggleFilter`,2026-12-21 使用者回報勾選不了)。
 */
export function pressElement (el: HTMLElement): void {
  const r = el.getBoundingClientRect()
  const opts = { bubbles: true, cancelable: true, composed: true, detail: 1, button: 0, clientX: (r.left + r.right) / 2, clientY: (r.top + r.bottom) / 2, view: window }
  el.dispatchEvent(new MouseEvent('mousedown', { ...opts, buttons: 1 }))
  el.dispatchEvent(new MouseEvent('mouseup', opts))
  el.dispatchEvent(new MouseEvent('click', opts))
}

/** 數值欄位加減一格後的值。不用 `stepUp`:`step="any"` 會丟例外,而且會把值對齊到格線;空的從 min(沒有就 0)開始 */
export function bumpNumber (el: { value: string, step: string, min: string, max: string }, delta: 1 | -1): string {
  const num = (s: string): number | null => s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : null
  const step = Math.abs(num(el.step) ?? 0) || 1
  const min = num(el.min)
  const cur = num(el.value)
  let v = cur == null ? min ?? 0 : cur + delta * step
  if (min != null) v = Math.max(min, v)
  const max = num(el.max)
  if (max != null) v = Math.min(max, v)
  return String(Number(v.toFixed(6)))
}

/** 下拉選單 / 滑桿:左右改值。改了回傳 true */
function adjust (el: HTMLElement, delta: 1 | -1): boolean {
  if (el instanceof HTMLSelectElement) {
    const i = Math.min(el.options.length - 1, Math.max(0, el.selectedIndex + delta))
    if (i === el.selectedIndex) return true
    el.selectedIndex = i
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }
  if (el instanceof HTMLInputElement && el.type === 'range') {
    if (delta > 0) el.stepUp(); else el.stepDown()
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }
  return false
}

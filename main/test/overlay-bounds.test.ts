import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'

/** 2026-12-15:從螢幕左緣拖曳框選 → 按到 overlay 的縮放邊框,整層縮成 1772 寬、往右偏 788 px,直到重開 */
const overlay = vi.hoisted(() => ({ activateOverlay: vi.fn(), focusTarget: vi.fn() }))
vi.mock('electron', () => ({ BrowserWindow: class {}, dialog: {}, screen: { screenToDipRect: (_w: unknown, r: object) => ({ ...r }) } }))
vi.mock('electron-overlay-window', () => ({ OverlayController: overlay }))

import { OverlayWindow } from '../src/windowing/OverlayWindow'
import { boundsDrifted, overlayBorderOpts } from '../src/windowing/overlay-bounds'

const GAME = { x: 0, y: 0, width: 2560, height: 1440 }
const SHRUNK = { x: 788, y: 0, width: 1772, height: 1440 }
const realPlatform = process.platform
const setPlatform = (value: string) => { Object.defineProperty(process, 'platform', { value }) }

function setup (bounds: typeof GAME, target = GAME) {
  let focusCb: (focused: boolean) => void = () => {}
  const win = Object.assign(new EventEmitter(), {
    webContents: new EventEmitter(),
    isDestroyed: () => false,
    isFocused: () => false,
    getBounds: () => bounds,
    setBounds: vi.fn((b: typeof GAME) => { bounds = b }),
    setAlwaysOnTop: vi.fn()
  })
  const game = Object.assign(new EventEmitter(), {
    isTracking: true, isActive: true, bounds: target, onAttach: () => {}, onFocusChange: (cb: typeof focusCb) => { focusCb = cb }
  })
  const w = new OverlayWindow(win as never, () => {}, game as never)
  return { w, win, focus: (v: boolean) => { focusCb(v) } }
}

beforeEach(() => { setPlatform('win32'); vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}); overlay.activateOverlay.mockClear() })
afterEach(() => { setPlatform(realPlatform); vi.restoreAllMocks() })

describe('overlay 大小 / 位置跟著遊戲', () => {
  it('Windows 的 overlay 沒有縮放邊框,而且排在套件預設之後(不被 resizable: true 蓋掉)', () => {
    expect(overlayBorderOpts('win32')).toEqual({ resizable: false })
    expect(overlayBorderOpts('darwin')).toEqual({})
    const src = fs.readFileSync(path.join(__dirname, '../src/main.ts'), 'utf8')
    expect(src).toMatch(/\.\.\.OVERLAY_WINDOW_OPTS,\s+\.\.\.overlayBorderOpts\(process\.platform\),/)
  })

  it('被縮小過:叫出 overlay 時先拉回遊戲大小,再取得焦點', () => {
    const { w, win } = setup(SHRUNK)
    w.assertOverlayActive()
    expect(win.setBounds).toHaveBeenCalledExactlyOnceWith(GAME)
    expect(win.setBounds.mock.invocationCallOrder[0]).toBeLessThan(overlay.activateOverlay.mock.invocationCallOrder[0])
  })

  it('切回遊戲時也拉回(符文價格不必先叫出 overlay);失焦不動', () => {
    const { win, focus } = setup(SHRUNK)
    focus(false)
    expect(win.setBounds).not.toHaveBeenCalled()
    focus(true)
    expect(win.setBounds).toHaveBeenCalledExactlyOnceWith(GAME)
  })

  it('大小相同 / 只差取整、還沒有遊戲大小、macOS → 不動', () => {
    for (const s of [setup(GAME), setup({ ...GAME, width: 2559 }), setup(SHRUNK, { x: 0, y: 0, width: 0, height: 0 })]) {
      s.focus(true); s.w.assertOverlayActive()
      expect(s.win.setBounds).not.toHaveBeenCalled()
    }
    setPlatform('darwin')
    const mac = setup(SHRUNK)
    mac.focus(true)
    expect(mac.win.setBounds).not.toHaveBeenCalled()
    expect(boundsDrifted(SHRUNK, GAME)).toBe(true)
  })
})

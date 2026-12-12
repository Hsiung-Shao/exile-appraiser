// 查價熱鍵優先(2026-12-12):熱鍵處理期間背景掃描讓出 main。假時鐘 + 假擷取,不送任何按鍵。
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AFTER_ITEM_MS, CTRL_HOLD_MAX_MS, HOTKEY_HOLD_RETRY_MS, HotkeyPriority } from '../src/hotkey-priority'
import { RuneshapeScan, type Fingerprint } from '../src/ocr/runeshape-scan'
import { nextTickDelay } from '../src/ocr/panel-scan'

describe('HotkeyPriority', () => {
  function make () {
    const s = { t: 1000, reading: false }
    return { s, p: new HotkeyPriority({ reading: () => s.reading, now: () => s.t }) }
  }
  it('平常不擋;等物品文字期間擋', () => {
    const { s, p } = make()
    expect(p.held()).toBe(false)
    s.reading = true
    expect(p.held()).toBe(true)
    s.reading = false
    expect(p.held()).toBe(false)
  })
  it('按住 Ctrl 擋,放開就不擋;按很久(Ctrl + 點擊搬東西)到上限恢復掃描', () => {
    const { s, p } = make()
    p.setCtrl('down')
    expect(p.held()).toBe(true)
    p.setCtrl('up')
    expect(p.held()).toBe(false)
    p.setCtrl('down')
    s.t += CTRL_HOLD_MAX_MS
    expect(p.held()).toBe(false)
    p.setCtrl('unavailable')
    expect(p.held()).toBe(false)
  })
  it('讀到物品後留一小段給面板', () => {
    const { s, p } = make()
    p.noteItem()
    expect(p.held()).toBe(true)
    s.t += AFTER_ITEM_MS
    expect(p.held()).toBe(false)
  })
})

describe('掃描讓出 main', () => {
  function scanWith (hold: () => boolean, onCapture = () => {}) {
    const n = { captures: 0, ocrs: 0 }
    const frame: Fingerprint = { w: 64, h: 40, data: new Uint8Array(64 * 40).fill(10) }
    const scan = new RuneshapeScan({
      config: () => ({ enabled: true, game: 'poe2', region: { x: 0.5, y: 0.25, w: 0.25, h: 0.5 }, intervalMs: 3000 }),
      env: () => ({ overlay: true, gameActive: true, bounds: { x: 0, y: 0, width: 2000, height: 1000 } }),
      ocrBusy: () => false,
      hotkeyHold: hold,
      capture: async () => {
        n.captures++
        onCapture()
        return {
          size: { w: 2000, h: 1000 },
          offset: { x: 0, y: 0 },
          client: { w: 2000, h: 1000 },
          fingerprint: () => frame,
          recognize: async () => { n.ocrs++; return { lines: [], ms: 1 } }
        }
      },
      send: () => {},
      log: () => {}
    })
    return { scan, n }
  }

  it('熱鍵處理中 → 不擷取,很快再看;放行後照常掃描', async () => {
    let held = true
    const { scan, n } = scanWith(() => held)
    const r = await scan.tick()
    expect(r).toEqual({ kind: 'hotkey-hold' })
    expect(n.captures).toBe(0)
    expect(nextTickDelay(r, 3000)).toBe(HOTKEY_HOLD_RETRY_MS)
    expect(nextTickDelay(r, 100)).toBe(100)
    held = false
    expect((await scan.tick()).kind).toBe('ocr')
  })

  it('擷取期間按下熱鍵(排在事件迴圈)→ 先跑熱鍵、這個 tick 不做放大編碼 OCR;下一個 tick 補做', async () => {
    let held = false
    const { scan, n } = scanWith(() => held, () => { if (n.captures === 1) setImmediate(() => { held = true }) })
    expect(await scan.tick()).toEqual({ kind: 'hotkey-hold' })
    expect(n).toEqual({ captures: 1, ocrs: 0 })
    expect(scan.busy).toBe(false)
    held = false
    // 沒有留下差分基準:同一個畫面仍會 OCR,不會被當成「沒變」略過
    expect((await scan.tick()).kind).toBe('ocr')
    expect(n.ocrs).toBe(1)
  })

  it('main.ts 接線:三個掃描都接、Ctrl 狀態與物品送出都有通知', () => {
    const main = fs.readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
    expect(main.match(/^ {4}hotkeyHold,$/gm)).toHaveLength(3)
    expect(main).toContain('ctrlWatch?.onState((s) => { hotkeyPriority.setCtrl(s) })')
    expect(main).toContain('hotkeyPriority.noteItem()')
    expect(main).toContain('reading: () => shortcuts.clipboard.isPolling')
  })
})

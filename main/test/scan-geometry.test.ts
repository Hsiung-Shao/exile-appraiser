// 辨識區域 / 擷取幾何:混合縮放的多螢幕、超寬畫面分塊定位、換長寬比後的手動區域
import { describe, expect, it } from 'vitest'
import { displayRect, pickDisplayIndex, planOverlayShot } from '../src/ocr/overlay-shot'
import { SharedLocateOcr, type ScanCapture } from '../src/ocr/panel-scan'
import { fitRegion } from '../../core/src/ocr-region'

/** 主螢幕 2560×1440 縮放 200%,下面接一台 1920×1080 縮放 100%(DIP 座標) */
const MAIN = { bounds: { x: 0, y: 0, width: 1280, height: 720 }, size: { width: 1280, height: 720 }, scaleFactor: 2 }
const BELOW = { bounds: { x: 0, y: 720, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 }, scaleFactor: 1 }
/** Windows 的真實位置:副螢幕在實體 y = 1440 */
const toScreen = (r: { x: number, y: number, width: number, height: number }) => r.y === 0
  ? { x: 0, y: 0, width: 2560, height: 1440 }
  : { x: 0, y: 1440, width: 1920, height: 1080 }

describe('螢幕實體矩形', () => {
  it('混合縮放:問 Windows,不用 DIP × 縮放推(副螢幕才不會疊在主螢幕上)', () => {
    // Windows 也有 nativeOrigin,但有縮放時不準 → 不能用
    expect([MAIN, { ...BELOW, nativeOrigin: { x: 0, y: 720 } }].map(d => displayRect(d, 'win32', toScreen))).toEqual([
      { x: 0, y: 0, width: 2560, height: 1440 },
      { x: 0, y: 1440, width: 1920, height: 1080 }
    ])
  })
  it('混合縮放:遊戲佔滿主螢幕時整張都要擷取到', () => {
    const game = { x: 0, y: 0, width: 2560, height: 1440 }
    const rects = [BELOW, MAIN].map(d => displayRect(d, 'win32', toScreen))
    const i = pickDisplayIndex(game, rects)
    expect(planOverlayShot(game, game, rects[i], 2560 * 1440 * 4)).toMatchObject({ ok: true, full: true })
  })
  it('就算矩形算錯互相重疊,也選蓋住遊戲最多的螢幕', () => {
    expect(pickDisplayIndex({ x: 0, y: 0, width: 2560, height: 1440 }, [
      { x: 0, y: 720, width: 1920, height: 1080 }, { x: 0, y: 0, width: 2560, height: 1440 }
    ])).toBe(1)
  })
  it('X11 用 nativeOrigin;macOS 維持 DIP × 縮放', () => {
    const d = { ...BELOW, scaleFactor: 2, nativeOrigin: { x: 5, y: 7 } }
    expect(displayRect(d, 'linux', toScreen)).toEqual({ x: 5, y: 7, width: 3840, height: 2160 })
    expect(displayRect(d, 'darwin', toScreen)).toEqual({ x: 0, y: 1440, width: 3840, height: 2160 })
  })
})

describe('超寬畫面定位', () => {
  /** 假 OCR:只回傳完整落在該塊裡的字,被切到的字變成半截 */
  function cap (w: number, h: number, words: Array<{ text: string, x: number, w: number }>) {
    const rects: Array<{ x: number, width: number }> = []
    const c = {
      size: { w, h }, client: { w, h }, offset: { x: 0, y: 0 },
      recognize: async (r: { x: number, y: number, width: number, height: number }) => {
        rects.push({ x: r.x, width: r.width })
        return {
          ms: 1,
          lines: words.flatMap(l => {
            const x0 = Math.max(l.x, r.x); const x1 = Math.min(l.x + l.w, r.x + r.width)
            if (x1 <= x0) return []
            return [{ text: x1 - x0 === l.w ? l.text : `${l.text}(半截)`, x: x0, y: 100, w: x1 - x0, h: 20 }]
          })
        }
      }
    } as unknown as ScanCapture
    return { c, rects }
  }
  it('16:9 / 16:10 照舊一次讀整張', async () => {
    for (const [w, h] of [[2560, 1440], [1920, 1200]]) {
      const { c, rects } = cap(w, h, [])
      await new SharedLocateOcr().recognize(c, 0)
      expect(rects).toEqual([{ x: 0, width: w }])
    }
  })
  it('21:9、32:9 分塊讀,每塊不寬於 16:9;每行剛好出現一次、不留半截', async () => {
    for (const [w, h] of [[2560, 1080], [3440, 1440], [3840, 1600], [5120, 1440]]) {
      // 每 97 px 放一行、寬 0.7 × 高,涵蓋所有跨塊的位置
      const words = Array.from({ length: Math.floor((w - 0.7 * h) / 97) }, (_, i) => ({ text: `行${i}`, x: i * 97, w: Math.floor(0.7 * h) }))
      const { c, rects } = cap(w, h, words)
      const r = await new SharedLocateOcr().recognize(c, 0)
      expect(rects.length).toBeGreaterThan(1)
      expect(Math.max(...rects.map(x => x.width)) / h).toBeLessThanOrEqual(16 / 9 + 0.01)
      expect(r.lines.map(l => l.text).sort()).toEqual(words.map(l => l.text).sort())
    }
  })
})

describe('手動區域換長寬比', () => {
  const at = (r: { x: number, w: number }, w: number) => [r.x * w, (r.x + r.w) * w].map(Math.round)
  it('同長寬比換解析度、舊設定沒記長寬比:原樣', () => {
    const r = { x: 0.1, y: 0.2, w: 0.3, h: 0.4, a: 1.7778 }
    expect(fitRegion(r, { width: 3840, height: 2160 }, 'left')).toBe(r)
    const old = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }
    expect(fitRegion(old, { width: 3440, height: 1440 }, 'left')).toBe(old)
    expect(fitRegion(null, { width: 3440, height: 1440 }, 'left')).toBeNull()
    expect(fitRegion(r, null, 'left')).toBe(r)
  })
  it('貼左緣的面板(符文 / 倉庫):21:9 框的換到 16:9,仍是左邊同一塊像素', () => {
    const r = { x: 100 / 3440, y: 0.1, w: 700 / 3440, h: 0.5, a: 3440 / 1440 }
    const f = fitRegion(r, { width: 2560, height: 1440 }, 'left')!
    expect(at(f, 2560)).toEqual([100, 800])
    expect([f.y, f.h]).toEqual([0.1, 0.5])
  })
  it('置中的面板(褻瀆 / 祭祀):16:9 框的換到 21:9,離中心一樣遠', () => {
    const r = { x: 1000 / 2560, y: 0.1, w: 500 / 2560, h: 0.5, a: 2560 / 1440 }
    expect(at(fitRegion(r, { width: 3440, height: 1440 }, 'center')!, 3440)).toEqual([1440, 1940])
  })
  it('換算後整塊落在畫面外:用原本的比例', () => {
    const r = { x: 0.9, y: 0.1, w: 0.1, h: 0.5, a: 3.5556 }
    expect(fitRegion(r, { width: 1280, height: 1024 }, 'left')).toBe(r)
  })
})

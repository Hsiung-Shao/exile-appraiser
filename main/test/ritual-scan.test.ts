/**
 * PoE2 祭祀面板掃描:假時鐘 + 真實截圖(core/test/ritual/fixtures)+ 假游標;不碰 Electron、不送輸入。
 * 徽章會畫進「畫面」裡(像真的 overlay 一樣被擷取到),驗證重讀時一定是乾淨的畫面。
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RitualScanEvent } from '@ipc/types'
import { gridShare } from '../../core/src/ritual/grid'
import { parseRitualIcons } from '../../core/src/ritual/icons'
import { RitualMatcher } from '../../core/src/ritual/read'
import { PREVIEW_EVENTS } from '../src/host-handlers'
import { bgraToGray, type Fingerprint, type ScanCapture, type ScanClock, type ScanEnv } from '../src/ocr/panel-scan'
import { RITUAL_HOVER_MS, RITUAL_IDLE_MS, RITUAL_MIN_SHARE, RITUAL_SHOWN_MS, RitualScan, ritualBlock, type RitualRefreshResult, type RitualScanConfig } from '../src/ocr/ritual-scan'
import { ritualRefreshToastMessage } from '../src/startup-toast'
import { sanitizeMaskReport } from '../src/ocr/scan-mask'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8')
const W = 2560; const H = 1440
let matcher: RitualMatcher
let panel: Buffer
let blank: Buffer
let padPanel: Buffer

beforeAll(async () => {
  matcher = new RitualMatcher(parseRitualIcons(JSON.parse(read('data/poe2/ritual/icons.json'))))
  const base = sharp({ create: { width: W, height: H, channels: 3, background: { r: 12, g: 11, b: 10 } } })
  const bgra = async (b: Buffer) => {
    const out = await sharp(b).ensureAlpha().raw().toBuffer()
    for (let i = 0; i < out.length; i += 4) { const t = out[i]; out[i] = out[i + 2]; out[i + 2] = t }
    return out
  }
  const png = await base.png().toBuffer()
  blank = await bgra(png)
  panel = await bgra(await sharp(png).composite([{ input: path.join(ROOT, 'core/test/ritual/fixtures/favours-1440p-01.webp'), left: 700, top: 216 }]).png().toBuffer())
  padPanel = await bgra(await sharp(png).composite([{ input: path.join(ROOT, 'core/test/ritual/fixtures/favours-gamepad-01.webp'), left: 241, top: 216 }]).png().toBuffer())
})

function fakeClock () {
  let t = 0; let id = 0
  const timers = new Map<number, { at: number, fn: () => void }>()
  const clock: ScanClock = {
    now: () => t,
    setTimeout: (fn, ms) => { timers.set(++id, { at: t + ms, fn }); return id },
    clearTimeout: (h) => { timers.delete(h as number) }
  }
  const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); await Promise.resolve() }
  return {
    clock,
    pending: () => timers.size,
    async advance (ms: number) {
      const end = t + ms
      for (;;) {
        const next = [...timers].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!next) break
        timers.delete(next[0]); t = next[1].at; next[1].fn(); await flush()
      }
      t = end
    }
  }
}

interface Box { x: number, y: number, w: number, h: number }
function harness () {
  const clk = fakeClock()
  const cfg: RitualScanConfig = { enabled: true, game: 'poe2' }
  const env: ScanEnv = { overlay: true, gameActive: true, bounds: { x: 100, y: 50, width: W, height: H } }
  const s = { screen: blank, patches: [] as Array<Box & { v: number }>, cursor: { x: 0, y: 0 }, captures: 0, badges: [] as Box[], hold: false, fail: false, header: '1,037 貢禮' as string | null, reads: 0 }
  const results: RitualRefreshResult[] = []
  const events: RitualScanEvent[] = []
  const logs: string[] = []
  const capture = async (): Promise<ScanCapture> => {
    s.captures++
    if (s.fail) throw new Error('擷取失敗')
    const img = Buffer.from(s.screen)
    const fill = (b: Box, v: number) => { for (let y = Math.round(b.y); y < b.y + b.h; y++) img.fill(v, (y * W + Math.round(b.x)) * 4, (y * W + Math.round(b.x + b.w)) * 4) }
    for (const p of s.patches) fill(p, p.v)
    for (const b of s.badges) fill(b, 200)
    const masks = s.badges
    const crop = (r: { x: number, y: number, width: number, height: number }) => {
      const out = Buffer.alloc(r.width * r.height * 4)
      for (let y = 0; y < r.height; y++) img.copy(out, y * r.width * 4, ((y + r.y) * W + r.x) * 4, ((y + r.y) * W + r.x + r.width) * 4)
      return out
    }
    return {
      size: { w: W, h: H }, client: { w: W, h: H }, offset: { x: 0, y: 0 }, maskRects: masks,
      recognize: async (r, scale) => {
        s.reads++
        if (s.header == null) throw new Error('model-load')
        // 只看獎勵格上方那一條
        expect(r.y + r.height).toBeLessThanOrEqual(s.screen === padPanel ? 412 : 356)
        expect(scale).toBe(1)
        return { lines: [{ text: s.header, x: 0, y: 0, w: 1, h: 1 }], ms: 1 }
      },
      pixels: (r) => ({ data: crop(r), width: r.width, height: r.height, channels: 4, x: r.x, y: r.y }),
      fingerprint: (r): Fingerprint => {
        const w = 64; const h = Math.max(1, Math.round(64 * r.height / r.width))
        const small = Buffer.alloc(w * h * 4); const ignore = new Uint8Array(w * h)
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const sx = r.x + Math.floor((x + 0.5) * r.width / w); const sy = r.y + Math.floor((y + 0.5) * r.height / h)
            img.copy(small, (y * w + x) * 4, (sy * W + sx) * 4, (sy * W + sx) * 4 + 4)
            if (masks.some(m => sx >= m.x - 14 && sx < m.x + m.w + 14 && sy >= m.y - 14 && sy < m.y + m.h + 14)) ignore[y * w + x] = 1
          }
        }
        return { ...bgraToGray(small, w, h), ignore }
      }
    }
  }
  const scan = new RitualScan({
    clock: clk.clock, config: () => cfg, env: () => env, capture, matcher: () => matcher,
    cursor: () => ({ x: s.cursor.x + 100, y: s.cursor.y + 50 }), log: m => logs.push(m), hotkeyHold: () => s.hold, onRefresh: r => results.push(r),
    send: (e) => {
      events.push(e)
      // 假 renderer:立刻畫 / 收徽章(每件右下角 24 px 高)
      s.badges = e.reason !== 'show' || e.peek ? [] : e.rewards.filter((_, i) => e.hover == null || e.hover === i).map(r => ({ x: r.x, y: r.y + r.h - 24, w: r.w, h: 24 }))
    }
  })
  return { clk, cfg, env, s, events, logs, scan, results }
}
const last = (e: RitualScanEvent[]) => e[e.length - 1]
const names = (e: RitualScanEvent) => e.rewards.map(r => r.items.join('/'))

describe('RitualScan', () => {
  it('擷取一直失敗:照常再試,同一種錯誤只記一次;恢復後再失敗才再記', async () => {
    const h = harness()
    const errors = () => h.logs.filter(l => l.includes('掃描失敗')).length
    h.s.fail = true
    h.scan.start()
    await h.clk.advance(20_000)
    expect(h.s.captures).toBeGreaterThan(5)
    expect(errors()).toBe(1)
    h.s.fail = false; await h.clk.advance(4000)
    h.s.fail = true; await h.clk.advance(4000)
    expect(errors()).toBe(2)
    h.scan.stop()
  })

  it('沒開面板:每 2 秒看一次、不送事件;打開 → 9 件;關掉 → 收起', async () => {
    const h = harness()
    h.scan.start()
    await h.clk.advance(RITUAL_IDLE_MS * 4 + 10)
    expect(h.s.captures).toBe(5)
    expect(h.events).toEqual([])
    h.s.screen = panel
    await h.clk.advance(RITUAL_IDLE_MS)
    expect(h.events).toHaveLength(1)
    expect(names(h.events[0])).toEqual(['Icefang Orbit', 'Hiltless', 'Hiltless', 'Midnight Braid', 'Polcirkeln', 'Sanguine Diviner', 'The Dark Defiler', 'Innsmouth', 'Omen of Greater Exaltation'])
    // 靜止:自己的徽章不算變化、不重讀、不閃
    await h.clk.advance(RITUAL_SHOWN_MS * 20)
    expect(h.events).toHaveLength(1)
    h.s.screen = blank
    await h.clk.advance(RITUAL_SHOWN_MS * 2)
    expect(last(h.events).reason).toBe('hide')
    expect(h.scan.showing).toBe(false)
  })

  it('切到手把介面(面板移到別的位置)→ 換成新位置與內容;切回來也一樣', async () => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    h.s.screen = padPanel
    await h.clk.advance(3000)
    expect(Math.abs(last(h.events).panel!.y - 411)).toBeLessThan(3)
    expect(names(last(h.events))).toEqual(['Gloamgown', 'Shankgonne', 'Soul Mantle', 'Venopuncture', "Daresso's Defiance", 'Birth of Fury'])
    h.s.screen = panel
    await h.clk.advance(3000)
    expect(Math.abs(last(h.events).panel!.y - 355)).toBeLessThan(3)
    expect(last(h.events).rewards).toHaveLength(9)
    // 不會拿舊位置去讀新畫面
    expect(h.events.filter(e => e.reason === 'show' && !e.peek).map(e => e.rewards.length)).toEqual([9, 6, 9])
  })

  it('格子一樣但上方沒有「貢禮」(自己的商店,GitHub issue #234)→ 不顯示;畫面不變不重複讀;真的打開祭祀才顯示', async () => {
    const h = harness()
    h.s.screen = panel
    h.s.header = '1~price 商店 5'
    h.scan.start()
    await h.clk.advance(RITUAL_IDLE_MS * 10)
    expect(h.events).toEqual([])
    // 剛打開可能還在淡入 → 最多讀 3 次,之後畫面不變就不再讀
    expect(h.s.reads).toBe(3)
    expect(h.logs.filter(l => l.includes('貢禮'))).toHaveLength(1)
    h.s.header = '3,960 TRIBUTE'
    h.s.screen = blank
    await h.clk.advance(RITUAL_IDLE_MS * 2)
    h.s.screen = panel
    await h.clk.advance(RITUAL_IDLE_MS * 2)
    expect(last(h.events).reason).toBe('show')
  })

  it('面板剛淡入、文字還讀不到 → 馬上再看,不會漏掉', async () => {
    const h = harness()
    h.s.screen = panel
    h.s.header = ''
    h.scan.start()
    while (h.s.reads < 1) await h.clk.advance(10)
    h.s.header = '1,037 貢禮'
    await h.clk.advance(RITUAL_IDLE_MS - 100)
    expect(last(h.events)).toMatchObject({ reason: 'show' })
  })

  it('祭祀面板直接換成格子一樣的商店 → 收起,不把商店的物品當成獎勵', async () => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    const shown = h.events[0].rewards.length
    h.s.header = '商店'
    h.s.patches = h.events[0].rewards.slice(1).map(r => ({ x: r.x + 5, y: r.y + 5, w: r.w - 10, h: r.h - 10, v: 5 }))
    await h.clk.advance(RITUAL_IDLE_MS * 5)
    expect(last(h.events).reason).toBe('hide')
    expect(h.events.filter(e => e.reason === 'show' && !e.peek && e.rewards.length !== shown)).toEqual([])
    const n = h.events.length
    await h.clk.advance(RITUAL_IDLE_MS * 5)
    expect(h.events).toHaveLength(n)
  })

  it('重讀時上方文字剛好讀不到一次 → 再讀一次,不收起', async () => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    const orb = h.events[0].rewards[8]
    h.s.patches = [{ x: orb.x + 5, y: orb.y + 5, w: orb.w - 10, h: orb.h - 10, v: 5 }]
    h.s.header = ''
    const before = h.s.reads
    while (h.s.reads === before) await h.clk.advance(50)
    h.s.header = '1,037 貢禮'
    await h.clk.advance(RITUAL_SHOWN_MS * 3)
    expect(h.events.some(e => e.reason === 'hide')).toBe(false)
    expect(last(h.events).rewards).toHaveLength(8)
  })

  it('文字辨識不能用 → 照舊只看格子(不因此整個失效)', async () => {
    const h = harness()
    h.s.screen = panel
    h.s.header = null
    h.scan.start()
    await h.clk.advance(10)
    expect(last(h.events)).toMatchObject({ reason: 'show' })
  })

  it('內容改變 → 先收徽章,再用乾淨畫面重讀', async () => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    const pn = h.events[0].panel!
    expect(Math.abs(pn.x - 756.5) + Math.abs(pn.y - 355.3) + Math.abs(pn.w - 842.4)).toBeLessThan(4)
    const orb = h.events[0].rewards[8]
    // 大幅提升之兆被拿走(格子變空)
    h.s.patches = [{ x: orb.x + 5, y: orb.y + 5, w: orb.w - 10, h: orb.h - 10, v: 5 }]
    await h.clk.advance(RITUAL_SHOWN_MS * 3)
    const peek = h.events.findIndex(e => e.peek)
    expect(peek).toBeGreaterThan(0)
    expect(last(h.events).peek).toBeUndefined()
    expect(last(h.events).rewards).toHaveLength(8)
    expect(names(last(h.events))).not.toContain('Omen of Greater Exaltation')
    // 徽章下的其他物品沒有被讀錯
    expect(names(last(h.events))).toEqual(names(h.events[0]).slice(0, 8))
  })

  it('一直在動但內容沒變 → 重讀越隔越久(30 秒內 ≤ 6 次)', async () => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    let v = 5
    for (let i = 0; i < 75; i++) { v = v === 5 ? 60 : 5; h.s.patches = [{ x: 990, y: 385, w: 40, h: 40, v }]; await h.clk.advance(RITUAL_SHOWN_MS) }
    const peeks = h.events.filter(e => e.peek).length
    expect(peeks).toBeGreaterThan(0)
    expect(peeks).toBeLessThanOrEqual(6)
  })

  it('游標停在獎勵上 → 只留那一件;說明框蓋住別格也不重讀、不收起;移開 → 全部回來', async () => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    const r = h.events[0].rewards[7]
    h.s.cursor = { x: r.x + 20, y: r.y + 20 }
    await h.clk.advance(RITUAL_HOVER_MS + 100)
    expect(last(h.events).hover).toBe(7)
    const n = h.events.length
    h.s.patches = [{ x: 760, y: 360, w: 600, h: 350, v: 3 }]
    await h.clk.advance(RITUAL_SHOWN_MS * 5)
    expect(h.events).toHaveLength(n)
    h.s.patches = []
    h.s.cursor = { x: 0, y: 0 }
    await h.clk.advance(RITUAL_SHOWN_MS * 3)
    expect(last(h.events)).toMatchObject({ hover: null, reason: 'show' })
    expect(last(h.events).rewards).toHaveLength(9)
    expect(h.events.some(e => e.peek)).toBe(false)
  })

  // 使用者 2026-12-28 的記錄:面板關了換成別的畫面,仍讀到「0 件、認不出 120 格」並一直重讀近兩分鐘
  it.each([['游標在別處', false], ['游標停在原本獎勵的位置', true]])('面板換成別的畫面(碰巧有幾條直線;%s)→ 收起、不再重讀', async (_n, over) => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    const scene = Buffer.alloc(W * H * 4)
    let seed = 7
    const cols = Array.from({ length: W }, () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return 60 + (seed >> 8) % 150 })
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) scene.fill(cols[x], (y * W + x) * 4, (y * W + x) * 4 + 4)
    const px = { data: scene, width: W, height: H, channels: 4, bgr: true, x: 0, y: 0 }
    expect(gridShare(px, { x: h.events[0].panel!.x, y: h.events[0].panel!.y, pitch: 70.2 }, H)).toBeGreaterThan(RITUAL_MIN_SHARE)
    const r0 = h.events[0].rewards[3]
    if (over) h.s.cursor = { x: r0.x + 10, y: r0.y + 10 }
    h.s.screen = scene
    await h.clk.advance(3000)
    expect(last(h.events).reason).toBe('hide')
    expect(h.scan.showing).toBe(false)
    const n = h.events.length
    await h.clk.advance(20000)
    expect(h.events).toHaveLength(n)
    // 面板再打開照樣找得到
    h.s.cursor = { x: 0, y: 0 }
    h.s.screen = panel
    await h.clk.advance(RITUAL_IDLE_MS + 10)
    expect(last(h.events).rewards).toHaveLength(9)
  })

  it('框選區域:面板不在框內 → 不辨識;在框內 → 照常;顯示中改框到別處 → 收起', async () => {
    const h = harness()
    h.s.screen = panel
    h.cfg.region = { x: 0, y: 0.2, w: 0.25, h: 0.6 }
    h.scan.start()
    await h.clk.advance(RITUAL_IDLE_MS * 3)
    expect(h.events).toEqual([])
    h.cfg.region = { x: 0.28, y: 0.22, w: 0.37, h: 0.55 }
    h.scan.poke()
    await h.clk.advance(10)
    expect(last(h.events).rewards).toHaveLength(9)
    h.cfg.region = { x: 0.7, y: 0.2, w: 0.3, h: 0.6 }
    h.scan.poke()
    await h.clk.advance(10)
    expect(last(h.events).reason).toBe('hide')
  })

  /** 拿走第 4 件以後的全部獎勵(= 重擲後的新內容) */
  const reroll = (h: ReturnType<typeof harness>) => h.events[0].rewards.slice(4).map(r => ({ x: r.x + 4, y: r.y + 4, w: r.w - 8, h: r.h - 8, v: 5 }))

  it('重擲前有小地方一直在動 → 重擲後 1.5 秒內仍換成新內容(不卡在上一輪)', async () => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    let v = 5
    for (let i = 0; i < 60; i++) { v = v === 5 ? 60 : 5; h.s.patches = [{ x: 990, y: 385, w: 40, h: 40, v }]; await h.clk.advance(500) }
    expect(last(h.events).rewards).toHaveLength(9)
    h.s.patches = [...h.s.patches, ...reroll(h)]
    await h.clk.advance(1500)
    expect(last(h.events).peek).toBeUndefined()
    expect(names(last(h.events))).toEqual(names(h.events[0]).slice(0, 4))
  })

  it('內容改變:0.5 秒內先收掉舊價格;新內容還在變就等停下來才讀,只讀一次', async () => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    const gone = reroll(h)
    // 一件一件消失,每件隔 100 ms
    for (let i = 1; i <= gone.length; i++) { h.s.patches = gone.slice(0, i); await h.clk.advance(100) }
    expect(last(h.events).peek).toBe(true)
    await h.clk.advance(1000)
    expect(h.events.slice(1).map(e => e.peek === true)).toEqual([true, false])
    expect(last(h.events).rewards).toHaveLength(4)
  })

  it('游標快速掃過 → 徽章不跟著切換;重擲後停在獎勵上 → 不放回舊價格,移開才讀新的', async () => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    for (const r of h.events[0].rewards) { h.s.cursor = { x: r.x + 20, y: r.y + 20 }; await h.clk.advance(RITUAL_HOVER_MS - 60) }
    h.s.cursor = { x: 0, y: 0 }
    await h.clk.advance(1000)
    expect(h.events).toHaveLength(1)
    h.s.patches = reroll(h)
    while (!last(h.events).peek) await h.clk.advance(50)
    const n = h.events.length
    h.s.cursor = { x: h.events[0].rewards[0].x + 20, y: h.events[0].rewards[0].y + 20 }
    await h.clk.advance(3000)
    expect(h.events).toHaveLength(n)
    h.s.cursor = { x: 0, y: 0 }
    await h.clk.advance(1500)
    expect(last(h.events)).toMatchObject({ hover: null })
    expect(last(h.events).rewards).toHaveLength(4)
  })

  it('重新辨識熱鍵:顯示中 → 收起重讀;沒面板 → 馬上找', async () => {
    const h = harness()
    h.scan.start()
    await h.clk.advance(10)
    h.s.screen = panel
    h.scan.refresh()
    await h.clk.advance(10)
    expect(h.events).toHaveLength(1)
    h.scan.refresh()
    await h.clk.advance(1000)
    expect(h.events.map(e => e.peek === true)).toEqual([false, true, false])
    expect(last(h.events).rewards).toHaveLength(9)
    expect(h.logs.some(l => l.includes('重新辨識('))).toBe(true)
  })

  // 2026-12-29 使用者回報「重新辨識的熱鍵似乎沒有反應」
  describe('重新辨識熱鍵一定看得到反應', () => {
    it('顯示中:按下當下就收起標籤,讀完回報幾件(含 Ctrl 的熱鍵還按著也不等)', async () => {
      const h = harness()
      h.s.screen = panel
      h.scan.start()
      await h.clk.advance(10)
      h.s.hold = true
      h.scan.refresh()
      expect(last(h.events).peek).toBe(true)
      await h.clk.advance(800)
      expect(last(h.events).peek).toBeUndefined()
      expect(last(h.events).rewards).toHaveLength(9)
      expect(h.results).toEqual([{ kind: 'read', count: 9 }])
      // 只有這一次不等:之後照樣讓查價熱鍵優先
      const n = h.s.captures
      await h.clk.advance(3000)
      expect(h.s.captures).toBe(n)
    })
    it('游標停在獎勵上 → 馬上說要移開;移開後自動讀', async () => {
      const h = harness()
      h.s.screen = panel
      h.scan.start()
      await h.clk.advance(10)
      const r = h.events[0].rewards[7]
      h.s.cursor = { x: r.x + 20, y: r.y + 20 }
      await h.clk.advance(RITUAL_HOVER_MS + 100)
      h.scan.refresh()
      expect(h.results).toEqual([{ kind: 'hover' }])
      await h.clk.advance(3000)
      expect(h.results).toHaveLength(1)
      h.s.cursor = { x: 0, y: 0 }
      await h.clk.advance(1500)
      expect(h.results).toEqual([{ kind: 'hover' }, { kind: 'read', count: 9 }])
    })
    it('找不到面板 / 有框選區域時找不到 / 查價面板開著 / 讀畫面失敗 → 都有回報,只報一次', async () => {
      const h = harness()
      h.scan.start()
      await h.clk.advance(10)
      h.scan.refresh()
      await h.clk.advance(5000)
      expect(h.results).toEqual([{ kind: 'none', region: false }])
      h.cfg.region = { x: 0, y: 0.2, w: 0.25, h: 0.6 }
      h.scan.refresh()
      await h.clk.advance(5000)
      expect(h.results[1]).toEqual({ kind: 'none', region: true })
      h.scan.setUiState({ panel: true, settings: false, picker: false })
      h.scan.refresh()
      await h.clk.advance(100)
      expect(h.results[2]).toEqual({ kind: 'blocked', block: 'ui-open' })
      h.scan.setUiState({ panel: false, settings: false, picker: false })
      h.s.fail = true
      h.scan.refresh()
      await h.clk.advance(100)
      expect(h.results[3]).toEqual({ kind: 'error' })
      h.s.fail = false
      await h.clk.advance(10000)
      expect(h.results).toHaveLength(4)
    })
    it('沒按熱鍵時不回報', async () => {
      const h = harness()
      h.s.screen = panel
      h.scan.start()
      await h.clk.advance(5000)
      h.s.screen = blank
      await h.clk.advance(5000)
      expect(h.results).toEqual([])
    })
    it('提示文字:每種結果中英都有', () => {
      const all: RitualRefreshResult[] = [{ kind: 'read', count: 9 }, { kind: 'hover' }, { kind: 'none', region: false }, { kind: 'none', region: true }, { kind: 'error' }, { kind: 'blocked', block: 'ui-open' }, { kind: 'blocked', block: 'capture-black' }, { kind: 'blocked', block: 'game-inactive' }]
      for (const lang of ['cmn-Hant', 'en'] as const) {
        const m = all.map(r => ritualRefreshToastMessage(lang, r))
        expect(m.every(x => x.title && x.lang === lang)).toBe(true)
        expect(new Set(m.map(x => x.title + x.hint)).size).toBe(8)
        expect(m[0].title).toContain('9')
      }
    })
  })

  it('停用 / PoE1:收起、不排計時器;失焦、查價面板開著:徽章留著', async () => {
    const h = harness()
    h.s.screen = panel
    h.scan.start()
    await h.clk.advance(10)
    h.env.gameActive = false
    h.scan.poke()
    await h.clk.advance(10)
    expect(h.scan.showing).toBe(true)
    h.env.gameActive = true
    h.scan.setUiState({ panel: true, settings: false, picker: false })
    await h.clk.advance(10)
    expect(h.scan.showing).toBe(true)
    h.cfg.enabled = false
    h.scan.poke()
    await h.clk.advance(10)
    expect(last(h.events).reason).toBe('hide')
    expect(h.clk.pending()).toBe(0)
    const ui = { panel: false, settings: false, picker: false }
    expect(ritualBlock({ enabled: true, game: 'poe1' }, h.env, ui)).toBe('not-poe2')
    // 台服也辨識(2026-12-30 使用者要求):判斷不看伺服器
    expect(ritualBlock({ enabled: true, game: 'poe2' }, h.env, ui)).toBeNull()
  })
})

describe('接線', () => {
  it('事件不送瀏覽器預覽、遮罩來源認得、main 有啟動 / 停止 / 叫醒、不送輸入', () => {
    expect(PREVIEW_EVENTS.has('ritual-scan-result')).toBe(false)
    expect(sanitizeMaskReport({ source: 'ritual', viewport: { w: 1, h: 1 }, rects: [], seq: 1 })?.source).toBe('ritual')
    const main = read('main/src/main.ts')
    for (const s of ['ritualScan.start(', 'ritualScan.stop()', 'ritualScan.wake()', 'ritualScan.setUiState(s)', 'onRitualRefresh: () => { ritualScan.refresh() }', 'onRefresh: r => { presentToast(ritualRefreshToastMessage(', "scanMask.noteSent('ritual'"]) expect(main).toContain(s)
    expect(main.match(/ritualScan\.poke\(\)/g)!.length).toBeGreaterThanOrEqual(3)
    expect(read('main/src/ocr/ritual-scan.ts')).not.toMatch(/uiohook|keyTap|SendInput/)
  })
})

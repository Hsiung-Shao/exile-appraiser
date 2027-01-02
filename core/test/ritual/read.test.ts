/**
 * PoE2 祭祀面板(恩賜之物)圖示辨識。樣本 = 使用者 2026-12-27 的真實截圖(2560×1440 裁出面板,貼回原本高度);
 * 其他解析度由這張縮放而來,不是實機截圖。負樣本 = 專案內其他面板的真實截圖。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { cellRect, findRitualGrid, gridInRegion, gridShare, ritualSearchRect, type Pixels } from '../../src/ritual/grid'
import { ITEM_BG, cellPx, parseRitualIcons } from '../../src/ritual/icons'
import { RitualMatcher } from '../../src/ritual/read'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../../..')
const FIXTURE = path.join(HERE, 'fixtures/favours-1440p-01.webp')
const icons = parseRitualIcons(JSON.parse(readFileSync(path.join(ROOT, 'data/poe2/ritual/icons.json'), 'utf8')))
const matcher = new RitualMatcher(icons)
const BLANK = { r: 12, g: 11, b: 10 }
/** 面板在畫面上的左緣(截圖沒帶,任意取) */
const LEFT = 700

/** [欄, 列, 寬, 高, 物品] */
const TRUTH: Array<[number, number, number, number, string]> = [
  [0, 0, 1, 1, 'Icefang Orbit'],
  [0, 1, 2, 4, 'Hiltless'],
  [0, 5, 2, 4, 'Hiltless'],
  [0, 9, 2, 1, 'Midnight Braid'],
  [1, 0, 1, 1, 'Polcirkeln'],
  [2, 0, 1, 3, 'Sanguine Diviner'],
  [2, 3, 2, 3, 'The Dark Defiler'],
  [2, 6, 2, 2, 'Innsmouth'],
  [2, 8, 1, 1, 'Omen of Greater Exaltation']
]

async function screen (H = 1440, over: Array<{ x: number, y: number, w: number, h: number }> = []): Promise<Pixels> {
  const W = Math.round(2560 * H / 1440)
  const full = await sharp({ create: { width: 2560, height: 1440, channels: 3, background: BLANK } })
    .composite([{ input: FIXTURE, left: LEFT, top: 216 }, ...over.map(o => ({ input: { create: { width: o.w, height: o.h, channels: 3 as const, background: { r: 200, g: 180, b: 60 } } }, left: o.x, top: o.y }))]).png().toBuffer()
  return await pixels(await sharp(full).resize(W, H).png().toBuffer(), W, H)
}
async function pixels (img: Buffer | string, W: number, H: number): Promise<Pixels> {
  const r = ritualSearchRect({ w: W, h: H })
  const { data, info } = await sharp(img).extract({ left: r.x, top: r.y, width: r.w, height: r.h }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height, channels: 3, bgr: false, x: r.x, y: r.y }
}
const got = (p: Pixels, H: number) => {
  const g = findRitualGrid(p, H)!
  const r = matcher.read(p, g, H)
  return { g, r, rows: r.rewards.map(x => [x.col, x.row, x.w, x.h, x.items.join(' / ')]) }
}

describe('祭祀面板:真實截圖', () => {
  for (const H of [1080, 1200, 1440, 1600, 2160]) {
    it(`client 高 ${H}:9 件全部認出、位置正確、沒有認不出的格`, async () => {
      const { g, r, rows } = got(await screen(H), H)
      const k = H / 1440
      expect(Math.abs(g.x - (LEFT + 56.5) * k)).toBeLessThan(3 * k + 1)
      expect(Math.abs(g.y - 355 * k)).toBeLessThan(3 * k + 1)
      expect(rows).toEqual(TRUTH)
      expect(r.unknownCells).toBe(0)
      expect(Math.min(...r.rewards.map(x => x.score))).toBeGreaterThan(0.95)
    })
  }

  it('貢禮不夠的是灰色、買得起的有顏色', async () => {
    const { r } = got(await screen(), 1440)
    expect(r.rewards.find(x => x.items[0] === 'Icefang Orbit')!.grey).toBe(true)
    expect(r.rewards.find(x => x.items[0] === 'Omen of Greater Exaltation')!.grey).toBe(false)
  })

  it('BGR(Electron toBitmap)結果相同', async () => {
    const p = await screen()
    const data = Buffer.from(p.data)
    for (let i = 0; i < data.length; i += 3) { const t = data[i]; data[i] = data[i + 2]; data[i + 2] = t }
    expect(got({ ...p, data, bgr: true }, 1440).rows).toEqual(TRUTH)
  })

  it('面板還開著的檢查:顯示中 ≥ 0.5、自己的徽章蓋到的線不算;換成別的畫面 → 接近 0', async () => {
    const p = await screen()
    const g = findRitualGrid(p, 1440)!
    expect(gridShare(p, g, 1440)).toBeGreaterThan(0.5)
    const badges = TRUTH.map(([c, r, w, h]) => { const b = cellRect(g, c, r, w, h); return { x: Math.round(b.x), y: Math.round(b.y + b.h - 22), w: Math.round(b.w), h: 22 } })
    expect(gridShare(await screen(1440, badges), g, 1440, badges)).toBeGreaterThan(0.5)
    const blank = await pixels(await sharp({ create: { width: 2560, height: 1440, channels: 3, background: BLANK } }).png().toBuffer(), 2560, 1440)
    expect(gridShare(blank, g, 1440)).toBe(0)
    expect(findRitualGrid(blank, 1440)).toBeNull()
  })
})

describe('已延後的獎勵:右下角有延後標記(2026-12-31 使用者截圖)', () => {
  const at = async (file: string, H: number) => {
    const W = Math.round(2560 * H / 1440)
    const full = await sharp({ create: { width: 2560, height: 1440, channels: 3, background: BLANK } })
      .composite([{ input: path.join(HERE, 'fixtures', file), left: LEFT, top: 216 }]).png().toBuffer()
    return got(await pixels(await sharp(full).resize(W, H).png().toBuffer(), W, H), H).r
  }
  it.each([1080, 1440, 2160])('client 高 %i:灰色的全是已延後,有顏色的都不是', async (H) => {
    const r = await at('favours-deferred-01.webp', H)
    expect(r.unknownCells).toBe(0)
    expect(r.rewards.filter(x => x.deferred).map(x => [x.col, x.row, x.w, x.h])).toEqual([[0, 0, 1, 1], [0, 1, 1, 1], [0, 2, 2, 2], [0, 4, 1, 1], [0, 5, 1, 1], [0, 6, 1, 1], [0, 7, 1, 1]])
    expect(r.rewards.filter(x => !x.deferred).map(x => x.items.join(' / '))).toEqual([
      'Radiant Grief', 'Gifts from Above', 'Birthright Buckle', "Erian's Cobble", 'Blackheart', 'Omen of Bartering', "Brynhand's Mark", 'Dusk Vigil'])
    const two = await at('favours-deferred-02.webp', H)
    expect(two.rewards.filter(x => x.deferred).map(x => [x.col, x.row])).toEqual([[0, 0]])
    expect(two.rewards).toHaveLength(9)
  })
  it('貢禮不夠的灰色沒有標記 → 不算已延後', async () => {
    const r = await at('favours-1440p-01.webp', 1440)
    expect(r.rewards.some(x => x.grey)).toBe(true)
    expect(r.rewards.filter(x => x.deferred)).toEqual([])
  })
})

describe('手把介面:面板比鍵盤滑鼠介面低約 56 px(2026-12-30 使用者回報找不到面板)', () => {
  // 使用者截圖(原圖 2560×1440,收到的是縮成 2000 寬的,放大回來)裁出面板
  const pad = async (H: number) => {
    const W = Math.round(2560 * H / 1440)
    const full = await sharp({ create: { width: 2560, height: 1440, channels: 3, background: BLANK } })
      .composite([{ input: path.join(HERE, 'fixtures/favours-gamepad-01.webp'), left: 241, top: 216 }]).png().toBuffer()
    return await pixels(await sharp(full).resize(W, H).png().toBuffer(), W, H)
  }
  for (const H of [1080, 1440, 2160]) {
    it(`client 高 ${H}:6 件全部認出`, async () => {
      const { g, r, rows } = got(await pad(H), H)
      const k = H / 1440
      expect(Math.abs(g.x - 298 * k)).toBeLessThan(3 * k + 1)
      expect(Math.abs(g.y - 411 * k)).toBeLessThan(3 * k + 1)
      expect(rows).toEqual([
        [0, 1, 2, 3, 'Gloamgown'], [0, 4, 2, 2, 'Shankgonne'], [0, 6, 2, 3, 'Soul Mantle'], [0, 9, 1, 1, 'Venopuncture'],
        [2, 0, 2, 3, "Daresso's Defiance"], [2, 3, 2, 2, 'Birth of Fury']
      ])
      expect(r.unknownCells).toBe(0)
    })
  }
})

describe('左邊幾欄的格線被物品蓋住:不能整片往右偏', () => {
  // 先縮放再貼(和遊戲一樣,面板可以落在任何像素位置);手把那張第一列是空的(獎勵已拿走)
  const at = async (H: number, left: number) => {
    const k = H / 1440
    const m = await sharp(path.join(HERE, 'fixtures/favours-gamepad-01.webp')).metadata()
    const panel = await sharp(path.join(HERE, 'fixtures/favours-gamepad-01.webp')).resize(Math.round(m.width * k), Math.round(m.height * k), { fit: 'fill' }).png().toBuffer()
    const W = Math.round(H * 1.6)
    return await pixels(await sharp({ create: { width: W, height: H, channels: 3, background: BLANK } }).composite([{ input: panel, left, top: Math.round(216 * k) }]).png().toBuffer(), W, H)
  }
  for (const [H, left] of [[1200, 94], [1200, 200], [1024, 30], [1050, 61], [900, 97], [768, 150], [1440, 241]]) {
    it(`client 高 ${H}、面板左緣 ${left}:6 件、位置正確`, async () => {
      const { g, rows, r } = got(await at(H, left), H)
      expect(Math.abs(g.x - left - 57 * H / 1440)).toBeLessThan(3)
      expect(rows.map(x => [x[0], x[1]])).toEqual([[0, 1], [0, 4], [0, 6], [0, 9], [2, 0], [2, 3]])
      expect(r.unknownCells).toBe(0)
    })
  }
})

describe('傳奇藥劑:祭祀給的是 0 充能,遊戲畫成空瓶', () => {
  // 使用者 2026-12-28 的截圖(一格約 49 px,放大貼到 1440p 面板的空位)
  const at = async () => {
    const g = findRitualGrid(await screen(), 1440)!
    const b = cellRect(g, 6, 2, 1, 2)
    const flask = await sharp(path.join(HERE, 'fixtures/blood-of-the-warrior-01.png')).resize(Math.round(b.w), Math.round(b.h), { fit: 'fill' }).png().toBuffer()
    const full = await sharp({ create: { width: 2560, height: 1440, channels: 3, background: BLANK } })
      .composite([{ input: FIXTURE, left: LEFT, top: 216 }, { input: flask, left: Math.round(b.x), top: Math.round(b.y) }]).png().toBuffer()
    return { p: await pixels(full, 2560, 1440), g }
  }
  it('戰士之血認得出、其他 9 件不受影響;只有裝滿的圖時認不出', async () => {
    const { p, g } = await at()
    const r = matcher.read(p, g, 1440)
    expect(r.unknownCells).toBe(0)
    expect(r.rewards).toHaveLength(10)
    const f = r.rewards.find(x => x.col === 6)!
    expect(f).toMatchObject({ row: 2, w: 1, h: 2, unique: true, items: ['Blood of the Warrior'] })
    expect(f.score).toBeGreaterThan(0.95)
    const doc = JSON.parse(readFileSync(path.join(ROOT, 'data/poe2/ritual/icons.json'), 'utf8'))
    const old = new RitualMatcher(parseRitualIcons({ ...doc, groups: doc.groups.filter((x: { e?: number }) => !x.e) })).read(p, g, 1440)
    expect(old.rewards.some(x => x.items.includes('Blood of the Warrior'))).toBe(false)
  })
  it('每種傳奇藥劑都有空瓶圖', () => {
    const doc = JSON.parse(readFileSync(path.join(ROOT, 'data/poe2/ritual/icons.json'), 'utf8'))
    const have = doc.groups.filter((x: { e?: number }) => x.e).flatMap((x: { items: string[] }) => x.items)
    const rows = readFileSync(path.join(ROOT, 'data/poe2/en/items.ndjson'), 'utf8').split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l))
    const flasks = rows.filter(r => r.namespace === 'UNIQUE' && / Flask$/.test(r.unique?.base ?? '')).map(r => r.refName)
    expect(flasks.length).toBeGreaterThanOrEqual(7)
    expect(have).toEqual(expect.arrayContaining([...new Set(flasks)]))
  })
})

describe('不是祭祀面板 → 找不到格線', () => {
  const dirs = ['poe2/test/desecration/fixtures/ocr', 'poe2/test/runeshape/fixtures/ocr', 'core/test/stash/fixtures/ocr', 'core/test/stash/fixtures/qty', 'core/test/stash/fixtures/qty-native']
  const files = dirs.map(d => path.join(ROOT, d)).filter(d => existsSync(d)).flatMap(d => readdirSync(d).filter(f => /\.(png|webp|jpg)$/.test(f)).map(f => path.join(d, f)))
  it('專案內其他面板的整張截圖', async () => {
    let n = 0
    for (const f of files) {
      const m = await sharp(f).metadata()
      if (m.width < 1200 || m.height < 700 || m.width < m.height) continue
      n++
      expect(findRitualGrid(await pixels(f, m.width, m.height), m.height), path.basename(f)).toBeNull()
    }
    expect(n).toBeGreaterThanOrEqual(4)
  })
  it('格長相同但列數更多(倉庫 / 商店)', async () => {
    const H = 1440; const W = 2560; const data = Buffer.alloc(W * H * 3, 8)
    const line = (x0: number, x1: number, y0: number, y1: number) => { for (let y = y0; y < y1; y++) data.fill(60, (y * W + x0) * 3, (y * W + x1) * 3) }
    const draw = (rows: number, top: number) => {
      for (let c = 0; c <= 12; c++) { const x = Math.round(300 + c * 70.2); line(x, x + 2, top, Math.round(top + rows * 70.2)) }
      for (let r = 0; r <= rows; r++) { const y = Math.round(top + r * 70.2); line(300, Math.round(300 + 12 * 70.2), y, y + 2) }
    }
    draw(12, Math.round(355.3 - 70.2))
    const at = async () => await pixels(await sharp(data, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer(), W, H)
    expect(findRitualGrid(await at(), H)).toBeNull()
    data.fill(8)
    draw(10, 355)
    expect(findRitualGrid(await at(), H)).not.toBeNull()
  })
})

describe('框選區域', () => {
  const client = { w: 2560, h: 1440 }
  const g = { x: 408, y: 355, pitch: 70.2 } // 開著背包時的實際位置
  it('獎勵格大部分在框內才算;框大一點、小一點、歪一點都可以;倉庫的位置不算', () => {
    const at = (x: number, y: number, w: number, h: number) => gridInRegion(g, { x: x / 2560, y: y / 1440, w: w / 2560, h: h / 1440 }, client)
    expect(at(408, 355, 842, 702)).toBe(true)
    expect(at(330, 200, 1000, 1000)).toBe(true)
    expect(at(450, 380, 760, 640)).toBe(true)
    expect(at(24, 168, 842, 842)).toBe(false)
    expect(at(1700, 355, 842, 702)).toBe(false)
  })
  it('只搜尋框附近:比整個寬度窄,但一定放得下整個獎勵格', () => {
    const r = ritualSearchRect(client, { x: 0.18, y: 0.25, w: 0.3, h: 0.5 })
    const all = ritualSearchRect(client)
    expect([r.y, r.h]).toEqual([all.y, all.h])
    expect(r.w).toBeLessThan(all.w * 0.6)
    expect(r.x).toBeLessThanOrEqual(408 - 20)
    expect(r.x + r.w).toBeGreaterThanOrEqual(408 + 842 + 20)
    const edge = ritualSearchRect(client, { x: 0.95, y: 0.3, w: 0.05, h: 0.1 })
    expect(edge.x + edge.w).toBe(2560)
    expect(edge.w).toBeGreaterThan(842 + 40)
  })
})

describe('圖示資料', () => {
  it('底色與產生腳本相同', () => {
    const src = readFileSync(path.join(ROOT, 'scripts/sync-ritual-icons.mjs'), 'utf8')
    expect(src).toContain(`const ITEM_BG = { r: ${ITEM_BG[0]}, g: ${ITEM_BG[1]}, b: ${ITEM_BG[2]} }`)
  })

  it('每個圖示變成灰色後排滿面板,候選都含自己;分不出的組數鎖住', () => {
    const H = 1440; const W = 1000; const r = ritualSearchRect({ w: W, h: H })
    const g = { x: 60, y: 355, pitch: 70 }
    let tied = 0; let pages = 0
    const sizes = [...new Set(icons.icons.map(i => `${i.w}x${i.h}`))]
    for (const size of sizes) {
      const list = icons.icons.filter(i => `${i.w}x${i.h}` === size)
      const { w, h } = list[0]; const n = cellPx(icons, w, h)
      const slots: Array<[number, number]> = []
      for (let c = 0; c + w <= 12; c += w) for (let y = 0; y + h <= 10; y += h) slots.push([c, y])
      for (let at = 0; at < list.length; at += slots.length) {
        const page = list.slice(at, at + slots.length)
        const data = new Uint8Array(W * r.h * 3)
        page.forEach((i, k) => {
          const [c, row] = slots[k]
          for (let y = 0; y < h * 70; y++) {
            for (let x = 0; x < w * 70; x++) {
              const o = (Math.floor(y * n / 70) * w * n + Math.floor(x * n / 70)) * 3
              const bg = Math.max(i.sig[o], i.sig[o + 1]) <= 8 && i.sig[o + 2] >= 18
              const l = Math.round(0.3 * i.sig[o] + 0.59 * i.sig[o + 1] + 0.11 * i.sig[o + 2])
              const d = ((y + row * 70 + g.y - r.y) * W + x + c * 70 + g.x) * 3
              data[d] = bg ? 2 : l; data[d + 1] = bg ? 2 : l; data[d + 2] = bg ? 29 : l
            }
          }
        })
        pages++
        const out = matcher.read({ data, width: W, height: r.h, channels: 3, bgr: false, x: 0, y: r.y }, g, H)
        page.forEach((i, k) => {
          const hit = out.rewards.find(x => x.col === slots[k][0] && x.row === slots[k][1])
          expect(hit?.items, `${size} ${i.items[0]}`).toEqual(expect.arrayContaining(i.items))
          if (hit!.items.length > i.items.length) tied++
        })
      }
    }
    // 只差顏色的圖示灰色時會列出多個候選;資料更新後看過再改
    console.log(`灰色時分不出的圖示 ${tied} / ${icons.icons.length}(${pages} 頁)`)
    expect(tied).toBeLessThan(icons.icons.length * 0.35)
  }, 60_000)
})

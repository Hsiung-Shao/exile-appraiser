// 2026-12-09 章節地圖(data/poe1/campaign/maps/pins.json)與純函式。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { filterReward, flattenGuide, questReward, REWARD_KINDS, type GuideData } from '../src/campaign/guide'
import { actAreaOrder, areaBlocks, fitView, fullView, pinOfArea, pinOrder, poe2Maps, zoomOpt, type CampaignMaps, type Poe2MapData } from '../src/campaign/map'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const g = JSON.parse(fs.readFileSync(path.join(root, 'data/poe1/campaign/guide.json'), 'utf8')) as GuideData
const m = JSON.parse(fs.readFileSync(path.join(root, 'data/poe1/campaign/maps/pins.json'), 'utf8')) as CampaignMaps
const steps = flattenGuide(g, { leagueStart: true, bandit: 'kill', library: false })

describe('地圖資料', () => {
  it('M1 十章都有底圖與節點,節點在面板內、連線兩端都存在', () => {
    for (let act = 1; act <= 10; act++) {
      const a = m.acts[act]
      expect(a, `act ${act}`).toBeTruthy()
      expect(fs.existsSync(path.join(root, 'data/poe1/campaign/maps', a.img)), a.img).toBe(true)
      expect(a.pins.length).toBeGreaterThan(8)
      for (const p of a.pins) {
        expect(p.x).toBeGreaterThanOrEqual(0)
        expect(p.x).toBeLessThanOrEqual(m.panel.w)
        expect(p.y).toBeGreaterThanOrEqual(0)
        expect(p.y).toBeLessThanOrEqual(m.panel.h)
      }
      const ids = new Set(a.pins.map(p => p.id))
      for (const [x, y] of a.edges) { expect(ids.has(x)).toBe(true); expect(ids.has(y)).toBe(true) }
    }
  })

  it('M2 第 1 章路線經過的區域都有節點(城鎮與支線在內)', () => {
    const miss = actAreaOrder(steps, 1).filter(a => !pinOfArea(m.acts[1], a))
    expect(miss).toEqual([])
  })

  it('M3 各章路線區域沒有節點的,鎖住清單(只能變少)', () => {
    const miss: string[] = []
    for (let act = 1; act <= 10; act++) for (const a of actAreaOrder(steps, act)) if (!pinOfArea(m.acts[act], a)) miss.push(`${act}:${a}`)
    // 2026-12-09 共 16 個:章節交界沿用上一章的區域、試煉者廣場、同一節點的另一層(古金字塔等)
    expect(miss.length).toBeLessThanOrEqual(16)
  })

  it('M4 第 1 章節點順序:絕望岩灘 1、獅眼守望 2、暮光海灘 3', () => {
    const o = pinOrder(m.acts[1], steps, 1)
    expect(o.get('1_1')).toBe(1)
    expect(o.get('1_town')).toBe(2)
    expect(o.get('1_2')).toBe(3)
  })

  it('M5 城鎮在一章裡有好幾個區域塊', () => {
    const b = areaBlocks(steps, 1, '1_1_town')
    expect(b.length).toBeGreaterThan(1)
    for (const x of b) expect(x.steps.every(s => s.step.area === '1_1_town' && s.act === 1)).toBe(true)
  })
})

describe('PoE2 章節地圖(2026-12-23)', () => {
  const g2 = JSON.parse(fs.readFileSync(path.join(root, 'data/poe2/campaign/guide.json'), 'utf8')) as GuideData
  const raw = JSON.parse(fs.readFileSync(path.join(root, 'data/poe2/campaign/maps/pins.json'), 'utf8')) as Poe2MapData
  const m2 = poe2Maps(raw, g2)
  const steps2 = flattenGuide(g2, { leagueStart: true, bandit: 'kill', library: false })
  const acts = g2.acts.map(a => a.act)

  it('S1 六章都有底圖,寬高比 = 面板;每章路線經過的區域都有節點(新賽季加了區域要補 map-pins.txt)', () => {
    for (const act of acts) {
      expect(actAreaOrder(steps2, act).filter(a => !pinOfArea(m2.acts[act], a)), `第 ${act} 章`).toEqual([])
      const b = fs.readFileSync(path.join(root, 'data/poe2/campaign/maps', m2.acts[act].img))
      // webp 有損格式(VP8)的寬高在第 26 位元組
      expect(b.toString('latin1', 8, 15)).toBe('WEBPVP8')
      expect((b.readUInt16LE(26) & 0x3fff) / (b.readUInt16LE(28) & 0x3fff)).toBeCloseTo(m2.panel.w / m2.panel.h, 2)
    }
  })
  it('S2 每章有城鎮,同名的劇情前後版本是同一個節點', () => {
    for (const act of acts) expect(m2.acts[act].pins.filter(p => p.town).map(p => p.id)).toEqual([`G${act}_town`])
    for (const [a, b] of Object.entries(g2.areaAlias!)) {
      const act = Number(/^G(\d+)/.exec(b)![1])
      expect(pinOfArea(m2.acts[act], a)?.id).toBe(pinOfArea(m2.acts[act], b)!.id)
    }
  })
  it('S3 節點在圖內、離邊有距離,而且兩兩不疊在一起', () => {
    for (const act of acts) {
      const { pins } = m2.acts[act]
      for (const p of pins) {
        expect(p.x > 30 && p.x < m2.panel.w - 30 && p.y > 30 && p.y < m2.panel.h - 30, p.id).toBe(true)
        expect(pins.filter(q => q !== p && Math.hypot(p.x - q.x, p.y - q.y) < 40).map(q => q.id), p.id).toEqual([])
      }
    }
  })
  it('S4 名稱 / 頭目 / 傳送點取自路線資料;連線是遊戲資料的(皆伐—葛瑞爾林相連、河岸—皆伐隔著營地)', () => {
    expect(pinOfArea(m2.acts[1], 'G1_2')).toMatchObject({ name: { zh: '皆伐' }, wp: true, boss: true })
    const has = (a: string, b: string) => m2.acts[1].edges.some(e => e.includes(a) && e.includes(b))
    expect([has('G1_2', 'G1_4'), has('G1_1', 'G1_2')]).toEqual([true, false])
  })
  it('S5 放大範圍依面板大小等比:PoE1 維持原值、PoE2 看到的比例相同', () => {
    expect(zoomOpt(m, 'mini')).toEqual({ minW: 240, pad: 34 })
    for (const k of ['full', 'zoom', 'mini', 'peek'] as const) expect(zoomOpt(m2, k).minW / m2.panel.w).toBeCloseTo(zoomOpt(m, k).minW / m.panel.w, 6)
  })
})

describe('檢視範圍', () => {
  const panel = { w: 902, h: 570 }
  it('V1 整張:寬高比照指定,置中', () => {
    expect(fullView(panel, 2)).toEqual({ x: 0, y: 59.5, w: 902, h: 451 })
    expect(fullView(panel, 902 / 570)).toEqual({ x: 0, y: 0, w: 902, h: 570 })
  })
  it('V2 一個點:以它為中心、最小寬度;靠邊時夾在面板內', () => {
    expect(fitView([{ x: 451, y: 285 }], panel, { aspect: 2, minW: 300, pad: 20 })).toEqual({ x: 301, y: 210, w: 300, h: 150 })
    const v = fitView([{ x: 10, y: 560 }], panel, { aspect: 2, minW: 300, pad: 20 })
    expect(v.x).toBe(0)
    expect(v.y + v.h).toBe(570)
  })
  it('V3 兩個點都包進去,超過面板就整張', () => {
    const v = fitView([{ x: 300, y: 100 }, { x: 600, y: 200 }], panel, { aspect: 2, minW: 200, pad: 30 })
    expect(v.x).toBeLessThanOrEqual(270)
    expect(v.x + v.w).toBeGreaterThanOrEqual(630)
    expect(fitView([{ x: 0, y: 0 }, { x: 902, y: 570 }], panel, { aspect: 902 / 570, minW: 100, pad: 10 })).toEqual({ x: 0, y: 0, w: 902, h: 570 })
  })
})

describe('獎勵類型', () => {
  it('R1 全選 = 原樣;只留天賦點 = 物品清掉;全部濾掉 = null', () => {
    expect(questReward(g, { id: 'a1q1' }, 'Witch', 'en')?.items?.length).toBeGreaterThan(0)
    const r = { skill: 1, respec: 0, stats: [], items: [{ name: 'x', gem: true }] }
    expect(filterReward(r, REWARD_KINDS, true)).toEqual(r)
    const s = filterReward(r, ['skill'], true)
    expect(s?.items).toEqual([])
    expect(filterReward({ skill: 0, respec: 0, stats: [], items: [{ name: 'x', gem: true }] }, ['skill'], true)).toBeNull()
  })
  it('R2 還不知道職業:有物品獎勵才算一項', () => {
    expect(filterReward({ skill: 0, respec: 0, stats: [], items: null }, ['items'], true)).not.toBeNull()
    expect(filterReward({ skill: 0, respec: 0, stats: [], items: null }, ['items'], false)).toBeNull()
  })
})

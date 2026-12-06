// 2026-12-06 計時器觸發區域選單:core/src/speedrun/areas.ts(scripts/sync-speedrun-areas.mjs 產生)的性質。
import { describe, expect, it } from 'vitest'
import { CAMPAIGN_AREAS } from '../src/speedrun/areas'
import { PRESET_TOWN_AREAS, presetRoute } from '../src/speedrun/routes'

const ORDER = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'i1', 'i2', 'i3', 'end']

describe('劇情區域清單', () => {
  it('A1 id 不重複、名稱非空、分組依章節順序連續', () => {
    for (const game of ['poe1', 'poe2'] as const) {
      const list = CAMPAIGN_AREAS[game]
      expect(new Set(list.map(a => a.area)).size, game).toBe(list.length)
      let last = -1
      for (const a of list) {
        expect(a.en.trim().length, a.area).toBeGreaterThan(0)
        if (a.zh != null) expect(a.zh.trim().length, a.area).toBeGreaterThan(0)
        const g = ORDER.indexOf(a.group)
        expect(g, a.area).toBeGreaterThanOrEqual(last)
        last = g
      }
    }
  })

  it('A2 內建路線的分段 / 起跑區與舊城鎮選單的區域都在清單裡', () => {
    for (const game of ['poe1', 'poe2'] as const) {
      const ids = new Set(CAMPAIGN_AREAS[game].map(a => a.area))
      const r = presetRoute(game, 'cmn-Hant')
      for (const s of r.splits) expect(ids.has(s.area!), `${game} ${s.area}`).toBe(true)
      expect(ids.has(r.startArea!), `${game} start`).toBe(true)
      for (const t of PRESET_TOWN_AREAS[game]) expect(ids.has(t.area), `${game} ${t.area}`).toBe(true)
    }
  })

  it('A3 PoE1 每章都有區域且都有繁中名;城鎮標記正確;不收昇華試煉 / 支線', () => {
    const list = CAMPAIGN_AREAS.poe1
    for (let n = 1; n <= 10; n++) expect(list.some(a => a.group === `a${n}`), `act ${n}`).toBe(true)
    for (const a of list) {
      expect(a.zh, a.area).not.toBeNull()
      expect(a.area).not.toMatch(/Labyrinth|SideArea/)
    }
    expect(list.find(a => a.area === '1_1_town')?.town).toBe(true)
    expect(list.find(a => a.area === '1_2_1')?.town).toBe(false)
    expect(list.find(a => a.area === '1_2_1')?.zh).toBe('南部森林')
  })

  it('A4 PoE2 第 1–4 章與三個間章;城鎮的繁中名與舊城鎮選單相同', () => {
    const list = CAMPAIGN_AREAS.poe2
    for (const g of ['a1', 'a2', 'a3', 'a4', 'i1', 'i2', 'i3', 'end']) expect(list.some(a => a.group === g), g).toBe(true)
    for (const t of PRESET_TOWN_AREAS.poe2) expect(list.find(a => a.area === t.area)?.zh, t.area).toBe(t.zh)
    expect(list.some(a => a.en.startsWith('[DNT'))).toBe(false)
  })
})

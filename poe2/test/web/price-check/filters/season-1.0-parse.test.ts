import { beforeAll, describe, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import type { ParsedItem } from '@/parser/ParsedItem'
import { createPresets, createTradeRequest } from '../../../../src/index'
import { setupTests } from '../../../vitest.setup'

// 2026-12-11 PoE2 1.0.0.1(使用者:交易市集可能還沒開放,先顧解析):
// S1 交易站拿掉 id 的詞綴資料留空清單 → 仍認得(不變成未解析),但不產生篩選列、不送查詢
// S2 1.0 改字的新寫法(規則 A / B,舊句 superseded)→ 新舊寫法都解析回同一條、送同一個 id
const OPTS = {
  league: 'Standard', realm: 'intl' as const, clientLanguage: 'cmn-Hant' as const, searchStatRange: 10,
  currency: null, collapseListings: 'api' as const, activateStockFilter: false, merchantOnly: false
}
const item = (lines: string[], head: string[]) => [...head, '--------', '物品等級: 80', '--------', ...lines].join('\r\n') + '\r\n'
const ZH_HEAD = ['物品種類: 胸甲', '稀有度: 稀有', '災厄 外衣', '符煉華貴環甲']
const EN_HEAD = ['Item Class: Body Armours', 'Rarity: Rare', 'Doom Shell', 'Runemastered Ornate Ringmail']

function parse (text: string): ParsedItem {
  const r = parseClipboard(text)
  if (r.isErr()) throw new Error(`解析失敗:${r.error}`)
  return r.value
}
const statIds = (it: ParsedItem) => {
  const { presets, active } = createPresets(it, OPTS)
  const preset = presets.find(p => p.id === active)!
  for (const s of preset.stats) s.disabled = false
  const q = createTradeRequest(preset, it).query
  return { rows: preset.stats, ids: q.stats.flatMap((g: any) => g.filters.map((f: any) => f.id)), groups: q.stats }
}
const GRENADE = 'explicit.stat_1365232741'
const HRIMNOR = 'explicit.stat_2940260479'

for (const [lang, head, withered, grenadeNew, grenadeOld, hrimnor] of [
  ['cmn-Hant', ZH_HEAD, '你施加的凋零同時增加受到的火焰傷害', '增加20%擲彈技能的持續時間', '增加20%擲彈持續時間', '你自身使用的重擊技能會造成額外一次餘震'],
  ['en', EN_HEAD, 'Withered you inflict also increases Fire Damage taken', '20% increased Skill Effect Duration for Grenade Skills', '20% increased Grenade Duration', 'Slam Skills you use yourself cause an additional Aftershock']
] as const) {
  describe(`PoE2 1.0 解析(${lang})`, () => {
    beforeAll(async () => {
      setupTests({ language: lang })
      await init(lang)
    }, 180_000)

    it('S1 沒有交易站 id 的詞綴仍解析、不產生篩選列、查詢沒有空群組', () => {
      const it = parse(item([withered, grenadeNew], head))
      expect(it.unknownModifiers).toEqual([])
      expect(it.statsByType.map(s => s.stat.ref)).toContain('Withered you inflict also increases Fire Damage taken')
      const { rows, ids, groups } = statIds(it)
      expect(rows.some(r => r.statRef === 'Withered you inflict also increases Fire Damage taken')).toBe(false)
      expect(ids).toContain(GRENADE)
      expect(groups.every((g: any) => g.type !== 'count' || g.filters.length > 0)).toBe(true)
    })

    it('S2 1.0 新寫法與舊寫法都解析成同一條、送同一個 id', () => {
      for (const line of [grenadeNew, grenadeOld]) {
        const it = parse(item([line], head))
        expect(it.unknownModifiers, line).toEqual([])
        expect(statIds(it).ids, line).toContain(GRENADE)
      }
    })

    it('S3 交易站新開的詞綴(規則 P10,Hrimnor「額外一次餘震」)解析成新列、送新 id', () => {
      const it = parse(item([hrimnor], head))
      expect(it.unknownModifiers).toEqual([])
      expect(statIds(it).ids).toEqual([HRIMNOR])
    })
  })
}

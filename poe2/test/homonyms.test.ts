import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { createPresets, createTradeRequest } from '../src/index'
import { setupTests } from './vitest.setup'

/** 繁中同名、實際是不同物品(規則 P20;2026-12-14 重查 issue #120 的同類物品)。文字照 GGPK 說明組的,不是實機樣本。 */
const HERE = path.dirname(fileURLToPath(import.meta.url))
const parse = (lines: string[]) => parseClipboard([...lines, ''].join('\r\n'))._unsafeUnwrap()
const gem = (cls: string, name: string, text: string) => parse([`物品種類: ${cls}`, '稀有度: 寶石', name, '--------', '輔助, 攻擊', '--------', '需求: 等級 1', '--------', text]).info.refName
const weapon = (cls: string, name: string, req: string) => parse([`物品種類: ${cls}`, '稀有度: 中', name, '--------', '物理傷害: 10-20', '--------', `需求: ${req}`, '--------', '物品等級: 70'])

beforeAll(async () => {
  setupTests({ language: 'cmn-Hant' })
  await init('cmn-Hant')
})

describe('繁中同名的物品各自認得', () => {
  it.each([
    ['技能寶石', '瀆神', '光環', 'Blasphemy'],
    ['輔助寶石', '瀆神', '輔助由自身的技能。', 'Profanity'],
    ['技能寶石', '元素匯流', '增益', 'Elemental Conflux'],
    ['輔助寶石', '元素匯流', '輔助會擊中的攻擊技能。', 'Elemental Confluence'],
    ['技能寶石', '絕望', '詛咒', 'Despair'],
    ['輔助寶石', '絕望', '輔助由自身使用的近戰攻擊技能。', 'Desperation'],
    ['輔助寶石', '目眩', '輔助攻擊，使其根據造成物理傷害的一部分累積目眩。', 'Daze'],
    ['輔助寶石', '目眩', '輔助會擊中的攻擊技能。被輔助的技能必會擊中目眩的目標，但會在擊中時消耗目眩，且自身無法造成目眩。無法輔助本身已經會消耗目眩的技能。', 'Dazzle'],
    // 1.0.1.1:Corrosion 的繁中名改成「腐蝕」,不再和 Decay 同名
    ['輔助寶石', '腐蝕', '輔助任何會擊中的技能，造成中毒並且會破壞目標的護甲。無法輔助會消耗完全護甲破壞的技能。', 'Corrosion'],
    ['輔助寶石', '衰敗', '輔助會造成衰敗的技能，使該技能套用更多衰敗，但造成的傷害減少。', 'Decay'],
    ['輔助寶石', '釘身', '輔助任何會擊中目標的技能，使其物理傷害可以釘身，但無法再暈眩目標。', 'Pin'],
    ['輔助寶石', '釘身', '輔助任何會擊中目標的技能，使其施加的釘身持續更久。', 'Pinned']
  ])('%s「%s」(%s)→ %s', (cls, name, text, ref) => { expect(gem(cls, name, text)).toBe(ref) })

  it.each([
    ['匕首', '詛咒之刃', '等級 45, 45 敏捷', 'Hexed Blade', 'Dagger'],
    ['雙手劍', '詛咒之刃', '等級 45, 45 力量', 'Cursed Blade', 'Two Hand Sword'],
    ['十字弓', '緊繃十字弓', '等級 45, 45 力量, 45 敏捷', 'Taut Crossbow', 'Crossbow'],
    ['十字弓', '緊繃十字弓', '等級 45, 29 (augmented) 力量, 29 (augmented) 敏捷', 'Taut Crossbow', 'Crossbow'],
    ['十字弓', '緊繃十字弓', '等級 60, 9 力量, 9 敏捷', 'Tense Crossbow', 'Crossbow'],
    ['十字弓', '緊繃十字弓', '等級 60, 9 (unmet) 力量, 6 (augmented) 敏捷', 'Tense Crossbow', 'Crossbow']
  ])('%s「%s」(%s)→ %s', (cls, name, req, ref, category) => {
    const item = weapon(cls, name, req)
    expect([item.info.refName, item.category]).toEqual([ref, category])
  })

  it('複合技能寶石沒有「物品種類」行時仍是瀆神 = Blasphemy', () => {
    expect(parse(['稀有度: 寶石', '瀆神', '--------', '複合, 光環', '--------', '需求: 等級 1']).info.refName).toBe('Blasphemy')
  })

  it('死亡之聲:手套與法器是不同傳奇,依底材分辨', () => {
    const u = (cls: string, base: string) => parse([`物品種類: ${cls}`, '稀有度: 傳奇', '死亡之聲', base, '--------', '物品等級: 70']).info
    const rows = fs.readFileSync(path.join(HERE, '../../data/poe2/cmn-Hant/items.ndjson'), 'utf8').split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l))
    const zh = (ref: string) => rows.find(r => r.namespace === 'ITEM' && r.refName === ref).name
    expect(u('手套', zh('Ornate Gauntlets')).refName).toBe('Death Articulated')
    expect(u('法器', zh('Twig Focus')).refName).toBe('Deathrattle')
  })

  it('同名而分不出來的:0 組(出現新的一組 = 補規則 P20)', () => {
    const byName = new Map<string, any[]>()
    for (const l of fs.readFileSync(path.join(HERE, '../../data/poe2/cmn-Hant/items.ndjson'), 'utf8').split(/\r?\n/).filter(Boolean)) {
      const r = JSON.parse(l)
      if (r.namespace === 'UNIQUE' || !r.refName) continue
      const k = `${r.namespace}|${r.name}`
      byName.set(k, [...(byName.get(k) ?? []), r])
    }
    const open = [...byName].filter(([, rs]) => new Set(rs.map(r => r.refName)).size > 1 && new Set(rs.map(r => r.disc && JSON.stringify(r.disc))).size !== rs.length)
    expect(open.map(([k]) => k)).toEqual([])
  })
})

describe('每一種物品組成剪貼簿文字都認回自己、組得出查詢(兩語全部物品)', () => {
  afterAll(async () => { setupTests({ language: 'cmn-Hant' }); await init('cmn-Hant') })
  it.each(['cmn-Hant', 'en'] as const)('%s', async (lang) => {
    setupTests({ language: lang })
    await init(lang)
    const zh = lang === 'cmn-Hant'
    const read = (f: string) => fs.readFileSync(path.join(HERE, '../../data/poe2', f), 'utf8')
    const rows = read(`${lang}/items.ndjson`).split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l)).filter(r => r.refName && !r.refName.startsWith('[DNT]'))
    const classes = JSON.parse(read('item-classes/item-classes.json')).classes
    const bases = new Map(rows.filter(r => r.namespace === 'ITEM').map(r => [r.refName, r]))
    const bad: string[] = []
    for (const r of rows) {
      const base = r.unique ? bases.get(r.unique.base) : r
      if (!base) { bad.push(`${r.refName}:底材 ${r.unique.base} 不在資料`); continue }
      const cat = String(base.craftable?.category ?? '')
      const cls = r.namespace === 'GEM'
        ? (cat === 'Support Skill Gem' ? ['輔助寶石', 'Support Gems'] : ['技能寶石', 'Skill Gems'])
        : (c => c ? [c.zh, c.en] : ['可堆疊通貨', 'Stackable Currency'])(classes.find((c: any) => [c.id, c.en, c.en.replace(/s$/, '')].includes(cat)))
      const rarity = r.namespace === 'GEM' ? ['寶石', 'Gem'] : r.unique ? ['傳奇', 'Unique'] : r.tradeTag || !cat ? ['通貨', 'Currency'] : ['中', 'Normal']
      const i = zh ? 0 : 1
      const str = r.disc?.minStr ?? r.disc?.maxStr
      const hint = str ? [`需求: 等級 1, ${str} 力量`, '--------'] : r.disc?.sectionText && !r.disc.sectionText.startsWith('物品種類') ? [`需求: 等級 1,${r.disc.sectionText}`, '--------'] : []
      const p = parseClipboard([`${zh ? '物品種類' : 'Item Class'}: ${cls[i]}`, `${zh ? '稀有度' : 'Rarity'}: ${rarity[i]}`, r.name, ...(r.unique ? [base.name] : []),
        '--------', ...hint, `${zh ? '物品等級' : 'Item Level'}: 80`, ''].join('\r\n'))
      if (p.isErr()) { bad.push(`${r.refName}(${r.name}):${p.error}`); continue }
      const got = p.value.info
      if (got.refName !== r.refName || got.unique?.base !== r.unique?.base) { bad.push(`${r.refName}(${r.name})→ ${got.refName}`); continue }
      const cats = new Set(rows.filter(x => x.namespace === 'ITEM' && x.refName === base.refName).map(x => x.craftable?.category))
      if (r.namespace === 'ITEM' && cat && rarity[1] === 'Normal' && !cats.has(p.value.category)) bad.push(`${r.refName}(${r.name}):種類 ${p.value.category},應為 ${cat}`)
      const { presets } = createPresets(p.value, { language: lang, realm: 'intl', league: 'Standard', currency: undefined, collapseListings: 'api', activateStockFilter: false, exact: false, useEn: true } as any)
      for (const preset of presets) {
        const q = (createTradeRequest(preset, p.value) as any).query
        if (!q.type && !q.name && !q.filters?.type_filters?.filters?.category) bad.push(`${r.refName}(${r.name}):查詢沒有名稱也沒有類別`)
      }
    }
    expect(bad).toEqual([])
  }, 60_000)
})

import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { ModifierType } from '@/parser/modifiers'
import { parseClipboard } from '@/parser'
import { tryParseTranslation } from '@/parser/stat-translations'
import { createPresets, createTradeRequest } from '../src/index'
import { applyUniqueStatSkills, grantedSkills, planGrantedSkillZh, pyDumps } from '../../scripts/poe2-season/lib.mjs'
import { DATA_DIR, setupTests } from './vitest.setup'

/** 賽季規則 P25:「賦予技能: 等級 N X」以句型 + GGPK 技能名稱表認,不靠逐條列。 */
interface Skill { en: string, zh: string[], ids: string[], alias?: string[] }
const skills = (JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'granted-skills.json'), 'utf8')) as { skills: Skill[] }).skills
const trade = (JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'trade/intl/stats.json'), 'utf8')).result as any[]).find(g => g.id === 'skill').entries as Array<{ id: string, text: string }>
const use = async (lang: 'en' | 'cmn-Hant') => { setupTests({ language: lang }); await init(lang) }
const parse = (string: string, type = ModifierType.Skill) => tryParseTranslation({ string, unscalable: false }, type, undefined)

describe('技能名稱表', () => {
  // 這條紅 = 「交易站技能 id = GGPK 技能 Id」的前提不成立了,後援組出的 id 不可信
  it('交易站列出的每個技能 id 都在表裡、英文名相同', () => {
    const byId = new Map(skills.flatMap(s => s.ids.map(id => [`skill.${id}`, s.en])))
    const off = trade.filter(e => `Grants Skill: Level # ${byId.get(e.id)}` !== e.text).map(e => e.id)
    expect(trade.length).toBeGreaterThan(200)
    expect(off).toEqual(['skill.poison_coating']) // 交易站自己的 DNT 項目
  })

  it.each(['en', 'cmn-Hant'] as const)('%s:表裡每個技能名都認得、等級讀對、帶交易站 id', async (lang) => {
    await use(lang)
    const bad: string[] = []
    for (const s of skills) {
      for (const name of lang === 'en' ? [s.en] : (s.zh.length ? s.zh : [s.en])) {
        const r = parse(lang === 'en' ? `Grants Skill: Level 17 ${name}` : `賦予技能: 等級 17 ${name}`)
        if (r?.roll?.value !== 17 || !r.stat.trade.ids?.skill?.length) bad.push(name)
      }
    }
    expect(skills.length).toBeGreaterThan(900)
    expect(bad).toEqual([])
  })
})

describe('解析後援', () => {
  it('交易站還沒列出的技能:以 GGPK Id 組查詢;名稱後的「(...)」與等級範圍照讀', async () => {
    await use('cmn-Hant')
    expect(trade.some(e => e.id === 'skill.vipers_bite')).toBe(false)
    const r = parse('賦予技能: 等級 12(10-20) 毒蛇噬咬(...)')!
    expect(r.stat.ref).toBe("Grants Skill: Level # Viper's Bite")
    expect(r.stat.trade.ids).toEqual({ skill: ['skill.vipers_bite'] })
    expect(r.roll).toMatchObject({ value: 12, min: 10, max: 20 })

    const text = fs.readFileSync(path.join(DATA_DIR, '../../poe2/test/docs/issue-164.cmn-Hant.txt'), 'utf8').replace('影蔽防護', '毒蛇噬咬')
    const item = parseClipboard(text)._unsafeUnwrap()
    expect(item.unknownModifiers).toEqual([])
    const { presets, active } = createPresets(item, { league: 'Standard', realm: 'intl', clientLanguage: 'cmn-Hant', searchStatRange: 10, currency: null, collapseListings: 'api', activateStockFilter: false, merchantOnly: false } as any)
    const preset = presets.find(p => p.id === active)!
    expect(preset.stats.find(s => s.statRef === "Grants Skill: Level # Viper's Bite")?.text).toBe('賦予技能: 等級 # 毒蛇噬咬')
    expect(JSON.stringify(createTradeRequest(preset as any, item))).toContain('skill.vipers_bite')
  })

  it('沒有等級 → 只解析;名稱不在表裡、或不是獨立的賦予技能段 → 仍是未解析', async () => {
    await use('cmn-Hant')
    expect(parse('賦予技能: 毒蛇噬咬')?.stat.trade.ids).toBeNull()
    expect(parse('賦予技能: 等級 12 沒有這個技能')).toBeUndefined()
    expect(parse('賦予技能: 等級 12 毒蛇噬咬', ModifierType.Explicit)).toBeUndefined()
  })
})

describe('賽季規則 P25', () => {
  const raw: Array<[number, string, string | null, string | null]> = [
    [7, 'a', 'Cloak', '舊名'], [7, 'b', 'Other', '斗篷'], [7, 'gone', 'Gone', '消失'],
    [8, 'a', 'Cloak', '斗篷'], [8, 'a2', 'Cloak', '斗篷'], [8, 'b', 'Other', '別的'], [8, 'c', '[DNT-UNUSED] X', 'WIP'], [8, 'd', 'New', null]
  ]
  it('同英文名併 Id;舊名進 alias,但與現行名稱相同的不收;DNT / WIP 不收', () => {
    expect(grantedSkills(raw)).toEqual([
      { en: 'Cloak', zh: ['斗篷'], ids: ['a', 'a2'], alias: ['舊名'] },
      { en: 'New', zh: [], ids: ['d'] },
      { en: 'Other', zh: ['別的'], ids: ['b'] }
    ])
  })

  it('既有列的暫放英文換成譯名;已有譯名、句子已被別列用掉的不動', () => {
    const st = (ref: string, id: string, ...m: string[]) => ({ ref: `Grants Skill: Level # ${ref}`, matchers: m.map(string => ({ string })), trade: { ids: { skill: [id] } } })
    const skills = grantedSkills(raw)
    expect(planGrantedSkillZh({ skills, zhStats: [st('Cloak', 'skill.a', '賦予技能: 等級 # Cloak'), st('Other', 'skill.b', '賦予技能: 等級 # 別的')] })).toEqual([
      { lang: 'cmn-Hant', ref: 'Grants Skill: Level # Cloak', matcher: { string: '賦予技能: 等級 # 斗篷' }, supersedes: '賦予技能: 等級 # Cloak' }
    ])
    expect(planGrantedSkillZh({ skills, zhStats: [st('Cloak', 'skill.a', '賦予技能: 等級 # Cloak'), st('Z', 'skill.z', '賦予技能: 等級 # 斗篷')] })).toEqual([])
  })

  it('「全部 X 技能等級」:暫放英文的選項有譯名後補上(規則 P22)', () => {
    const line = pyDumps({ ref: '# to Level of all # Skills', matchers: [{ string: '全部Cloak技能#等級', value: 1 }, { string: '全部別的技能#等級', value: 2 }] })
    const skills = [{ value: 1, en: 'Cloak', zh: '斗篷' }, { value: 2, en: 'Other', zh: '別的' }]
    const r = applyUniqueStatSkills(line, 'cmn-Hant', { skills })
    expect(JSON.parse(r.text).matchers).toEqual([{ string: '全部Cloak技能#等級', value: 1, superseded: true }, { string: '全部別的技能#等級', value: 2 }, { string: '全部斗篷技能#等級', value: 1 }])
    expect(applyUniqueStatSkills(r.text, 'cmn-Hant', { skills }).added).toBe(0)
  })
})

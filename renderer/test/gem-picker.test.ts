// 流派計畫的寶石選單(2026-12-06):篩選 / 排序 / 游標 / 預設分頁;真資料 data/poe1/campaign/guide.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { GuideData } from '../../core/src/campaign/guide'
import { defaultKind, filterGems, GEM_PICKER_MAX, moveCursor, pickerGems } from '../src/web/settings/gem-picker'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')
const data = JSON.parse(read('data/poe1/campaign/guide.json')) as GuideData
const gems = data.gems
const key = (en: string) => Object.entries(gems).find(([, g]) => g.en === en)![0]

describe('寶石選單', () => {
  it('K1 分頁:技能只列主動技能、輔助只列輔助;顏色篩選', () => {
    const skill = filterGems(gems, { q: '', kind: 'skill', attr: 'all', taken: [] }, 'cmn-Hant')
    expect(skill.rows.every(r => !r.support)).toBe(true)
    expect(skill.rows.length).toBe(GEM_PICKER_MAX)
    expect(skill.more).toBeGreaterThan(0)
    const sup = filterGems(gems, { q: '', kind: 'support', attr: 'int', taken: [] }, 'cmn-Hant')
    expect(sup.rows.every(r => r.support && r.attr === 'int')).toBe(true)
  })
  it('K2 沒搜尋字 → 依需求等級;中英文名都搜得到,開頭符合排前面', () => {
    const { rows } = filterGems(gems, { q: '', kind: 'skill', attr: 'all', taken: [] }, 'cmn-Hant')
    for (let i = 1; i < rows.length; i++) expect(rows[i].lv).toBeGreaterThanOrEqual(rows[i - 1].lv)
    const fb = key('Fireball')
    const zh = filterGems(gems, { q: gems[fb].zh, kind: 'skill', attr: 'all', taken: [] }, 'cmn-Hant').rows
    expect(zh[0].key).toBe(fb)
    expect(zh[0].alt).toBe('Fireball')
    const en = filterGems(gems, { q: 'fire ball', kind: 'skill', attr: 'all', taken: [] }, 'en').rows
    expect(en[0].key).toBe(fb)
    expect(en[0].name).toBe('Fireball')
    expect(en[0].alt).toBe('')
    const pre = filterGems(gems, { q: 'fire', kind: 'skill', attr: 'all', taken: [] }, 'en').rows
    const firstContains = pre.findIndex(r => !r.name.toLowerCase().replace(/\s/g, '').startsWith('fire'))
    if (firstContains !== -1) expect(pre.slice(firstContains).every(r => !r.name.toLowerCase().replace(/\s/g, '').startsWith('fire'))).toBe(true)
    expect(filterGems(gems, { q: 'zzzzqq', kind: 'skill', attr: 'all', taken: [] }, 'en').rows).toEqual([])
  })
  it('K3 已在這串的標 taken;游標跳過 taken;全部 taken → -1', () => {
    const fb = key('Fireball')
    const { rows } = filterGems(gems, { q: 'fireball', kind: 'skill', attr: 'all', taken: [fb] }, 'en')
    expect(rows.find(r => r.key === fb)!.taken).toBe(true)
    const fake = [{ taken: false }, { taken: true }, { taken: false }] as never
    expect(moveCursor(fake, 0, 1)).toBe(2)
    expect(moveCursor(fake, 2, 1)).toBe(0)
    expect(moveCursor(fake, 0, -1)).toBe(2)
    expect(moveCursor([{ taken: true }] as never, 0, 1)).toBe(-1)
  })
  it('K4 預設分頁:這串還沒有主動技能 → 技能,有了 → 輔助', () => {
    expect(defaultKind(gems, [])).toBe('skill')
    expect(defaultKind(gems, [key('Added Chaos Damage Support')])).toBe('skill')
    expect(defaultKind(gems, [key('Fireball')])).toBe('support')
  })
  it('K6 資料不含大逃殺 / 測試用 / 捕獸網(2026-12-06 使用者回報);同名寶石只留一個(任務 / 商人有的優先)', () => {
    expect(Object.keys(gems).filter(k => /Royale|Playtest|CaptureMonster/.test(k))).toEqual([])
    expect(Object.values(gems).filter(g => /^\[/.test(g.en) || /測試|捕獸網/.test(g.zh ?? ''))).toEqual([])
    // 真資料剩 GGPK 新舊兩版同名的 4 組(極地裝甲、號召、電能釋放、暗影迷蹤)→ 每組留一個
    const real = pickerGems(data)
    const names = Object.values(real.gems).map(g => `${g.zh}|${g.en}|${g.support ? 1 : 0}`)
    expect(new Set(names).size).toBe(names.length)
    expect(real.alias.size).toBe(4)
    expect(real.gems['Gems/SkillGemLightningTendrils']).toBeTruthy() // 第 1 章女巫獎勵那顆
    // 合成:同名兩顆,任務獎勵有的留下
    const fb = key('Fireball')
    const fake = { ...data, gems: { ...gems, 'Gems/SkillGemFireballZ': { ...gems[fb] } } }
    const r = pickerGems(fake)
    expect(r.gems[fb]).toBeTruthy()
    expect(r.alias.get('Gems/SkillGemFireballZ')).toBe(fb)
  })
  it('K7 變異寶石:有原本寶石的 key、名稱取 GGPK、在主動技能分頁標出來;搜原本名稱也找得到', () => {
    const alts = Object.entries(gems).filter(([, g]) => g.alt)
    expect(alts.length).toBeGreaterThan(200)
    for (const [k, g] of alts) {
      expect(k.startsWith('Gems/Alt/')).toBe(true)
      expect(gems[g.alt!], k).toBeTruthy()
      expect(gems[g.alt!].support).toBeFalsy()
      expect(g.zh, k).toBeTruthy()
      expect(g.lv).toBe(gems[g.alt!].lv)
    }
    expect(data.gemLabels).toEqual({ transfigured: { en: 'Transfigured', zh: '變異' }, divineFont: { en: 'Divine Font', zh: '神聖之泉' } })
    const fb = key('Fireball')
    const rows = filterGems(gems, { q: gems[fb].zh!, kind: 'skill', attr: 'all', taken: [] }, 'cmn-Hant').rows
    expect(rows[0].key).toBe(fb)
    expect(rows.some(r => r.transfigured && gems[r.key].alt === fb)).toBe(true)
  })
  it('K5 接線:串法卡片用 GemPicker,不再用 datalist;字串兩語', () => {
    const ed = read('renderer/src/web/settings/GuidePlanEditor.vue')
    expect(ed).toContain('<gem-picker')
    expect(ed).not.toContain('<datalist')
    expect(ed).toContain('data-plan="link"')
    expect(ed).toContain('setMain(')
    const pk = read('renderer/src/web/settings/GemPicker.vue')
    expect(pk).toContain('filterGems(')
    expect(pk).toMatch(/Escape[\s\S]*stopPropagation/)
    for (const f of ['cmn-Hant', 'en']) {
      const p = JSON.parse(read(`renderer/src/i18n/${f}.json`)).ppz.guide.plan
      for (const k of ['links', 'link', 'add_skill', 'add_support', 'search_gem', 'kind_skill', 'kind_support', 'attr_all', 'attr_str', 'attr_dex', 'attr_int', 'in_link', 'no_gem', 'more_gems', 'set_main', 'sockets', 'pick_gem']) expect(p[k], `${f} ${k}`).toBeTruthy()
    }
  })
})

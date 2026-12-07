// 2026-12-06 拓荒流派計畫:正規化、分享碼往返、階段判斷。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { flattenGuide, type GuideData } from '../src/campaign/guide'
import {
  allPlanGems, currentStage, decodePlan, encodePlan, nextStage, normPlan, planFileText, sortStages, stageDiff, PLAN_CODE_PREFIX, PLAN_LIMITS,
  type LevelingPlan
} from '../src/campaign/plan'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const g = JSON.parse(fs.readFileSync(path.join(root, 'data/poe1/campaign/guide.json'), 'utf8')) as GuideData
const steps = flattenGuide(g, { leagueStart: true, bandit: 'kill', library: false })
const posOf = (area: string) => steps.findIndex(s => s.step.area === area)

const plan: LevelingPlan = {
  v: 1, name: '火球拓荒', author: '某實況主', cls: 'Witch',
  stages: [
    { id: 'a', title: '開局', at: { area: null, level: null }, links: [{ gems: ['Gems/SkillGemFireball'], label: '主技能' }], notes: [] },
    { id: 'b', title: '拿到秘能波動', at: { area: '1_1_town', level: null }, links: [{ gems: ['Gems/SkillGemFireball', 'Gems/SupportGemArcaneSurge'], label: '' }], notes: [{ text: '記得買', warn: false }] },
    { id: 'c', title: '換召喚', at: { area: '1_1_town', level: 8 }, links: [{ gems: ['Gems/SkillGemRaiseZombie'], label: '' }], notes: [{ text: '先補冰抗', warn: true }] }
  ]
}

describe('拓荒流派計畫', () => {
  it('L1 正規化:壞欄位丟掉、上限截斷、id 去重', () => {
    expect(normPlan(plan)).toEqual(plan)
    expect(normPlan({ nope: 1 })).toBeNull()
    const n = normPlan({
      name: '  x  ', stages: [
        { id: 'a', at: { area: '../evil', level: 999 }, links: [{ gems: ['Gems/SkillGemFireball', 'bad', 'Gems/SkillGemFireball', 'Gems/Alt/FireballAltX', 'Gems/Alt/../x'] }, { gems: [] }], notes: ['hi', { text: '' }] },
        { id: 'a' }, 'junk'
      ]
    })!
    expect(n.name).toBe('x')
    expect(n.stages[0]).toMatchObject({ at: { area: null, level: null }, links: [{ gems: ['Gems/SkillGemFireball', 'Gems/Alt/FireballAltX'], label: '' }], notes: [{ text: 'hi', warn: false }] })
    expect(n.stages.map(s => s.id)).toEqual(['a', 'a_'])
    const big = normPlan({ stages: Array.from({ length: 100 }, () => ({ links: [{ gems: Array.from({ length: 20 }, (_, i) => `Gems/G${i}`) }] })) })!
    expect(big.stages).toHaveLength(PLAN_LIMITS.stages)
    expect(big.stages[0].links[0].gems).toHaveLength(PLAN_LIMITS.gems)
  })
  it('L2 分享碼與匯出檔往返;壞碼回 null', async () => {
    const code = await encodePlan(plan)
    expect(code.startsWith(PLAN_CODE_PREFIX)).toBe(true)
    expect(code).toMatch(/^EAPLAN1:[A-Za-z0-9_-]+$/)
    expect(await decodePlan(code)).toEqual(plan)
    expect(await decodePlan(`  ${code}\n`)).toEqual(plan)
    expect(await decodePlan(planFileText(plan))).toEqual(plan)
    expect(await decodePlan('EAPLAN1:不是碼')).toBeNull()
    expect(await decodePlan('EAPLAN1:AAAA')).toBeNull()
    expect(await decodePlan('{"a":1}')).toBeNull()
  })
  it('L3 目前階段:區域要走到、等級要達到;兩者都設 = 都要', () => {
    const town = posOf('1_1_town')
    expect(town).toBeGreaterThan(0)
    expect(currentStage(plan, steps, 0, 1)).toBe(0)
    expect(nextStage(plan, steps, 0, 1)).toBe(1)
    expect(currentStage(plan, steps, town, 2)).toBe(1)
    expect(currentStage(plan, steps, town, 8)).toBe(2)
    expect(currentStage(plan, steps, 0, 8)).toBe(0) // 等級到了、區域還沒到
    expect(currentStage(plan, steps, town, null)).toBe(1)
    expect(nextStage(plan, steps, town, 8)).toBe(-1)
    expect(currentStage({ ...plan, stages: [{ ...plan.stages[2] }] }, steps, 0, 1)).toBe(-1)
  })
  it('L4 換技能差異、整份計畫的寶石、依觸發點排序', () => {
    expect(stageDiff(plan, 1)).toEqual({ add: ['Gems/SupportGemArcaneSurge'], remove: [] })
    expect(stageDiff(plan, 2)).toEqual({ add: ['Gems/SkillGemRaiseZombie'], remove: ['Gems/SkillGemFireball', 'Gems/SupportGemArcaneSurge'] })
    expect(stageDiff(plan, 0)).toEqual({ add: ['Gems/SkillGemFireball'], remove: [] })
    expect(allPlanGems(plan)).toEqual(['Gems/SkillGemFireball', 'Gems/SupportGemArcaneSurge', 'Gems/SkillGemRaiseZombie'])
    const shuffled = { ...plan, stages: [plan.stages[2], plan.stages[1], plan.stages[0]] }
    expect(sortStages(shuffled, steps).map(s => s.id)).toEqual(['a', 'b', 'c'])
  })
})

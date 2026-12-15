// 簡中介面的 PoE2 章節助手攻略文字(src/i18n/cmn-Hans.guide.poe2.json):換攻略、不換寶石名
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { localizeGuide } from '../src/web/overlay/guide-state'
import type { GuideData } from '../../core/src/campaign/guide'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const guide = JSON.parse(fs.readFileSync(path.join(root, 'data/poe2/campaign/guide.json'), 'utf8')) as GuideData
const dict = JSON.parse(fs.readFileSync(path.join(root, 'renderer/src/i18n/cmn-Hans.guide.poe2.json'), 'utf8')) as Record<string, string>

describe('PoE2 攻略簡中對照', () => {
  const out = localizeGuide(guide, dict)

  it('步驟、提示、句中參數、區域 / 章節 / 頭目名換成對照表的寫法', () => {
    const step = guide.acts[0].steps[0]
    expect(out.acts[0].steps[0].t).toBe(dict[step.t])
    const withParam = guide.acts.flatMap(a => a.steps).find(s => s.p.length > 0)!
    const i = guide.acts.flatMap(a => a.steps).indexOf(withParam)
    const p = out.acts.flatMap(a => a.steps)[i].p[0]
    expect(p.zh).toBe(dict[withParam.p[0].zh!])
    expect(p.en).toBe(dict[withParam.p[0].zh!]) // 原文只有中文(en = zh)也一起換
    expect(out.areas.G1_1.zh).toBe(dict[guide.areas.G1_1.zh!])
    expect(out.areas.G1_1.en).toBe(guide.areas.G1_1.en) // 英文名不動
    expect(out.actNames!['1'].zh).toBe(dict[guide.actNames!['1'].zh!])
  })

  it('寶石名不換', () => {
    expect(out.gems).toBe(guide.gems)
  })

  it('對照表沒有的句子照原文;不改原始資料', () => {
    const before = JSON.stringify(guide)
    const empty = localizeGuide(guide, {})
    expect(JSON.stringify(empty)).toBe(before)
    expect(JSON.stringify(guide)).toBe(before)
  })
})

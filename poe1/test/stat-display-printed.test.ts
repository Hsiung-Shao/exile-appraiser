import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { init, loadForLang, STATS_ITERATOR } from '@/assets/data'
import type { Stat, StatMatcher } from '@/assets/data/interfaces'
import { translateStatWithRoll, type StatRoll } from '@/parser/modifiers'
import { buildDisplayZhData, translateModLine } from '@/web/price-check/trade/display-zh'

/**
 * 條件列照物品上印的那句顯示、浮窗不因 superseded 標記而留英文(同 `poe2/test/stat-display-current.test.ts`,GitHub issue #198 審查)。
 * `superseded` 除了過時的舊句,也標「別的數值才印的句子」(減少、#% 機率對 100% 時的「必定」),不能只靠它挑。
 */
const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/poe1')
const PLAIN = 7919
const roll = (value: number): StatRoll => ({ value, min: value, max: value })
const rollOf = (m: StatMatcher) => m.value != null ? roll(m.value) : m.string.includes('#') ? roll(m.negate ? -PLAIN : PLAIN) : undefined

beforeAll(async () => { await init('cmn-Hant') })

describe('條件列', () => {
  it.each(['cmn-Hant', 'en'])('%s:物品印哪一句就顯示哪一句', async lang => {
    await loadForLang(lang)
    const wrong: string[] = []
    let checked = 0
    for (const stat of STATS_ITERATOR('"ref":') as Generator<Stat>) {
      for (const m of stat.matchers) {
        checked++
        const text = translateStatWithRoll({ stat, type: 'explicit', sources: [{ stat: { stat, translation: m } }] } as any, rollOf(m)).string
        if (text !== m.string) wrong.push(`${m.string} → ${text}`)
      }
    }
    expect(checked).toBeGreaterThan(5000)
    expect(wrong).toEqual([])
  })
})

/** 一句英文同時符合兩種寫法(3 秒 / # 秒、固定 3.5% / #%),繁中不唯一或挑到通用句;中英數字順序不同的一條(先秒數、後百分比)浮窗數字會對調 */
const KNOWN = ['explicit.stat_144887967', 'explicit.stat_3102860761', 'explicit.stat_1681904129', 'fractured.stat_1681904129']

describe('掛單懸停浮窗', () => {
  it('英文每一種寫法都翻成填得進數值的繁中,有現行寫法就用現行的', () => {
    const read = (f: string) => fs.readFileSync(path.join(DATA, f), 'utf8')
    const data = buildDisplayZhData(read('en/stats.ndjson'), read('cmn-Hant/stats.ndjson'), read('cmn-Hant/items.ndjson'), { tradeStatsTw: read('trade/tw/stats.json') } as any)
    const bare = (s: string) => s.replace(/[\s+]/g, '')
    const wrong: string[] = []
    let checked = 0
    for (const [id, pairs] of data.statsByTradeId) {
      if (pairs.length !== 1 || id.includes('|') || pairs[0].zh.trade.option || KNOWN.includes(id)) continue
      const { en, zh } = pairs[0]
      for (const enM of en.matchers) {
        let n = 11
        const values: string[] = []
        const line = enM.string.replace(/#/g, () => { values.push(String(enM.value ?? n++)); return values.at(-1)! })
        const same = zh.matchers.filter(m => m.value === enM.value && Boolean(m.negate) === Boolean(enM.negate) && m.string.split('#').length === values.length + 1)
        const best = same.some(m => !m.superseded) ? same.filter(m => !m.superseded) : same
        if (best.length !== 1) continue
        checked++
        let k = 0
        const want = best[0].string.replace(/#/g, () => values[k++])
        const r = translateModLine(line, id, data)
        if (!r.zh || bare(r.zh) !== bare(want)) wrong.push(`${id} ${line} → ${r.zh ?? `(英文:${r.reason})`},應為 ${want}`)
      }
    }
    expect(checked).toBeGreaterThan(5000)
    expect(wrong).toEqual([])
  })
})

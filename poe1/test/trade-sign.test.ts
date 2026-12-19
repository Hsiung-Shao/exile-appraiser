import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { tryParseTranslation } from '@/parser/stat-translations'
import type { ModifierType } from '@/parser/modifiers'

/**
 * 交易站自己的句子(國際服英文、台服繁中)代入數值當成物品文字解析,查詢要送出同一個正負號
 * (PoE2 GitHub issue #171:22 條「減少…」送負數、0 筆;PoE2 版在 poe2/test/trade-text-coverage.test.ts,另鎖缺口)。
 */
const HERE = path.dirname(fileURLToPath(import.meta.url))
/** 台服兩條詞綴同一句(瓦爾技能期間 / 一般),英文句子不同所以國際服不受影響;遊戲文字本身分不出來 */
const SAME_TEXT = ['explicit.stat_902947445']

describe('交易站的句子送出同一個正負號(PoE1)', () => {
  for (const [lang, file] of [['en', 'docs/trade-stats.json'], ['cmn-Hant', '../../data/poe1/trade/tw/stats.json']] as const) {
    it(lang, async () => {
      await init(lang)
      const bad: string[] = []
      let checked = 0
      const groups = JSON.parse(fs.readFileSync(path.join(HERE, file), 'utf8')).result as Array<{ entries: Array<{ id: string, text: string }> }>
      for (const e of groups.flatMap(g => g.entries)) {
        const type = e.id.split('.')[0]
        if (type === 'pseudo' || !e.text.includes('#') || SAME_TEXT.includes(e.id)) continue
        const got = tryParseTranslation({ string: e.text.replace(/#/g, '13'), unscalable: false }, type as ModifierType, undefined)
        if (!got?.stat.trade.ids[type]?.includes(e.id)) continue
        checked++
        if (!!got.translation.negate !== !!got.stat.trade.inverted) bad.push(`${e.id} ${e.text}`)
      }
      expect(checked).toBeGreaterThan(3000)
      expect(bad).toEqual([])
    })
  }
})

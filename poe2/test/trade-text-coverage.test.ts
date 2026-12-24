import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { tryParseTranslation } from '@/parser/stat-translations'
import { ModifierType } from '@/parser/modifiers'
import { setupTests } from './vitest.setup'

/**
 * 反方向的全量檢查(2026-12-20,GitHub issue #171):拿**交易站自己的句子**(國際服英文、台服繁中)代入數值當成物品文字解析,
 * 查詢要送的就是那個 id、而且是同一個正數。stat-roundtrip 只驗「資料 → 自己」,漏掉了「資料和交易站的正負號不同」
 * (減少冰緩效果等 22 條送負數、0 筆)。
 * 選項型(`id|N`)另驗認出的選項編號就是 N。
 * 剩下的(試煉獻祭選項、遊戲本身同字…)鎖在 docs/trade-text-gaps.json,**只能變少**;修好後 UPDATE_FIXTURES=1 重寫。
 */
const HERE = path.dirname(fileURLToPath(import.meta.url))
const TRADE = path.resolve(HERE, '../../data/poe2/trade')
const GAPS = path.join(HERE, 'docs/trade-text-gaps.json')
const TYPES = new Set<string>(Object.values(ModifierType))
interface Entry { id: string, text: string, option?: unknown }

async function sweep (lang: 'en' | 'cmn-Hant', realm: 'intl' | 'tw') {
  setupTests({ language: lang } as never)
  await init(lang)
  const gaps: Record<string, string> = {}
  let checked = 0
  const groups = JSON.parse(fs.readFileSync(path.join(TRADE, realm, 'stats.json'), 'utf8')).result as Array<{ entries: Entry[] }>
  for (const e of groups.flatMap(g => g.entries)) {
    const type = e.id.split('.')[0]
    if (type === 'pseudo' || !TYPES.has(type) || e.option) continue
    checked++
    const text = e.text.replace(/ \(Local\)$| \(部分\)$/i, '').replace(/\[([^\]|]*\|)?([^\]]*)\]/g, '$2')
    const key = `${lang}|${e.id}|${e.text}`
    const got = tryParseTranslation({ string: text.replace(/#/g, '13'), unscalable: false } as never, type as ModifierType, undefined)
    if (!got) { gaps[key] = 'unparsed'; continue }
    const ids = (got.stat.trade.ids?.[type as ModifierType] ?? []).map((id: string) => id.replace(/^\{[^}]*\}/, ''))
    if (!ids.includes(e.id.split('|')[0]) && !ids.includes(e.id)) { gaps[key] = `other: ${got.stat.ref}`; continue }
    // 選項型 `id|N`:認成哪個選項也要對(2026-12-24:天賦 27417 改名、舊名換到 9609 → 護身符查成另一個天賦)
    const option = e.id.split('|')[1]
    if (option && got.translation.value != null && String(got.translation.value) !== option) { gaps[key] = `option: ${got.translation.value}`; continue }
    if (text.includes('#') && !!got.translation.negate !== !!got.stat.trade.inverted) gaps[key] = 'sign'
  }
  return { gaps, checked }
}

describe('交易站的每一句都解析得到,而且送出同一個 id、同一個正負號(PoE2)', () => {
  it('缺口不超出已知清單(只能變少),正負號一條都不能錯', async () => {
    const found: Record<string, string> = {}
    for (const [lang, realm] of [['en', 'intl'], ['cmn-Hant', 'tw']] as const) {
      const r = await sweep(lang, realm)
      expect(r.checked).toBeGreaterThan(2000)
      Object.assign(found, r.gaps)
    }
    if (process.env.UPDATE_FIXTURES) fs.writeFileSync(GAPS, JSON.stringify(Object.fromEntries(Object.entries(found).sort()), null, 1) + '\n')
    const known = JSON.parse(fs.readFileSync(GAPS, 'utf8')) as Record<string, string>
    expect(Object.entries(found).filter(([, v]) => v === 'sign')).toEqual([])
    expect(Object.entries(found).filter(([k, v]) => known[k] !== v), '清單外的新缺口').toEqual([])
  }, 120000)
})

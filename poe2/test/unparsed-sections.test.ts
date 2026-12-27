import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard, unparsedSections } from '@/parser/Parser'
import { setupTests } from './vitest.setup'

/**
 * 2026-12-15:沒有任何解析函式認領的段落會被靜默略過(不進 unknownModifiers)。
 * 1.0 換界石屬性段第一行改成「怪物等級」→ 整段沒讀到、階級空白,畫面卻沒有任何錯誤。
 * 實機樣本裡沒被認領的段落只准是故事 / 說明文字:不可以有「名稱: 值」這種屬性行。
 */
const HERE = path.dirname(fileURLToPath(import.meta.url))
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.txt') ? [path.join(d, e.name)] : [])
// 這裡只載繁中資料;英文樣本(*.en.txt)由各自的測試檢查
const SAMPLES = [...walk(path.join(HERE, 'docs')).filter(f => !f.endsWith('.en.txt')), ...walk(path.join(HERE, 'zhTW/fixtures/cmn-Hant'))]

/** 上游本來就不讀、不影響查詢的屬性行:珠寶「僅限」、寶石的需求段(寶石不讀需求) */
const IGNORED = /^(僅限|需求): /
/** 寶石的說明區塊(輔助寶石「類別」、副技能的傷害)不讀;查詢用到的等級 / 品質不能被略過 */
const GEM_NEEDED = /^(等級|品質): /

beforeAll(async () => {
  setupTests({ language: 'cmn-Hant' })
  await init('cmn-Hant')
})

describe('實機樣本沒有被靜默略過的屬性段', () => {
  it.each(SAMPLES.map(f => [path.relative(HERE, f), f]))('%s', (_name, file) => {
    const text = fs.readFileSync(file, 'utf8')
    const item = parseClipboard(text)
    expect(item.isOk()).toBe(true)
    const isGem = /^稀有度: 寶石$/m.test(text)
    const props = unparsedSections(text).flat().filter(l => /^[^"「:：]{1,12}: \S/.test(l) && !IGNORED.test(l) && (!isGem || GEM_NEEDED.test(l)))
    expect(props).toEqual([])
  })
})

import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { init, loadForLang, STATS_ITERATOR, type Stat, type StatMatcher } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { translateStatWithRoll, type StatRoll } from '@/parser/modifiers'
import { loadDisplayZhData, translateModLine } from '@/web/price-check/trade/display-zh'
import { createPresets } from '../src/index'
import { DATA_DIR, setupTests } from './vitest.setup'

/**
 * 條件列照物品上印的那句顯示(GitHub issue #198:物品印「全部技能等級+1」,條件列卻顯示「全部技能寶石等級#」)。
 * 全部詞綴 × 兩語 × 每個寫法,不逐條列;PoE1 同一套在 `poe1/test/stat-display-printed.test.ts`。
 */
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
beforeAll(async () => {
  setupTests({ language: 'cmn-Hant' })
  await init('cmn-Hant')
})

/** 不會剛好等於某個固定值寫法的數字 */
const PLAIN = 7919
const roll = (value: number, option?: number): StatRoll => ({ value, min: value, max: value, option })
const shown = (stat: Stat, r: StatRoll | undefined, ...printed: StatMatcher[]) =>
  translateStatWithRoll({ stat, type: 'explicit', sources: printed.map(translation => ({ stat: { stat, translation } })) } as any, r).string
/** 物品印這一句時解析出來的數值 */
const rollOf = (stat: Stat, m: StatMatcher): StatRoll | undefined =>
  m.value != null ? roll(m.value, stat.trade.option ? m.value : undefined) : m.string.includes('#') ? roll(m.negate ? -PLAIN : PLAIN) : undefined

describe('條件列', () => {
  it.each(['cmn-Hant', 'en'])('%s:物品印哪一句就顯示哪一句', async lang => {
    await loadForLang(lang)
    const wrong: string[] = []
    let checked = 0
    for (const stat of STATS_ITERATOR('"ref":')) {
      for (const m of stat.matchers) {
        checked++
        const text = shown(stat, rollOf(stat, m), m)
        if (text !== m.string) wrong.push(`${m.string} → ${text}`)
      }
    }
    expect(checked).toBeGreaterThan(5000)
    expect(wrong).toEqual([])
  })

  it('物品上那句用不到時(兩件來源加總後正負不同)先挑現行寫法,只有舊寫法才用舊的', () => {
    const stat = (matchers: StatMatcher[]) => ({ ref: 'X', better: 1, matchers, trade: { ids: {} } }) as unknown as Stat
    const up = { string: '增加 #' }
    const oldDown: StatMatcher = { string: '舊減少 #', negate: true, superseded: true }
    const down: StatMatcher = { string: '減少 #', negate: true }
    expect(shown(stat([up, oldDown, down]), roll(-3), up)).toBe('減少 #')
    expect(shown(stat([up, oldDown]), roll(-3), up)).toBe('舊減少 #')
    // 一個來源有數值、另一個沒有(原本直接拋錯,整個查價面板出不來)
    const pierce = { string: '穿刺' }, pierceN = { string: '穿刺#次' }
    const mixed = { stat: stat([pierce, pierceN]), type: 'explicit', sources: [{ stat: { stat: { ref: 'X' }, translation: pierce } }, { stat: { stat: { ref: 'X' }, translation: pierceN, roll: { ...roll(2), dp: true } } }] } as any
    expect(translateStatWithRoll(mixed, roll(3))).toMatchObject({ dp: true })
    expect(shown(stat([{ string: '必定 X', value: 100, superseded: true }, { string: '#% X' }]), roll(100), { string: '#% X' })).toBe('必定 X')
  })

  // 失敗代表:玩家在條件列看到的字和物品上的不一樣(全部實機剪貼簿,逐行)
  it('實機樣本:每一條詞綴列的字都在物品文字裡', async () => {
    await loadForLang('cmn-Hant')
    const bare = (s: string) => s.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\[[^\]|]*\|([^\]]*)\]/g, '$1').replace(/[（(][^（）()]*[)）]/g, '').replace(/ — .*$/gm, '').replace(/\+?[+-]?(\d+(\.\d+)?|#)/g, '#').replace(/[^\S\n]/g, '')
      // 解析器容許的兩種印法差異(stat-translations.ts looseChineseForms):地圖中 / 內、數值印在句尾、增加有 / 增加、守護 / 保護
      .replace(/地圖中/g, '地圖內').replace(/^(.+?)((?:增加|減少)#%)$/gm, '$2$1').replace(/(增加|減少)有#%/g, '$1#%').replace(/的守護/g, '的保護').replace(/\s/g, '')
    const files = fs.readdirSync(path.join(HERE, 'docs')).filter(f => /^issue-\d+\.cmn-Hant\.txt$/.test(f))
    const wrong: string[] = []
    let rows = 0
    for (const f of files) {
      const text = fs.readFileSync(path.join(HERE, 'docs', f), 'utf8')
      const r = parseClipboard(text)
      if (r.isErr()) continue
      const printed = bare(text)
      const { presets } = createPresets(r.value, { league: 'Standard', realm: 'intl', clientLanguage: 'cmn-Hant', searchStatRange: 10, currency: null, collapseListings: 'api', activateStockFilter: false, merchantOnly: false } as any)
      for (const p of presets as any[]) {
        for (const s of p.stats ?? []) {
          if (s.sources.length !== 1 || s.sources[0].stat.stat.ref !== s.statRef) continue
          rows++
          if (!printed.includes(bare(s.text))) wrong.push(`${f}: ${s.text}`)
        }
      }
    }
    expect(rows).toBeGreaterThan(200)
    expect(wrong).toEqual([])
  })
})

describe('同一條詞綴有兩個來源', () => {
  const statsOf = (...lines: string[]) => {
    const text = fs.readFileSync(path.join(HERE, 'docs/issue-198.cmn-Hant.txt'), 'utf8').replace('閃避翻滾距離+1公尺', lines.join('\r\n{ 傳奇詞綴 }\r\n'))
    const { presets, active } = createPresets(parseClipboard(text)._unsafeUnwrap(), { league: 'Standard', realm: 'intl', clientLanguage: 'cmn-Hant', searchStatRange: 0, currency: null, collapseListings: 'api', activateStockFilter: false, merchantOnly: false } as any)
    return (presets.find(p => p.id === active) as any).stats
  }

  // 失敗代表:一個來源沒有數值就整件組不出查詢,查價面板出不來
  it.each([[['暴擊時穿刺', '暴擊時穿刺2次']], [['暴擊時穿刺', '暴擊時穿刺']]])('%j:組得出條件列', async lines => {
    await loadForLang('cmn-Hant')
    expect(statsOf(...lines).filter((s: any) => s.tradeId.includes('explicit.stat_3571024603'))).toHaveLength(1)
  })

  // 失敗代表:寫死 1 次的句子沒讀到數值,與另一條加總後條件是錯的(規則 P36)
  it('固定數值的句子照數值加總,條件列改用帶 # 的寫法', async () => {
    await loadForLang('cmn-Hant')
    const row = statsOf('戰吼賦能額外1次攻擊', '戰吼賦能額外2次攻擊').find((s: any) => s.tradeId.includes('explicit.stat_1434716233'))
    expect(row).toMatchObject({ text: '戰吼賦能額外#次攻擊', roll: { value: 3 } })
  })
})

describe('掛單懸停浮窗', () => {
  // 失敗代表:浮窗顯示被取代的舊寫法,或明明有對得上的繁中卻留英文
  it('英文每一種寫法都翻成填得進數值的繁中,有現行寫法就用現行的', async () => {
    const data = await loadDisplayZhData()
    const bare = (s: string) => s.replace(/[\s+]/g, '')
    const wrong: string[] = []
    let checked = 0
    for (const [id, pairs] of data.statsByTradeId) {
      if (pairs.length !== 1 || id.includes('|') || pairs[0].zh.trade.option) continue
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

describe('資料的新舊標記', () => {
  /** 台服交易站還沒有譯名(夾英文),資料用的是 GGPK 新譯名「影蔽防護」→ 不是標反 */
  const TRADE_IS_OLD = ['全部Cloak of Darkness技能#等級']

  // 失敗代表:現行句被標成 superseded(規則 P35),正則物品詞綴數值頁會產生對不到遊戲文字的正則
  it('台服交易站的文字不會等於被標成舊寫法的句子', () => {
    const read = (f: string) => fs.readFileSync(path.join(DATA_DIR, f), 'utf8')
    const bare = (s: string) => s.replace(/[\s+]/g, '')
    const trade = new Map<string, string>(JSON.parse(read('trade/tw/stats.json')).result.flatMap((g: any) => g.entries).map((e: any) => [e.id, bare(e.text)]))
    const wrong = new Set<string>()
    for (const line of read('cmn-Hant/stats.ndjson').split(/\r?\n/)) {
      if (!line.includes('"superseded"')) continue
      const stat = JSON.parse(line)
      for (const id of Object.values(stat.trade?.ids ?? {}).flat() as string[]) {
        for (const m of stat.matchers) {
          const text = trade.get(stat.trade.option ? `${id}|${m.value}` : id)
          if (!m.superseded || text !== bare(m.string) || !/\p{Script=Han}/u.test(text)) continue
          const peers = stat.matchers.filter((x: any) => !x.superseded && x.value === m.value && Boolean(x.negate) === Boolean(m.negate))
          if (peers.length && !peers.some((x: any) => bare(x.string) === text)) wrong.add(m.string)
        }
      }
    }
    expect([...wrong].filter(s => !TRADE_IS_OLD.includes(s))).toEqual([])
  })
})

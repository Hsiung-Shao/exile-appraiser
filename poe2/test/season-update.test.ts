import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { pyDumps, planLeadingNumber, planExtraZh, EXTRA_ZH_MATCHERS, applyStatPlan, dropStaleUniqueSpellings, planTradeIds, applyTradeIdPlan, APP_I18N_FIXES, applyAppI18nFixes } from '../../scripts/poe2-season/lib.mjs'

/** PoE2 賽季腳本的純函式測試(合成輸入;最後一條讀真實 data/poe2 驗序列化)。 */
const HERE = path.dirname(fileURLToPath(import.meta.url))
const stat = (ref: string, matchers: any[], id?: string) => ({ ref, better: 1, matchers, trade: { ids: { explicit: ['explicit.stat_1'] } }, ...(id ? { id } : {}) })
const toFile = (rows: unknown[]): string => rows.map(r => pyDumps(r)).join('\r\n') + '\r\n'
const parseRows = (text: string): any[] => text.split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l))

describe('pyDumps(PoE2 資料的序列化格式)', () => {
  it('與 Python json.dumps(ensure_ascii=False) 相同:分隔是「, 」與「: 」、中文不跳脫', () => {
    expect(pyDumps({ ref: '# A', better: 1, matchers: [{ string: '全部#', value: 1.5 }], trade: { ids: null } }))
      .toBe('{"ref": "# A", "better": 1, "matchers": [{"string": "全部#", "value": 1.5}], "trade": {"ids": null}}')
  })

  it('真實 data/poe2 的 stats:沒有計畫時整檔逐字不變(上游手補的列有「},{」等不一致寫法,只重寫有變動的列)', () => {
    for (const lang of ['en', 'cmn-Hant'] as const) {
      const text = fs.readFileSync(path.join(HERE, '../../data/poe2', lang, 'stats.ndjson'), 'utf8')
      expect(applyStatPlan(text, lang, { adds: [] }) === text, lang).toBe(true)
    }
  })
})

describe('planLeadingNumber(數字移到前面:「全部X技能等級#」→「#全部X技能等級」)', () => {
  const zhStats = [
    stat('# to Level of all Spell Skills', [{ string: '全部法術技能等級#' }], 'spell_skill_gem_level_+'),
    stat('# to Level of all Cold Spell Skills', [{ string: '全部冰冷法術技能等級#' }]),
    stat('Destined # to Level of all Attack Skills', [{ string: '命定: 全部攻擊技能等級#' }]),
    stat('# to Level of all Skill Gems', [{ string: '全部技能寶石等級#' }])
  ]

  it('只對「全部…技能等級#」補新寫法(標 superseded,篩選列與正則頁不變);「命定:」與其他句型不動', () => {
    expect(planLeadingNumber({ zhStats }).adds).toEqual([
      { lang: 'cmn-Hant', ref: '# to Level of all Spell Skills', matcher: { string: '#全部法術技能等級', superseded: true } },
      { lang: 'cmn-Hant', ref: '# to Level of all Cold Spell Skills', matcher: { string: '#全部冰冷法術技能等級', superseded: true } }
    ])
  })

  it('套用後只改那兩列(其餘逐字不變、保留 CRLF 與 PoE2 格式);重跑為空', () => {
    const before = toFile(zhStats)
    const after = applyStatPlan(before, 'cmn-Hant', planLeadingNumber({ zhStats }))
    const a = before.split('\r\n'); const b = after.split('\r\n')
    expect(b.length).toBe(a.length)
    expect(b.filter((l, i) => l !== a[i]).length).toBe(2)
    expect(parseRows(after)[0].matchers).toEqual([{ string: '全部法術技能等級#' }, { string: '#全部法術技能等級', superseded: true }])
    expect(planLeadingNumber({ zhStats: parseRows(after) }).adds).toEqual([])
  })
})

describe('planExtraZh(逐條列出的另一種繁中寫法,依實機樣本)', () => {
  it('條目都有依據;current 的新句當現行、舊句標 superseded;已經有了不重複', () => {
    expect(EXTRA_ZH_MATCHERS.every((x: any) => x.evidence)).toBe(true)
    const zhStats = [stat('Grants Skill: Raise Shield', [{ string: '賦予技能: 展開護盾' }], 'raise_shield')]
    const plan = planExtraZh({ zhStats })
    expect(plan.adds).toEqual([{ lang: 'cmn-Hant', ref: 'Grants Skill: Raise Shield', matcher: { string: '賦予技能: 舉盾' }, supersedes: '賦予技能: 展開護盾' }])
    const out = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', plan))
    expect(out[0].matchers).toEqual([{ string: '賦予技能: 展開護盾', superseded: true }, { string: '賦予技能: 舉盾' }])
    expect(planExtraZh({ zhStats: out }).adds).toEqual([])
  })

  it('「減少」寫法帶 negate、標 superseded;資料沒有那一列就不補(GitHub issue #180)', () => {
    const ref = '#% reduced Magnitude of Ignite on you'
    expect(planExtraZh({ zhStats: [stat(ref, [{ string: '減少#%你身上的點燃效果', negate: true }])] }).adds.map((a: any) => a.matcher)).toEqual([
      { string: '減少#%你身上的點燃幅度', negate: true, superseded: true },
      { string: '增加#%你身上的點燃幅度', superseded: true }
    ])
    expect(planExtraZh({ zhStats: [stat('Other', [{ string: '別的' }])] }).adds).toEqual([])
  })
})

// 2026-11-27 同類掃描:同名同底材的傳奇有兩種拼法(Brynabas / Byrnabas),名稱查詢收齊後取到交易站沒有的那個
describe('dropStaleUniqueSpellings(規則 P3:刪掉交易站沒有的舊拼法傳奇列)', () => {
  const row = (name: string, refName: string, base: string) => JSON.stringify({ name, refName, namespace: 'UNIQUE', unique: { base } })
  const trade = new Set(['Byrnabas|Wide Belt'])
  it('同名同底材、另一列在交易站 → 刪掉不在交易站的那列,其他行逐字不變', () => {
    const text = [row('布萊納巴斯', 'Brynabas', 'Wide Belt'), row('布萊納巴斯', 'Byrnabas', 'Wide Belt'), row('別的', 'Other', 'Wide Belt')].join('\n') + '\n'
    expect(dropStaleUniqueSpellings(text, trade)).toBe([row('布萊納巴斯', 'Byrnabas', 'Wide Belt'), row('別的', 'Other', 'Wide Belt')].join('\n') + '\n')
  })
  it('沒有同名同底材的交易站拼法 → 不刪(交易站缺的傳奇不是舊拼法)', () => {
    const text = [row('死亡之聲', 'Deathrattle', 'Twig Focus'), row('死亡之聲', 'Death Articulated', 'Ornate Gauntlets')].join('\n') + '\n'
    expect(dropStaleUniqueSpellings(text, trade)).toBe(text)
  })
})

describe('update.mjs 接線', () => {
  // 2026-12-06:合併 fac5bbf 丟掉了 --from 那段,`generic` / `ggpk` 沒宣告就被用 → --write 一律 ReferenceError(開季當天才會發現)
  it('用到的 generic / ggpk / setGameVersion / applyGenericReplace 都有宣告或匯入', () => {
    const src = fs.readFileSync(path.join(HERE, '../../scripts/poe2-season/update.mjs'), 'utf8')
    for (const [name, decl] of [['generic', /let generic\b/], ['ggpk', /let ggpk\b/], ['setGameVersion', /import \{[^}]*\bsetGameVersion\b/], ['applyGenericReplace', /import \{[^}]*\bapplyGenericReplace\b/], ['planGeneric', /import \{[^}]*\bplanGeneric\b/]] as const) {
      if (new RegExp(`\\b${name}\\b`).test(src)) expect(decl.test(src), name).toBe(true)
    }
  })
})

describe('planTradeIds / applyTradeIdPlan(規則 P4:交易站 id 跟著國際服快照)', () => {
  const row = (ref: string, ids: Record<string, string[]>, matchers = [{ string: ref }]) => ({ ref, better: 1, matchers, trade: { ids } })
  const trade = [
    { id: 'explicit.stat_new', text: 'Old # text' },
    { id: 'explicit.stat_opt|3', text: 'Allocates Foo' },
    { id: 'explicit.stat_a', text: 'Twin # text' },
    { id: 'explicit.stat_b', text: 'Twin # text' },
    { id: 'explicit.stat_live', text: 'Live # text' },
    { id: 'rune.stat_fill', text: 'Fresh # text' }
  ]
  const en = () => [
    row('Old # text', { explicit: ['explicit.stat_gone'] }),
    row('Allocates #', { explicit: ['explicit.stat_opt'] }),
    row('Twin # text', { explicit: ['explicit.stat_twin_gone'] }),
    row('Live # text', { explicit: ['explicit.stat_live'] }),
    row('Fresh # text', {})
  ]

  it('文字相同且唯一 → 替換;只剩「id|N」選項列的 id 算還在;候選不唯一 → 移除並列判不準;沒有 id 的詞綴補上同文字的 id', () => {
    const p = planTradeIds({ enStats: en(), tradeStats: trade })
    expect(p.replace).toEqual({ 'explicit.stat_gone': 'explicit.stat_new' })
    expect(p.remove).toEqual(['explicit.stat_twin_gone'])
    expect(p.rejects.map((r: any) => r.candidates)).toEqual([['explicit.stat_a', 'explicit.stat_b']])
    expect(p.fill).toEqual({ 'Fresh # text': { rune: ['rune.stat_fill'] } })
  })

  it('同文找不到時:交易站把 # 寫成數字的同類型 id(唯一、沒被別列用掉)也算替換(1.0.0.5 回復 4 生命 0.5)', () => {
    const t = [
      { id: 'explicit.stat_lit', text: 'Recover 4 Life for every 0.5 Regen' },
      { id: 'explicit.stat_two_a', text: 'Gain 1 per 2 thing' },
      { id: 'explicit.stat_two_b', text: 'Gain 1 per 3 thing' },
      { id: 'explicit.stat_used', text: 'Taken 5 text' },
      { id: 'rune.stat_other_type', text: 'Typed 7 text' },
      { id: 'explicit.stat_word', text: 'Recover 4 Life for every some Regen' }
    ]
    const rows = [
      row('Recover 4 Life for every # Regen', { explicit: ['explicit.stat_dead1'] }),
      row('Gain 1 per # thing', { explicit: ['explicit.stat_dead2'] }),
      row('Taken # text', { explicit: ['explicit.stat_dead3'] }),
      row('Taken 5 text', { explicit: ['explicit.stat_used'] }),
      row('Typed # text', { explicit: ['explicit.stat_dead4'] })
    ]
    const p = planTradeIds({ enStats: rows, tradeStats: t })
    expect(p.replace).toEqual({ 'explicit.stat_dead1': 'explicit.stat_lit' })
    // 反例:候選兩個(判不準)、唯一候選已被別列用掉、只有別種類型、# 換成文字 → 一律只移除
    expect(p.remove.sort()).toEqual(['explicit.stat_dead2', 'explicit.stat_dead3', 'explicit.stat_dead4'])
    expect(p.rejects.find((r: any) => r.id === 'explicit.stat_dead2')?.candidates).toEqual(['explicit.stat_two_a', 'explicit.stat_two_b'])
  })

  it('寫入:只重寫有變動的列、清空的類型留下空清單(解析器靠鍵認詞綴);跑到計畫為空後檔案不變', () => {
    const file = toFile(en())
    const out = applyTradeIdPlan(file, planTradeIds({ enStats: en(), tradeStats: trade }))
    const rows = parseRows(out)
    expect(rows.map(r => r.trade.ids)).toEqual([{ explicit: ['explicit.stat_new'] }, { explicit: ['explicit.stat_opt'] }, { explicit: [] }, { explicit: ['explicit.stat_live'] }, { rune: ['rune.stat_fill'] }])
    expect(out.split('\r\n')[3]).toBe(file.split('\r\n')[3])
    // 第二輪:被移除的同文雙 id 由補 id 兩個都掛上(同 PoE1「跑到摘要全 0」),第三輪起計畫為空、檔案不變
    const out2 = applyTradeIdPlan(out, planTradeIds({ enStats: rows, tradeStats: trade }))
    expect(parseRows(out2)[2].trade.ids).toEqual({ explicit: ['explicit.stat_a', 'explicit.stat_b'] })
    const again = planTradeIds({ enStats: parseRows(out2), tradeStats: trade })
    expect([Object.keys(again.replace).length, again.remove.length, Object.keys(again.fill).length]).toEqual([0, 0, 0])
    expect(applyTradeIdPlan(out2, again)).toBe(out2)
  })

  it('真實 data/poe2 + 目前的國際服快照:計畫為空(資料與快照一致;開季換快照後這條紅 = 先跑 update.mjs --write)', () => {
    const rowsOf = (lang: string) => parseRows(fs.readFileSync(path.join(HERE, '../../data/poe2', lang, 'stats.ndjson'), 'utf8'))
    const tradeStats = JSON.parse(fs.readFileSync(path.join(HERE, '../../data/poe2/trade/intl/stats.json'), 'utf8')).result.flatMap((g: any) => g.entries)
    const p = planTradeIds({ enStats: rowsOf('en'), tradeStats })
    expect({ replace: p.replace, remove: p.remove, fill: p.fill }).toEqual({ replace: {}, remove: [], fill: {} })
  })
})

describe('交易站有、資料沒有的 id(棘輪,只能變少)', () => {
  // 開季換快照後新出現的 id = 1.0 新詞綴還沒進資料;清單外的新缺口 = 紅。補好後 UPDATE_FIXTURES=1 重寫並看差異
  it('國際服快照裡沒有任何資料詞綴用到的 id(偽屬性除外)鎖在 docs/trade-id-gaps.json', () => {
    const en = parseRows(fs.readFileSync(path.join(HERE, '../../data/poe2/en/stats.ndjson'), 'utf8'))
    const used = new Set(en.flatMap((s: any) => Object.values(s.trade?.ids ?? {}).flat()).map((id: any) => String(id).split('|')[0]))
    const tradeStats = JSON.parse(fs.readFileSync(path.join(HERE, '../../data/poe2/trade/intl/stats.json'), 'utf8')).result.flatMap((g: any) => g.entries)
    const gaps = Object.fromEntries(tradeStats.filter((e: any) => !e.id.startsWith('pseudo.') && !used.has(e.id.split('|')[0])).map((e: any) => [e.id, e.text]).sort())
    const file = path.join(HERE, 'docs/trade-id-gaps.json')
    if (process.env.UPDATE_FIXTURES) fs.writeFileSync(file, JSON.stringify(gaps, null, 1) + '\n')
    const locked = JSON.parse(fs.readFileSync(file, 'utf8'))
    expect(Object.keys(gaps).filter(id => !(id in locked)), '新缺口').toEqual([])
    expect(Object.keys(locked).filter(id => !(id in gaps)), '已補好:UPDATE_FIXTURES=1 重寫').toEqual([])
  })
})

describe('applyAppI18nFixes(規則 P5:繁中介面字串譯文修正,GitHub issue #96)', () => {
  const FIX = [{ key: 'filters.tag_implicit', from: '隨機', to: '固定' }, { key: 'item.aps', from: '攻擊次數：{0}', to: '每秒攻擊次數：{0}' }]
  // 上游檔的縮排 2 / 4 格混用、CRLF:只改目標那一行
  const text = '{\r\n  "x": "隨機",\r\n    "item": {\r\n    "aps": "攻擊次數：{0}",\r\n  "tag_implicit": "隨機"\r\n  },\r\n  "filters": {\r\n      "tag_implicit": "隨機",\r\n    "tag_explicit": "隨機"\r\n  }\r\n}\r\n'

  it('只換「巢狀路徑相同且值 = from」的行;同名鍵在別的區塊、其他行逐位元組不變', () => {
    const r = applyAppI18nFixes(text, FIX)
    expect(r.applied.sort()).toEqual(['filters.tag_implicit', 'item.aps'])
    expect(r.text).toBe(text.replace('"aps": "攻擊次數：{0}"', '"aps": "每秒攻擊次數：{0}"').replace('      "tag_implicit": "隨機"', '      "tag_implicit": "固定"'))
    expect(JSON.parse(r.text)).toMatchObject({ x: '隨機', item: { tag_implicit: '隨機' }, filters: { tag_implicit: '固定', tag_explicit: '隨機' } })
  })

  it('重跑不再改(已是新譯文);值既不是 from 也不是 to → 報告、不動', () => {
    const once = applyAppI18nFixes(text, FIX).text
    expect(applyAppI18nFixes(once, FIX)).toMatchObject({ text: once, applied: [], already: ['filters.tag_implicit', 'item.aps'], rejects: [] })
    const other = once.replace('每秒攻擊次數', '攻速')
    expect(applyAppI18nFixes(other, FIX)).toMatchObject({ text: other, applied: [], rejects: [{ key: 'item.aps', found: '攻速：{0}' }] })
    expect(applyAppI18nFixes('{\r\n}\r\n', FIX).rejects.map(x => x.key)).toEqual(['filters.tag_implicit', 'item.aps'])
  })

  it('真實 data/poe2:六處都已是新譯文(重新同步上游會被這條擋下)', () => {
    const real = fs.readFileSync(path.join(HERE, '../../data/poe2/cmn-Hant/app_i18n.json'), 'utf8')
    const r = applyAppI18nFixes(real)
    expect(r.applied).toEqual([])
    expect(r.rejects).toEqual([])
    expect(r.already.sort()).toEqual(APP_I18N_FIXES.map(f => f.key).sort())
  })

  it('真實 data/poe2:交易類別的繁中名不重複、固定 / 隨機詞綴標籤不同字', () => {
    const zh = JSON.parse(fs.readFileSync(path.join(HERE, '../../data/poe2/cmn-Hant/app_i18n.json'), 'utf8'))
    const names = Object.entries(zh.item_category as Record<string, string>).filter(([k]) => k !== 'prop').map(([, v]) => v)
    expect(names.filter((v, i) => names.indexOf(v) !== i), '重複的類別名').toEqual([])
    expect(zh.filters.tag_implicit).not.toBe(zh.filters.tag_explicit)
  })

  it('簡中檔(renderer/src/i18n/cmn-Hans.poe2.json,手動維護)跟著修:類別名不重複、固定 / 隨機標籤不同字、改過的類別名同一個名稱', () => {
    const hans = JSON.parse(fs.readFileSync(path.join(HERE, '../../renderer/src/i18n/cmn-Hans.poe2.json'), 'utf8'))
    const names = Object.entries(hans.item_category as Record<string, string>).filter(([k]) => k !== 'prop').map(([, v]) => v)
    expect(names.filter((v, i) => names.indexOf(v) !== i), '重複的類別名').toEqual([])
    expect(hans.filters.tag_implicit).not.toBe(hans.filters.tag_explicit)
    expect(hans.item_category).toMatchObject({ weapon_staff: '长杖', armour_focus: '法器', armour_chest: '胸甲', armour_shield: '盾', weapon_warstaff: '细杖', flask_charm: '护符' })
  })
})

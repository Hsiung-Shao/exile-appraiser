import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { selectModCount } from '@exile-appraiser/core/games/mod-count'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import type { StatFilter } from '@/web/price-check/filters/interfaces'
import { createPresets, createTradeRequest } from '../src/index'

// 「詞綴數量」條件(2026-12-31 使用者要求)。
const OPTS = {
  league: 'Standard', realm: 'intl' as const, clientLanguage: 'en' as const, searchStatRange: 10,
  currency: null, collapseListings: 'api' as const, activateStockFilter: false, merchantOnly: false
}
const CRAFTED = fs.readFileSync(path.join(__dirname, 'fixtures/en/ring-rare-01.txt'), 'utf8').replace(/\r\n/g, '\n')

function build (text: string) {
  const item = parseClipboard(text)._unsafeUnwrap()
  const { presets } = createPresets(item, OPTS as any)
  const rows = presets.map(p => p.stats.filter((s): s is StatFilter => !s.group && !!s.modCount))
  const sent = () => createTradeRequest(presets[0]).query.stats
    .flatMap(g => g.filters).filter(f => /number_of_(affix|prefix|suffix)/.test(f.id))
  return { rows, sent }
}

beforeAll(async () => { await init('en') })

describe('詞綴數量', () => {
  it('破裂與工藝也算;預設不勾不送;切後綴改送後綴', () => {
    const prefix = CRAFTED.match(/Prefix Modifier/g)!.length
    const suffix = CRAFTED.match(/Suffix Modifier/g)!.length
    const { rows, sent } = build(CRAFTED)
    for (const r of rows) expect(r.map(f => [f.disabled, f.modCount!.counts])).toEqual([[true, { all: prefix + suffix, prefix, suffix }]])
    expect(sent()).toEqual([])
    rows[0][0].disabled = false
    expect(sent()).toMatchObject([{ id: 'pseudo.pseudo_number_of_affix_mods', value: { min: prefix + suffix } }])
    selectModCount(rows[0][0], 'suffix')
    expect(sent()).toMatchObject([{ id: 'pseudo.pseudo_number_of_suffix_mods', value: { min: suffix } }])
  })
  it('複製文字沒有前後綴標頭 → 不給(不猜條數)', () => {
    expect(build(CRAFTED.replace(/^\{.*\}\n/gm, '')).rows.flat()).toEqual([])
  })
})

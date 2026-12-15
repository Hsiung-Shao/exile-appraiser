import { describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { defaultListingCurrencyPairs, normListingCurrencyPairs, pairKeeps, withListingCurrencyPair } from '../src/web/price-panel/currency-pair'

/** 2026-12-15 使用者要求:掛單只看 D/C、D/E、E/C 標價(查詢不動,只過濾顯示) */
describe('掛單通貨過濾', () => {
  it('每種組合只留那兩種通貨;全部 = 不過濾', () => {
    const all = ['chaos', 'divine', 'exalted', 'alch', 'mirror', 'no price']
    const keep = (p: Parameters<typeof pairKeeps>[0]) => all.filter(c => pairKeeps(p, c))
    expect(keep('all')).toEqual(all)
    expect(keep('dc')).toEqual(['chaos', 'divine'])
    expect(keep('de')).toEqual(['divine', 'exalted'])
    expect(keep('ec')).toEqual(['chaos', 'exalted'])
  })

  it('設定:預設全部、壞值逐欄回全部、切換不改原物件', () => {
    expect(defaultListingCurrencyPairs()).toEqual({ poe1: 'all', poe2: 'all' })
    expect(normListingCurrencyPairs(undefined)).toEqual({ poe1: 'all', poe2: 'all' })
    expect(normListingCurrencyPairs({ poe1: 'dc', poe2: 'xx' })).toEqual({ poe1: 'dc', poe2: 'all' })
    const cur = { poe1: 'dc', poe2: 'all' }
    expect(withListingCurrencyPair(cur, 'poe2', 'ec')).toEqual({ poe1: 'dc', poe2: 'ec' })
    expect(cur.poe2).toBe('all')
  })

  it('字串三語都有、Config 讀檔正規化', () => {
    for (const lang of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const l = JSON.parse(fs.readFileSync(path.join(__dirname, `../src/i18n/${lang}.json`), 'utf8')).ppz.listing
      for (const k of ['pair_group', 'pair_note', 'pair_clear', ...['all', 'dc', 'de', 'ec'].flatMap(p => [`pair_${p}`, `pair_${p}_title`])]) {
        expect(typeof l[k], `${lang} ${k}`).toBe('string')
      }
    }
    expect(fs.readFileSync(path.join(__dirname, '../src/web/Config.ts'), 'utf8')).toContain('normListingCurrencyPairs(config.priceCheck.listingCurrencyPair)')
  })
})

import { afterEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { gunzipSync, strFromU8 } from 'fflate'
import { normPoe2TradeWeb, setPoe2TradeWeb, tradeWebBase, tradeWebUrl } from '@exile-appraiser/core/realm'

/** 2026-12-15 使用者要求:PoE2 國際服網頁的兩個網域做成設定(預設 pathofexile2.com);查詢 API 不受影響 */
const req = { query: { status: { option: 'online' }, type: 'Ring' } }
afterEach(() => { setPoe2TradeWeb(undefined) })

describe('PoE2 交易站網頁網域', () => {
  it('預設 / 壞值 = pathofexile2.com,查詢放進搜尋 id', () => {
    for (const v of [undefined, 'xx', 'pathofexile2']) {
      setPoe2TradeWeb(v)
      const url = tradeWebUrl('intl', 'poe2', 'search', 'Standard', req)
      expect(url.startsWith('https://pathofexile2.com/trade/search/poe2/Standard/')).toBe(true)
      const id = url.split('/').pop()!.replace(/-/g, '+').replace(/_/g, '/')
      expect(JSON.parse(strFromU8(gunzipSync(Uint8Array.from(atob(id), c => c.charCodeAt(0)))))).toEqual(req.query)
    }
    expect(normPoe2TradeWeb(null)).toBe('pathofexile2')
  })

  it('選 www.pathofexile.com:舊網址 + ?q=;搜尋 id、交換頁同樣換網域', () => {
    setPoe2TradeWeb('pathofexile')
    expect(tradeWebUrl('intl', 'poe2', 'search', 'Standard', req))
      .toBe(`https://www.pathofexile.com/trade2/search/poe2/Standard?q=${encodeURIComponent(JSON.stringify(req))}`)
    expect(tradeWebUrl('intl', 'poe2', 'search', 'Standard', req, 'ABC')).toBe('https://www.pathofexile.com/trade2/search/poe2/Standard/ABC')
    expect(tradeWebBase('intl', 'poe2', 'exchange', 'Standard')).toBe('https://www.pathofexile.com/trade2/exchange/poe2/Standard')
  })

  it('台服、PoE1 不受設定影響', () => {
    for (const v of ['pathofexile2', 'pathofexile']) {
      setPoe2TradeWeb(v)
      expect(tradeWebBase('tw', 'poe2', 'search', 'L')).toBe('https://pathofexile.tw/trade2/search/poe2/L')
      expect(tradeWebBase('intl', 'poe1', 'search', 'L')).toBe('https://www.pathofexile.com/trade/search/L')
    }
  })

  it('設定接線:Config 讀寫、main.ts 套用、設定頁只在 PoE2 國際服顯示、字串三語', () => {
    const r = (p: string) => fs.readFileSync(path.join(__dirname, '../../renderer', p), 'utf8')
    expect(r('src/web/Config.ts')).toContain('config.poe2TradeWeb = normPoe2TradeWeb(loaded.poe2TradeWeb)')
    expect(r('src/web/Config.ts')).toContain('poe2TradeWeb: config.poe2TradeWeb,')
    expect(r('src/main.ts')).toMatch(/watch\(\(\) => AppConfig\(\)\.poe2TradeWeb, \(v\) => \{ setPoe2TradeWeb\(v\) \}, \{ immediate: true \}\)/)
    expect(r('src/web/settings/tabs/PriceCheck.vue')).toContain("config.game === 'poe2' && config.realm === 'intl'")
    for (const lang of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const ppz = JSON.parse(r(`src/i18n/${lang}.json`)).ppz
      for (const k of ['poe2_trade_web', 'poe2_trade_web_note', 'poe2_trade_web_default']) expect(typeof ppz[k], `${lang} ${k}`).toBe('string')
    }
  })
})

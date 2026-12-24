/** 任何查價都不查「以物易物」(2026-12-24 使用者裁定):整個程式的原始碼不准再出現交易站 /exchange 的網址。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../..')
const DIRS = ['core/src', 'poe1/src', 'poe2/src', 'regex/src', 'renderer/src', 'main/src']
// `/exchange/` 緊接聯盟、或 trade / trade2 底下的 exchange;官方通貨交易所(currency-exchange)與 poe.ninja 的 exchange 端點不算
const BARTER = /\/trade2?\/exchange\b|(?<!currency-)(?<!\/economy)\/exchange\/(?!current)|trade-exchange-request-limit/

function sources (dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? sources(p) : /\.(ts|vue|mts|js)$/.test(e.name) ? [p] : []
  })
}
/** 去掉註解再比:說明文字可以提到以物易物 */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

it('原始碼沒有交易站以物易物的端點或網頁', () => {
  const files = DIRS.flatMap(d => sources(path.join(ROOT, d)))
  expect(files.length).toBeGreaterThan(300)
  expect(files.filter(f => BARTER.test(code(fs.readFileSync(f, 'utf8')))).map(f => path.relative(ROOT, f))).toEqual([])
})

it('守門比對抓得到改版前的寫法、放過官方通貨交易所與 poe.ninja', () => {
  for (const s of ['`${apiBase(ctx.realm)}/api/trade/exchange/${encodeURIComponent(leagueId)}`', '`${tradeApiBase(ctx.realm, "poe2")}/exchange/${encodeURIComponent(leagueId)}`', '`https://${host}/trade/exchange/${league}?q=`']) {
    expect(BARTER.test(s), s).toBe(true)
  }
  for (const s of ['`https://web.poecdn.com/api/currency-exchange/poe2/${hour}`', "'/poe2/api/economy/exchange/current/overview'", "from '@exile-appraiser/core/exchange'", "'../../core/src/exchange'"]) {
    expect(BARTER.test(s), s).toBe(false)
  }
})

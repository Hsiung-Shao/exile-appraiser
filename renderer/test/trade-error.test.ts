/**
 * 查價失敗原因分類(2026-12-19,GitHub issue #159 #166–#170)。輸入一律由真的產生點產生(429 包裝、HTML 回應),
 * 產生點改了文字而分類沒跟上 = 這裡紅。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { rateLimitMessage, tradeListError } from '@exile-appraiser/core/http'
import { toResponse } from '../src/web/background/host-fetch'
import { classifyTradeError } from '../src/web/trade-error'

const ROOT = path.resolve(__dirname, '../..')
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const jsonError = async (status: number, body: string) =>
  await toResponse({ status, statusText: '', headers: [], body }).json().then(() => '', (e: Error) => e.message)

describe('classifyTradeError', () => {
  it('限流:本機排隊、交易站 429(等多久、幾點解除)、交易站原文', () => {
    expect(classifyTradeError('Retry after 4 seconds')).toEqual({ kind: 'rate_limit', seconds: 4 })
    const now = new Date(2026, 11, 16, 9, 55)
    expect(classifyTradeError(rateLimitMessage(45, now))).toEqual({ kind: 'rate_limit', seconds: 45, until: '09:55' })
    expect(classifyTradeError(rateLimitMessage(90, now))).toEqual({ kind: 'rate_limit', seconds: 90, until: '09:56' })
    expect(classifyTradeError(rateLimitMessage(600, now))).toEqual({ kind: 'rate_limit', seconds: 600, until: '10:05' })
    expect(classifyTradeError('Rate limit exceeded; You are requesting this resource too frequently. Please try again later.')).toEqual({ kind: 'rate_limit' })
  })

  it('Cloudflare 驗證頁 / 403 網頁 → cloudflare;502 網頁(頁面上也有 cloudflare 字樣)、空的 5xx → service_down', async () => {
    expect(classifyTradeError(await jsonError(403, '<!DOCTYPE html><title>Just a moment...</title>'))).toEqual({ kind: 'cloudflare', status: 403 })
    expect(classifyTradeError(await jsonError(503, '<html><script src="/cdn-cgi/challenge-platform/x.js">'))).toEqual({ kind: 'cloudflare', status: 503 })
    expect(classifyTradeError(await jsonError(403, '<html>Forbidden</html>'))).toEqual({ kind: 'cloudflare', status: 403 })
    expect(classifyTradeError(await jsonError(502, '<html><center>cloudflare</center></html>'))).toEqual({ kind: 'service_down', status: 502 })
    expect(classifyTradeError(await jsonError(403, 'error code: 1020'))).toEqual({ kind: 'cloudflare', status: 403 })
    expect(classifyTradeError(await jsonError(503, '{"error":{"code":4,"message":"Service Temporarily Unavailable"}}'))).toEqual({ kind: 'service_down', status: 503 })
    expect(classifyTradeError(await jsonError(504, ''))).toEqual({ kind: 'service_down', status: 504 })
    expect(classifyTradeError(tradeListError('search', 503, {})!.message)).toEqual({ kind: 'service_down', status: 503 })
  })

  it('未登入的查詢上限(2026-12-30 實際回應)→ login;沒有提到登入的 too complex 也是(2026-12-31 使用者裁定)', () => {
    expect(classifyTradeError('Query is too complex. Please reduce the amount of filters used.\nLogging in will increase this limit.')).toEqual({ kind: 'login' })
    expect(classifyTradeError('Query is too complex. Please reduce the amount of filters used.')).toEqual({ kind: 'login' })
  })

  it('網路不通 / 逾時 → network(含 Electron IPC 包的前綴)', () => {
    expect(classifyTradeError("Error invoking remote method 'http-fetch': Error: net::ERR_INTERNET_DISCONNECTED")).toEqual({ kind: 'network' })
    expect(classifyTradeError("Error invoking remote method 'http-fetch': Error: request timed out after 30000 ms: www.pathofexile.com/api/trade2/x")).toEqual({ kind: 'network' })
  })

  it('代理 / 傳輸中斷也算網路問題', () => {
    for (const e of ['SOCKS_CONNECTION_FAILED', 'SOCKET_NOT_CONNECTED', 'INCOMPLETE_CHUNKED_ENCODING', 'CONTENT_LENGTH_MISMATCH']) expect(classifyTradeError(`Error: net::ERR_${e}`), e).toEqual({ kind: 'network' })
  })

  it('可能是程式問題的照舊可回報', async () => {
    // 500 的 JSON 不改寫(可能是查詢觸發的)
    expect(await toResponse({ status: 500, statusText: '', headers: [], body: '{"error":{"message":"Internal error"}}' }).json()).toEqual({ error: { message: 'Internal error' } })
    for (const e of ['Internal error', 'Unknown stat provided: skill.x', "Cannot read properties of undefined (reading 'length')", 'refused host: example.com',
      tradeListError('search', 200, {})!.message, await jsonError(404, '<html></html>'), await jsonError(200, '<html></html>'),
      await jsonError(404, '<html><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js">'), '', null]) {
      expect([e, classifyTradeError(e)]).toEqual([e, null])
    }
  })
})

describe('接線與字串', () => {
  it('兩代 TradeListing 都用 TradeErrorText', () => {
    for (const g of ['poe1', 'poe2']) {
      const s = read(`${g}/src/web/price-check/trade/TradeListing.vue`)
      expect(s).toMatch(/<trade-error-text (?:v-else )?:error="error" \/>/)
      expect(s.match(/TradeErrorText\b/g)!.length, g).toBeGreaterThanOrEqual(3)
    }
  })

  it('三語字串齊全;Cloudflare 說明裡的設定名稱 = 實際畫面上的名稱', () => {
    for (const lang of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const ppz = JSON.parse(read(`renderer/src/i18n/${lang}.json`)).ppz
      const e = ppz.trade_error
      for (const k of ['rate_limit', 'login', 'cloudflare', 'service_down', 'network']) for (const p of ['title', 'body']) expect(e[k][p], `${lang} ${k}.${p}`).toBeTruthy()
      expect(e.login.body).toContain(e.login.open)
      expect(e.rate_limit.body_wait).toContain('{wait}')
      expect(e.rate_limit.body_until).toContain('{until}')
      for (const name of [ppz.tab_game, ppz.trade_captcha, ppz.trade_captcha_open]) expect(e.cloudflare.body).toContain(name)
      expect(JSON.stringify(e)).not.toMatch(/[|@$]/)
    }
  })
})

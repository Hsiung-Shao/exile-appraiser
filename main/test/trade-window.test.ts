/** 登入交易站的視窗一片白(issue #248):判斷空白、先重載一次、再說明;不開真的視窗。 */
import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: class {} }))
import { BLANK_SETTLE_MS, BLANK_WAIT_MS, blankAction, problemPage, type PageState } from '../src/trade-window'

const S: PageState = { blank: true, loading: false, failed: 1, sinceNavMs: 6000, sinceIdleMs: BLANK_SETTLE_MS, reloaded: false }

it('有內容就不動;還在載入先等;載完仍空白 → 重載一次 → 說明', () => {
  expect(blankAction({ ...S, blank: false })).toBe('ok')
  expect(blankAction({ ...S, loading: true })).toBe('wait')
  expect(blankAction({ ...S, sinceIdleMs: BLANK_SETTLE_MS - 1 })).toBe('wait')
  expect(blankAction(S)).toBe('reload')
  expect(blankAction({ ...S, reloaded: true })).toBe('explain')
})

it('一直載不完也不會永遠白著', () => {
  expect(blankAction({ ...S, loading: true, sinceNavMs: BLANK_WAIT_MS })).toBe('reload')
})

it('說明頁:中英文、列出主機、重新載入回原網址、網址裡的字元不會變成標籤', () => {
  const url = 'https://www.pathofexile.com/trade2?a="><script>x</script>'
  const page = (lang: 'en' | 'cmn-Hant', hosts: string[]) => decodeURIComponent(problemPage(lang, url, hosts, 'net::ERR_FAILED').split(',').slice(1).join(','))
  const zh = page('cmn-Hant', ['web.poecdn.com'])
  expect(zh).toContain('<code>web.poecdn.com</code>')
  expect(zh).toContain('重新載入')
  expect(zh).not.toContain('<script')
  expect(page('en', [])).toContain('<code>www.pathofexile.com</code>')
})

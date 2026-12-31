/**
 * 就地回報(2026-10-08):未解析詞綴旁的「回報這條」、清單上方的物品層級提示、查價錯誤框的「回報問題」。
 * 兩代 UnknownModifier 真掛載:有 provide(REPORT_INLINE_KEY) 才畫按鈕,點了帶詞綴原文;沒有注入時不畫。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, provide, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import Poe1UnknownModifier from '@poe1/filters/UnknownModifier.vue'
import Poe2UnknownModifier from '../../poe2/src/web/price-check/filters/UnknownModifier.vue'
import ReportInline from '../src/web/ui/ReportInline.vue'
import TradeErrorText from '../src/web/ui/TradeErrorText.vue'
import { REALMS, TRADE_PATHS } from '@exile-appraiser/core/realm'
import { AppConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { tooComplexShown } from '../src/web/trade-error'
import { REPORT_INLINE_KEY, type InlineReporter } from '../src/web/report-inline'
import { mount, text, findAll, byAttr, type MiniNode } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')

function i18nPlugin () {
  const load = (lang: string) => ({
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `data/poe2/${lang}/app_i18n.json`), 'utf8')),
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8'))
  })
  return createI18n({
    legacy: false,
    locale: 'cmn-Hant',
    fallbackLocale: 'en',
    missingWarn: false,
    fallbackWarn: false,
    messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') }
  })
}

const MOD = '增加 22% 天賦樹插槽內的已汙染魔法珠寶效果'
const stat = { text: MOD, type: 'explicit' }

function render (child: () => unknown, reporter: InlineReporter | null) {
  const errors: unknown[] = []
  const warnings: string[] = []
  const Root = defineComponent({
    setup () {
      if (reporter) provide(REPORT_INLINE_KEY, reporter)
      return child
    }
  })
  const { container, app } = mount(Root, [i18nPlugin()], (a) => {
    a.config.errorHandler = (err) => { errors.push(err) }
    a.config.warnHandler = (msg) => { warnings.push(msg) }
  })
  return { container, app, errors, warnings }
}

function click (n: MiniNode) {
  const fn = n.attrs.onClick as ((e: unknown) => void) | undefined
  expect(typeof fn).toBe('function')
  fn!({ preventDefault () {} })
}

const byAction = (c: MiniNode, a: string) => findAll(c, byAttr('data-action', a))

describe('未解析詞綴旁的回報', () => {
  for (const [name, comp, extra] of [
    ['PoE1', Poe1UnknownModifier, {}],
    ['PoE2', Poe2UnknownModifier, { itemText: 'raw' }]
  ] as const) {
    it(`${name}:有注入 → 「回報這條」,點了帶詞綴原文`, async () => {
      const calls: Array<[string, string | undefined]> = []
      const { container, errors, warnings, app } = render(() => h(comp as never, { stat, ...extra }), { report: (k, d) => { calls.push([k, d]) } })
      await nextTick()
      expect(errors).toEqual([])
      expect(warnings).toEqual([])
      const btn = byAction(container, 'report-unknown-mod')
      expect(btn.length).toBe(1)
      expect(text(btn[0])).toContain('回報這條')
      click(btn[0])
      expect(calls).toEqual([['mod', MOD]])
      app.unmount()
    })

    it(`${name}:沒有注入 → 不畫按鈕(CLI / 其他宿主)`, async () => {
      const { container, errors, app } = render(() => h(comp as never, { stat, ...extra }), null)
      await nextTick()
      expect(errors).toEqual([])
      expect(byAction(container, 'report-unknown-mod')).toEqual([])
      expect(text(container)).toContain('天賦樹插槽')
      app.unmount()
    })
  }
})

describe('物品層級提示與查價錯誤', () => {
  it('summary:顯示條數,點「回報問題」= 整件物品', async () => {
    const calls: Array<[string, string | undefined]> = []
    const { container, errors, app } = render(() => h(ReportInline, { mode: 'summary', count: 2 }), { report: (k, d) => { calls.push([k, d]) } })
    await nextTick()
    expect(errors).toEqual([])
    const box = findAll(container, byAttr('data-report', 'summary'))
    expect(box.length).toBe(1)
    expect(text(box[0])).toContain('2 條詞綴無法辨識')
    click(byAction(container, 'report-unknown-all')[0])
    expect(calls).toEqual([['item', undefined]])
    app.unmount()
  })

  it('trade:錯誤框的「回報問題」帶錯誤訊息', async () => {
    const calls: Array<[string, string | undefined]> = []
    const { container, app } = render(() => h(ReportInline, { mode: 'trade', detail: 'Unknown stat provided: skill.x' }), { report: (k, d) => { calls.push([k, d]) } })
    await nextTick()
    click(byAction(container, 'report-trade-error')[0])
    expect(calls).toEqual([['trade', 'Unknown stat provided: skill.x']])
    app.unmount()
  })

  it('限流 / 交易站故障不是程式問題 → 不畫回報鈕,錯誤框改用中文說明;其他錯誤照舊顯示原文', async () => {
    const show = async (error: string) => {
      const { container, errors, warnings, app } = render(() => [h(TradeErrorText, { error }), h(ReportInline, { mode: 'trade', detail: error })], { report: () => {} })
      await nextTick()
      expect(errors).toEqual([])
      expect(warnings).toEqual([])
      const out = { text: text(container), buttons: byAction(container, 'report-trade-error').length }
      app.unmount()
      return out
    }
    const queue = await show('Retry after 4 seconds')
    expect(queue.buttons).toBe(0)
    expect(queue.text).toContain('交易站限流中')
    expect(queue.text).toContain('約 4 秒後再按「重試」')
    expect(queue.text).not.toContain('Retry after')
    const down = await show('交易站回傳網頁而不是資料(HTTP 502),可能正在維護或被 Cloudflare 擋下,請稍後再試 / The trade site …')
    expect(down.buttons).toBe(0)
    expect(down.text).toContain('交易站故障或維護中')
    expect(down.text).toContain('HTTP 502')
    const other = await show('Unknown stat provided: skill.x')
    expect(other).toEqual({ text: expect.stringContaining('Error: Unknown stat provided: skill.x'), buttons: 1 })
  })

  it('未登入的查詢上限(2026-12-30)→ 說明要登入、按鈕直接開驗證視窗、不畫回報鈕;Cloudflare 也有按鈕,限流沒有', async () => {
    const open = vi.spyOn(Host, 'openCaptcha').mockResolvedValue()
    const show = async (error: string) => {
      const r = render(() => [h(TradeErrorText, { error }), h(ReportInline, { mode: 'trade', detail: error })], { report: () => {} })
      await nextTick()
      expect([r.errors, r.warnings]).toEqual([[], []])
      return r
    }
    const login = await show('Query is too complex. Please reduce the amount of filters used.\nLogging in will increase this limit.')
    expect(text(login.container)).toContain('登入 PoE 帳號')
    expect(byAction(login.container, 'report-trade-error')).toHaveLength(0)
    const button = byAction(login.container, 'trade-check')
    expect(text(button[0])).toBe('登入交易站')
    const { realm, game } = AppConfig()
    click(button[0])
    expect(open.mock.calls).toEqual([[`https://${REALMS[realm].host}${TRADE_PATHS[game].web}`]])
    login.app.unmount()
    const cf = await show('交易站要求 Cloudflare 驗證(HTTP 403)')
    expect(text(byAction(cf.container, 'trade-check')[0])).toBe('開啟驗證視窗')
    cf.app.unmount()
    const queue = await show('Retry after 4 seconds')
    expect(byAction(queue.container, 'trade-check')).toHaveLength(0)
    queue.app.unmount()
    open.mockRestore()
  })

  // 失敗代表:玩家遇到查詢上限時,面板最下方還看得到「回報這件」,又會回報一次(#238–#285)
  it('查詢上限的錯誤框在畫面上時藏起最下方的回報按鈕;換成別的錯誤或關掉就恢復', async () => {
    const error = ref('Query is too complex. Please reduce the amount of filters used.')
    const { app } = render(() => h(TradeErrorText, { error: error.value }), null)
    expect(tooComplexShown.value).toBe(true)
    error.value = 'Unknown stat provided: skill.x'
    await nextTick()
    expect(tooComplexShown.value).toBe(false)
    error.value = 'Query is too complex.'
    await nextTick()
    expect(tooComplexShown.value).toBe(true)
    app.unmount()
    expect(tooComplexShown.value).toBe(false)
    const footer = /<template v-if="([^"]+)">\s*<button[^>]*data-action="report-item"[^]*?data-action="report-copy"/.exec(fs.readFileSync(path.join(ROOT, 'renderer/src/web/App.vue'), 'utf8'))
    expect(footer?.[1]).toBe('parsed?.isOk() && !tooComplexShown')
  })

  it('沒有注入 → summary / trade 都不畫', async () => {
    for (const mode of ['summary', 'trade'] as const) {
      const { container, app } = render(() => h(ReportInline, { mode, count: 1, detail: 'x' }), null)
      await nextTick()
      expect(text(container)).toBe('')
      app.unmount()
    }
  })
})

/** 設定 › 自動辨識:缺 OCR 語言包時顯示對應語言的安裝步驟(真掛載,假 host)。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import OcrSharedSection from '../src/web/settings/OcrSharedSection.vue'
import { mount, text, findAll, byAttr } from './mini-dom'

const load = (lang: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, `../src/i18n/${lang}.json`), 'utf8'))
const settle = async () => { for (let i = 0; i < 4; i++) { await nextTick(); await new Promise(r => setTimeout(r, 5)) } }

async function show (avail: object, locale = 'cmn-Hant') {
  vi.spyOn(Host, 'isElectron', 'get').mockReturnValue(true)
  vi.spyOn(Host, 'isPreview', 'get').mockReturnValue(false)
  vi.spyOn(Host, 'ocrRevealAvailable').mockResolvedValue(avail as never)
  const i18n = createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant'), 'cmn-Hans': load('cmn-Hans') } })
  const { container } = mount(defineComponent({ setup: () => () => h(OcrSharedSection) }), [i18n])
  await settle()
  return container
}

beforeAll(async () => { await initConfig(); AppConfig().game = 'poe2' })
afterEach(() => { vi.restoreAllMocks(); AppConfig().game = 'poe2' })

it('缺繁中(用戶回報:只裝 en-GB)→ 直接展開繁中的步驟與指令', async () => {
  const c = await show({ ok: false, error: 'lang-missing', lang: 'zh-Hant-TW', langs: ['en-GB'] })
  const guide = findAll(c, byAttr('data-setting', 'ocr-install'))
  expect(guide).toHaveLength(1)
  expect(text(guide[0])).toContain('中文(台灣)')
  expect(text(guide[0])).toContain('Language.OCR~~~zh-TW~0.0.1.0')
  // 遊戲其實是英文 → 換辨識語言就好,不必安裝
  expect(text(guide[0])).toContain('改成 English')
  expect(findAll(c, byAttr('data-setting', 'ocr-install-more'))).toHaveLength(0)
  expect(text(findAll(c, byAttr('data-setting', 'ocr-status'))[0])).toContain('en-GB')
})

it('缺英文 → 英文的步驟與指令;三種介面語言都沒有漏翻的鍵', async () => {
  for (const locale of ['cmn-Hant', 'cmn-Hans', 'en']) {
    const c = await show({ ok: false, error: 'lang-missing', lang: 'en-US', langs: [] }, locale)
    const s = text(findAll(c, byAttr('data-setting', 'ocr-install'))[0])
    expect(s, locale).toContain('Language.OCR~~~en-US~0.0.1.0')
    expect(s, locale).not.toContain('ppz.')
  }
})

it('一鍵安裝:按否 → 說明原因可再試;裝好 → 自動重新檢查並收起', async () => {
  vi.spyOn(Host, 'canInstallOcrPack', 'get').mockReturnValue(true)
  const install = vi.spyOn(Host, 'ocrInstallPack').mockResolvedValueOnce({ kind: 'cancelled' }).mockResolvedValueOnce({ kind: 'failed', code: '0x800f0954' }).mockResolvedValueOnce({ kind: 'done' })
  const c = await show({ ok: false, error: 'lang-missing', lang: 'zh-Hant-TW', langs: ['en-GB'] })
  const press = async () => { (findAll(c, byAttr('data-action', 'ocr-install'))[0].attrs.onClick as () => void)(); await settle() }
  const msg = () => text(findAll(c, byAttr('data-setting', 'ocr-install-result'))[0])
  await press()
  expect(msg()).toContain('系統管理員權限')
  await press()
  expect(msg()).toContain('0x800f0954')
  vi.spyOn(Host, 'ocrRevealAvailable').mockResolvedValue({ ok: true, lang: 'zh-Hant-TW', langs: ['zh-Hant-TW'] })
  await press()
  expect(install).toHaveBeenCalledTimes(3)
  expect(findAll(c, byAttr('data-action', 'ocr-install'))).toHaveLength(0)
  expect(text(findAll(c, byAttr('data-setting', 'ocr-status'))[0])).toContain('可用')
})

it('PoE1 倉庫價格不用語言包 → 不叫使用者安裝', async () => {
  AppConfig().game = 'poe1'
  const c = await show({ ok: false, error: 'lang-missing', lang: 'zh-Hant-TW', langs: [] })
  expect(findAll(c, byAttr('data-setting', 'ocr-install'))).toHaveLength(0)
})

it('已安裝 → 不直接展開', async () => {
  const c = await show({ ok: true, lang: 'zh-Hant-TW', langs: ['zh-Hant-TW'] })
  const open = findAll(c, byAttr('data-setting', 'ocr-install')).length
  expect(open).toBe(findAll(c, byAttr('data-setting', 'ocr-install-more')).length)
})

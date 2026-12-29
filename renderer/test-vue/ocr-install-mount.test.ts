/** 設定 › 自動辨識:缺 OCR 語言包時一鍵安裝對應的語言(真掛載,假 host)。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import OcrSharedSection from '../src/web/settings/OcrSharedSection.vue'
import OcrScanSection from '../src/web/settings/OcrScanSection.vue'
import { ocrUnavailable } from '../src/web/settings/ocr-pack-state'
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

it('缺繁中(用戶回報:只裝 en-GB)→ 只有一鍵安裝與一句說明,沒有手動步驟', async () => {
  vi.spyOn(Host, 'canInstallOcrPack', 'get').mockReturnValue(true)
  const c = await show({ ok: false, error: 'lang-missing', lang: 'zh-Hant-TW', langs: ['en-GB'] })
  const row = findAll(c, byAttr('data-setting', 'ocr-install'))
  expect(row).toHaveLength(1)
  expect(text(row[0])).toBe('一鍵安裝繁體中文語言包 Windows 會請你確認權限,按「是」即可。')
  expect(text(findAll(c, byAttr('data-setting', 'ocr-status'))[0])).toContain('en-GB')
})

it('缺英文 → 裝英文;三種介面語言都沒有漏翻的鍵', async () => {
  vi.spyOn(Host, 'canInstallOcrPack', 'get').mockReturnValue(true)
  for (const locale of ['cmn-Hant', 'cmn-Hans', 'en']) {
    const c = await show({ ok: false, error: 'lang-missing', lang: 'en-US', langs: [] }, locale)
    const s = text(findAll(c, byAttr('data-setting', 'ocr-install'))[0])
    expect(s, locale).toContain('English')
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
  expect(msg()).toContain('沒有取得權限')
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

it('已安裝 → 什麼都不多顯示', async () => {
  const c = await show({ ok: true, lang: 'zh-Hant-TW', langs: ['zh-Hant-TW'] })
  expect(findAll(c, byAttr('data-setting', 'ocr-install'))).toHaveLength(0)
})

// 2026-12-27 使用者回報截圖:缺語言包時兩張辨識卡片仍是綠色「尋找中」,看起來像正常運作
it('缺語言包 → 褻瀆與符文卡片顯示「缺少語言包」;裝好後恢復「尋找中」', async () => {
  const searching = { active: true, reason: null, panel: 'searching', mode: 'auto', ocrRuns: 0, skippedUnchanged: 0 }
  vi.spyOn(Host, 'revealStats').mockResolvedValue(searching as never)
  vi.spyOn(Host, 'runeshapeStats').mockResolvedValue(searching as never)
  const cards = async (avail: object) => {
    const c = await show(avail)
    const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', messages: { 'cmn-Hant': load('cmn-Hant') } })
    const { container } = mount(defineComponent({ setup: () => () => [h(OcrScanSection, { kind: 'reveal' }), h(OcrScanSection, { kind: 'runeshape' })] }), [i18n])
    await settle()
    expect(c).toBeTruthy()
    return ['reveal-scan-status', 'runeshape-panel-status'].map(k => findAll(container, byAttr('data-setting', k))[0].attrs['data-status'])
  }
  AppConfig().revealAutoEnabled = true
  AppConfig().runeshapeEnabled = true
  expect(await cards({ ok: false, error: 'lang-missing', lang: 'zh-Hant-TW', langs: [] })).toEqual(['lang-missing', 'lang-missing'])
  expect(await cards({ ok: true, lang: 'zh-Hant-TW', langs: ['zh-Hant-TW'] })).not.toContain('lang-missing')
})

// 2026-12-27 使用者要求:程式抓不到語言包時可以自己選資料夾
it('一種語言都偵測不到 → 可以選語言包資料夾;選錯有說明、取消不變、選對就收起', async () => {
  vi.spyOn(Host, 'canInstallOcrPack', 'get').mockReturnValue(true)
  const pick = vi.spyOn(Host, 'ocrPickFolder').mockResolvedValueOnce({ kind: 'not-found' }).mockResolvedValueOnce(null).mockResolvedValueOnce({ kind: 'done' })
  const c = await show({ ok: false, error: 'lang-missing', lang: 'zh-Hant-TW', langs: [] })
  const press = async () => { (findAll(c, byAttr('data-action', 'ocr-pick-folder'))[0].attrs.onClick as () => void)(); await settle() }
  const msg = () => text(findAll(c, byAttr('data-setting', 'ocr-install-result'))[0])
  expect(msg()).toContain('請選它所在的資料夾')
  await press()
  expect(msg()).toContain('沒有需要的語言包')
  await press()
  expect(msg()).toContain('沒有需要的語言包')
  vi.spyOn(Host, 'ocrRevealAvailable').mockResolvedValue({ ok: true, lang: 'zh-Hant-TW', langs: ['zh-Hant-TW'] })
  await press()
  expect(pick).toHaveBeenCalledTimes(3)
  expect(findAll(c, byAttr('data-action', 'ocr-pick-folder'))).toHaveLength(0)
})

it('只是缺這個語言(偵測得到別的)→ 先不出現選資料夾;安裝失敗後才出現', async () => {
  vi.spyOn(Host, 'canInstallOcrPack', 'get').mockReturnValue(true)
  vi.spyOn(Host, 'ocrInstallPack').mockResolvedValue({ kind: 'missing' })
  const c = await show({ ok: false, error: 'lang-missing', lang: 'zh-Hant-TW', langs: ['en-GB'] })
  expect(findAll(c, byAttr('data-action', 'ocr-pick-folder'))).toHaveLength(0)
  ;(findAll(c, byAttr('data-action', 'ocr-install'))[0].attrs.onClick as () => void)()
  await settle()
  expect(findAll(c, byAttr('data-action', 'ocr-pick-folder'))).toHaveLength(1)
})

it('PowerShell 被擋(使用者截圖 spawn EPERM)→ 說明是誰擋的、不叫人裝語言包;辨識卡片不顯示「尋找中」', async () => {
  AppConfig().revealAutoEnabled = true
  for (const locale of ['cmn-Hant', 'cmn-Hans', 'en']) {
    const c = await show({ ok: false, error: 'spawn-failed', lang: 'zh-Hant-TW', message: 'spawn EPERM', reason: 'ps-blocked' }, locale)
    const s = text(findAll(c, byAttr('data-setting', 'ocr-status'))[0])
    expect(s).toContain('PowerShell')
    expect(s).not.toMatch(/EPERM|ppz\./)
    expect(findAll(c, byAttr('data-setting', 'ocr-install'))).toHaveLength(0)
  }
  expect(ocrUnavailable.value).toBe(true)
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', messages: { 'cmn-Hant': load('cmn-Hant') } })
  const { container } = mount(defineComponent({ setup: () => () => h(OcrScanSection, { kind: 'reveal' }) }), [i18n])
  await settle()
  expect(text(container)).toContain('OCR 無法使用')
  expect(text(container)).not.toContain('尋找中')
  await show({ ok: true, lang: 'zh-Hant-TW', langs: ['zh-Hant-TW'] })
  expect(ocrUnavailable.value).toBe(false)
})

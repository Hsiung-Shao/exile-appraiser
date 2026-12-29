/** 設定 › 自動辨識:內建辨識起不來時的說明(真掛載,假 host)。 */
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

it('內建模型起不來 → 三種語言都說明是檔案被防毒擋住;辨識卡片不顯示「尋找中」', async () => {
  AppConfig().revealAutoEnabled = true
  for (const locale of ['cmn-Hant', 'cmn-Hans', 'en']) {
    const c = await show({ ok: false, error: 'spawn-failed', lang: 'zh-Hant-TW', message: 'ENOENT rec.onnx', reason: 'model-load' }, locale)
    const s = text(findAll(c, byAttr('data-setting', 'ocr-status'))[0])
    expect(s).toMatch(/防毒|杀毒|antivirus/)
    expect(s).not.toMatch(/ENOENT|ppz\.|PowerShell|語言包/)
  }
  expect(ocrUnavailable.value).toBe(true)
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', messages: { 'cmn-Hant': load('cmn-Hant') } })
  const { container } = mount(defineComponent({ setup: () => () => h(OcrScanSection, { kind: 'reveal' }) }), [i18n])
  await settle()
  expect(text(container)).toContain('OCR 無法使用')
  expect(text(container)).not.toContain('尋找中')
  const ok = await show({ ok: true, lang: 'zh-Hant-TW', langs: ['zh-Hant-TW'] })
  expect(text(findAll(ok, byAttr('data-setting', 'ocr-status'))[0])).toContain('可用')
  expect(ocrUnavailable.value).toBe(false)
})

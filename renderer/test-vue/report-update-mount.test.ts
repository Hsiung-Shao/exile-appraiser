/** 回報前發現不是最新版 → 「請先更新」對話框,不開 GitHub;更新失敗才能仍要回報(真掛載,假 host)。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import type { UpdaterInfo } from '@ipc/types'
import { initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { reportIssue, copyIssueReport } from '../src/web/report'
import { reportGate } from '../src/web/report-gate'
import ReportUpdateDialog from '../src/web/ui/ReportUpdateDialog.vue'
import { mount, text, findAll, byAttr } from './mini-dom'

const load = (l: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, `../src/i18n/${l}.json`), 'utf8'))
let push: (i: UpdaterInfo) => void = () => {}
let open: ReturnType<typeof vi.spyOn>
const info = (p: Partial<UpdaterInfo>): UpdaterInfo => ({ state: 'available', reason: 'unsigned-build', currentVersion: '0.9.3', version: '0.9.6', ...p })

beforeAll(async () => { await initConfig() })
beforeEach(() => {
  vi.spyOn(Host, 'onUpdaterState').mockImplementation((cb) => { push = cb; return () => {} })
  open = vi.spyOn(Host, 'openExternal').mockResolvedValue(undefined as never)
})
afterEach(() => { vi.restoreAllMocks(); reportGate.value = null })

function dialog (locale = 'cmn-Hant') {
  const i18n = createI18n({ legacy: false, locale, messages: { 'cmn-Hant': load('cmn-Hant'), 'cmn-Hans': load('cmn-Hans'), en: load('en') } })
  const { container } = mount(defineComponent({ setup: () => () => h(ReportUpdateDialog) }), [i18n])
  const has = (a: string) => findAll(container, byAttr('data-action', a))
  return { container, has, click: async (a: string) => { (has(a)[0].attrs.onClick as () => void)(); await nextTick() } }
}

it('舊版按回報 / 複製報告 → 不開 GitHub,顯示目前版本與最新版;下載完成後換成重啟更新', async () => {
  vi.spyOn(Host, 'getUpdaterInfo').mockResolvedValue(info({ state: 'downloading' }))
  const d = dialog()
  await copyIssueReport({ clipboard: 'x' })
  expect(reportGate.value).not.toBeNull()
  await reportIssue({ clipboard: 'x' })
  await nextTick()
  expect(open).not.toHaveBeenCalled()
  expect(text(d.container)).toContain('v0.9.3')
  expect(text(d.container)).toContain('v0.9.6')
  expect(d.has('report-anyway')).toHaveLength(0)
  push(info({ state: 'downloaded' }))
  await nextTick()
  const install = vi.spyOn(Host, 'installUpdate').mockResolvedValue()
  await d.click('report-update-install')
  expect(install).toHaveBeenCalledTimes(1)
})

it('免安裝版 → 前往下載頁', async () => {
  vi.spyOn(Host, 'getUpdaterInfo').mockResolvedValue(info({ reason: 'not-supported', releaseNotesUrl: 'https://github.com/x/releases/tag/v0.9.6' }))
  const d = dialog()
  await reportIssue({})
  await nextTick()
  await d.click('report-update-page')
  expect(open).toHaveBeenCalledWith('https://github.com/x/releases/tag/v0.9.6')
  expect(reportGate.value).toBeNull()
})

it('更新失敗 → 可以仍要回報,報告註明是舊版', async () => {
  vi.spyOn(Host, 'getUpdaterInfo').mockResolvedValue(info({ state: 'error', errorKind: 'network', error: 'net::ERR' }))
  const d = dialog()
  await reportIssue({})
  await nextTick()
  await d.click('report-anyway')
  await vi.waitFor(() => { expect(open).toHaveBeenCalledTimes(1) })
  expect(decodeURIComponent(String(open.mock.calls[0][0]))).toContain('OUTDATED')
})

it('已是最新版 → 照舊直接開回報頁;三種介面語言都沒有漏翻', async () => {
  vi.spyOn(Host, 'getUpdaterInfo').mockResolvedValue(info({ state: 'not-available', version: undefined, checkedAt: Date.now() }))
  await reportIssue({})
  expect(reportGate.value).toBeNull()
  expect(open).toHaveBeenCalledTimes(1)
  for (const l of ['cmn-Hant', 'cmn-Hans', 'en']) {
    reportGate.value = { info: info({ state: 'error', error: 'x' }), anyway: () => {} }
    const d = dialog(l)
    await nextTick()
    expect(text(d.container), l).not.toContain('ppz.')
  }
})

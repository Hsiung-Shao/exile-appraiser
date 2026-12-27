/** 設定 › 過濾器:找不到遊戲資料夾時選資料夾是主要按鈕,選好立刻檢查一次(真掛載,假 host)。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import type { FilterSyncView } from '@ipc/types'
import { Host } from '../src/web/background/IPC'
import FilterSync from '../src/web/settings/tabs/FilterSync.vue'
import { mount, text, findAll, byAttr } from './mini-dom'

const load = (l: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, `../src/i18n/${l}.json`), 'utf8'))
const settle = async () => { for (let i = 0; i < 4; i++) { await nextTick(); await new Promise(r => setTimeout(r, 2)) } }
const base = { linked: true, persisted: true, game: 'poe2', name: 'x', file: 'x.filter', folder: 'Z:\\Docs\\My Games\\Path of Exile 2', folderCustom: false, folderExists: false, backups: [], busy: false, manualReadyAt: null, message: null, conflict: null } as unknown as FilterSyncView
const good = { ...base, folder: 'D:\\PoE2', folderCustom: true, folderExists: true }
let app: { unmount: () => void } | null = null
afterEach(() => { app?.unmount(); app = null; vi.restoreAllMocks() })

async function show (view: FilterSyncView) {
  vi.spyOn(Host, 'canFilterSync', 'get').mockReturnValue(true)
  vi.spyOn(Host, 'filterSyncGet').mockResolvedValue(view)
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', messages: { 'cmn-Hant': load('cmn-Hant') } })
  const m = mount(defineComponent({ setup: () => () => h(FilterSync) }), [i18n])
  app = m.app
  await settle()
  const btn = () => findAll(m.container, byAttr('data-action', 'filter-sync-folder'))[0]
  return { c: m.container, btn, press: async () => { (btn().attrs.onClick as () => void)(); await settle() } }
}

it('找不到 → 「選擇資料夾…」與說明;選好就檢查', async () => {
  const run = vi.spyOn(Host, 'filterSync').mockResolvedValue({ ok: true, view: good })
  const d = await show(base)
  expect(text(d.btn())).toBe('選擇資料夾…')
  expect(findAll(d.c, byAttr('data-filter-sync', 'folder-pick-hint'))).toHaveLength(1)
  await d.press()
  expect(run.mock.calls.map(c => c[0])).toEqual(['folder', 'check'])
  expect(text(d.btn())).toBe('更改…')
})

it('關掉對話框(資料夾沒變)→ 不檢查;找得到時沒有多餘說明', async () => {
  const run = vi.spyOn(Host, 'filterSync').mockResolvedValue({ ok: true, view: good })
  const d = await show(good)
  expect(findAll(d.c, byAttr('data-filter-sync', 'folder-pick-hint'))).toHaveLength(0)
  await d.press()
  expect(run.mock.calls.map(c => c[0])).toEqual(['folder'])
})

/**
 * 兩端(遊戲內視窗 ↔ 瀏覽器設定頁)同時改時,這一端還沒寫出去的改動不能被對方的存檔蓋掉;設定檔壞值不能讓整份設定退回預設(2026-12-23 審查)。
 */
import { afterEach, expect, it, vi } from 'vitest'
import { defaultRegexState, serializeRegexState } from '@exile-appraiser/regex'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { applyExternalState, ensureStarted, flushSave, saveCustomBookmark, useRegexStore } from '../src/web/regex/store'
import { defineComponent, h } from 'vue'
import { createI18n } from 'vue-i18n'
import { useRatePairs } from '../src/web/overlay/use-rate-pair'
import { mount } from './mini-dom'

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
afterEach(() => { vi.restoreAllMocks() })

it('設定:壞掉的欄位用預設,其他照常載入;剛改還沒存時不套用對方的', async () => {
  let push: (e: { contents: string, source: string }) => void = () => {}
  const saves: string[] = []
  vi.spyOn(Host, 'loadConfig').mockResolvedValue(JSON.stringify({ hotkey: 5, overlayMode: 'yes', game: 'poe2', fsBase: 21, accountName: 'keep' }))
  vi.spyOn(Host, 'onConfigChanged').mockImplementation((f) => { push = f as typeof push; return () => {} })
  vi.spyOn(Host, 'saveConfig').mockImplementation(async (t) => { saves.push(t) })
  await initConfig()
  expect(AppConfig()).toMatchObject({ hotkey: 'D', overlayMode: true, game: 'poe2', fsBase: 21, accountName: 'keep' })

  AppConfig().fsBase = 20
  await wait(400)
  const other = JSON.parse(saves.at(-1)!)
  other.fsBase = 16
  AppConfig().fsBase = 25
  await wait(50)
  push({ contents: JSON.stringify(other), source: 'preview:x' })
  await wait(400)
  expect(AppConfig().fsBase).toBe(25)
  expect(JSON.parse(saves.at(-1)!).fsBase).toBe(25)
  // 寫出後恢復同步
  push({ contents: JSON.stringify(other), source: 'preview:x' })
  expect(AppConfig().fsBase).toBe(16)
})

it('正則:存檔失敗的編輯不被對方的存檔蓋掉;存成功後恢復同步', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await ensureStarted('poe2')
  const save = vi.spyOn(Host, 'regexStateSave').mockRejectedValue(new Error('EBUSY'))
  saveCustomBookmark('poe2', '沒存成功', 'x')
  await flushSave()
  applyExternalState(serializeRegexState(defaultRegexState()))
  expect(useRegexStore().ui.bookmarks.map(b => b.name)).toContain('沒存成功')
  save.mockResolvedValue(undefined as never)
  await flushSave()
  applyExternalState(serializeRegexState(defaultRegexState()))
  expect(useRegexStore().ui.bookmarks).toEqual([])
})

it('匯率列:選擇面板開著時別處移除那一組 → 面板收起、按了不拋錯', async () => {
  let menu!: ReturnType<typeof useRatePairs>; let settings!: ReturnType<typeof useRatePairs>
  const { app } = mount(defineComponent({ setup () { menu = useRatePairs(); settings = useRatePairs(); return () => h('div') } }),
    [createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } })], () => {})
  menu.add()
  const n = menu.pairs.value.length
  await wait(0)
  menu.toggle(n - 1, 'a')
  expect(menu.picking.value).not.toBeNull()
  settings.remove(n - 1)
  expect(() => { menu.pick('currency|Chaos Orb'); menu.swap(n - 1) }).not.toThrow()
  await wait(0)
  expect(menu.picking.value).toBeNull()
  expect(menu.pairs.value.length).toBe(n - 1)
  app.unmount()
})

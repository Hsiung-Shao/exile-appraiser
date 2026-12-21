/**
 * 2026-12-21 使用者回報 PoE2 符文選單:「選了對應的符文點 Save 沒有反應,選其他的符文下面的 DPS 也不會有變化」。
 * 原因:清單裡點符文只是「選取」,要再點上方插槽才放進去(畫面沒說,插槽圖示又破圖);Save 有寫進設定但畫面沒有任何回饋。
 * 改成:選了符文直接放進第一個空插槽、按儲存 / 清除顯示「已儲存 / 已清除」、字串翻成介面語言。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, shallowRef } from 'vue'
import { createI18n } from 'vue-i18n'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource } from '../../poe2/src/assets/data/node-source'
import { initConfig, AppConfig } from '../src/web/Config'
import AugmentEditor from '../../poe2/src/web/price-check/item-editor/AugmentEditor.vue'
import { mount, text, findAll, type MiniNode } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')

function i18nPlugin () {
  const load = (lang: string) => ({
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `data/poe2/${lang}/app_i18n.json`), 'utf8')),
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8'))
  })
  return createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
}

beforeAll(async () => {
  await initConfig()
  await Poe2.poe2Adapter.loadData(nodeDataSource(path.join(ROOT, 'data/poe2')), 'cmn-Hant')
  Poe2.setHostOptionsProvider(() => ({ uiLanguage: AppConfig().uiLanguage, itemHoverTooltip: 'off' as const, savedAugments: AppConfig().priceCheck.savedAugments }))
}, 300_000)

const tick = async () => { for (let i = 0; i < 5; i++) await nextTick() }

describe('PoE2 符文選單', () => {
  it('翱翔長矛(一個空插槽):點清單的符文 → 放進插槽、物理傷害變了;儲存 / 清除有回饋;字串是繁中', async () => {
    const clip = fs.readFileSync(path.join(ROOT, 'poe2/test/zhTW/fixtures/cmn-Hant/spear-rare-soaring-spear-01.txt'), 'utf8')
    const item = Poe2.parseClipboard(clip)._unsafeUnwrap()
    expect(item.augmentSockets?.augments).toEqual([null])
    const physBefore = item.weaponPHYSICAL
    const errors: unknown[] = []
    const Root = defineComponent({ setup: () => { const it = shallowRef(item); return () => h(AugmentEditor, { item: it.value }) } })
    const { container, app } = mount(Root, [i18nPlugin()], (a) => { a.config.errorHandler = (e) => { errors.push(e) } })
    await tick()
    const all = text(container)
    expect(all).toContain('符文')
    expect(all).toContain('高階')
    expect(all).toContain('長鋒') // 類別名(台服交易站的叫法),不是英文 Spear
    expect(all).not.toContain('Clear Saved')

    // 清單裡的「高階鍛鐵符文」(增加物理傷害)
    const entry = findAll(container, (n: MiniNode) => typeof n.attrs.onClick === 'function' && text(n).includes('高階鍛鐵符文'))[0]
    expect(entry).toBeDefined()
    ;(entry.attrs.onClick as () => void)()
    await tick()
    expect(item.augmentSockets?.augments[0]?.refName).toBe('Greater Iron Rune')
    expect(item.weaponPHYSICAL).toBeGreaterThan(physBefore!)

    const button = (label: string) => findAll(container, (n: MiniNode) => n.tag === 'button' && text(n).trim() === label)[0]
    ;(button('儲存').attrs.onClick as () => void)()
    await tick()
    expect(text(container)).toContain('已儲存')
    expect(AppConfig().priceCheck.savedAugments[item.category!]).toEqual(['Greater Iron Rune'])
    await new Promise(r => setTimeout(r, 1600))
    await tick()
    ;(button('清除已存').attrs.onClick as () => void)()
    await tick()
    expect(text(container)).toContain('已清除')
    expect(AppConfig().priceCheck.savedAugments[item.category!]).toEqual([])
    expect(errors).toEqual([])
    app.unmount()
  }, 30_000)
})

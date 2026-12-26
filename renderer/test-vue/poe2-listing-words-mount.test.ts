/** 2026-12-26:PoE2 掛單卡的英文字(Instant / Gone …)沒翻;三個數值的詞綴每個 # 都顯示平均值。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { createI18n } from 'vue-i18n'
import OnlineFilter from '../../poe2/src/web/price-check/trade/OnlineFilter.vue'
import ItemModifierText from '../../poe2/src/web/ui/ItemModifierText.vue'
import { mount, text } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const read = (p: string) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'))
const upstream: Record<string, string> = { 'cmn-Hant': 'data/poe2/cmn-Hant/app_i18n.json', 'cmn-Hans': 'renderer/src/i18n/cmn-Hans.poe2.json' }
const i18n = (locale: string) => createI18n({ legacy: false, locale, missingWarn: false, fallbackWarn: false, messages: { [locale]: { ...read(upstream[locale]), ...read(`renderer/src/i18n/${locale}.json`) } } })

describe('PoE2 掛單卡的字都有中文', () => {
  it.each([['cmn-Hant', '即刻購買'], ['cmn-Hans', '即刻购买']])('%s:掛單類型按鈕顯示「%s」', (locale, want) => {
    const filters = { trade: { listingType: 'securable', league: 'Standard' } }
    const { container } = mount({ render: () => h(OnlineFilter as never, { filters }) } as never, [i18n(locale)])
    expect(text(container)).toContain(want)
    expect(text(container)).not.toContain('Instant')
  })

  it.each(['cmn-Hant', 'cmn-Hans'])('%s:掛單狀態字與提示都翻了', (locale) => {
    const { t } = i18n(locale).global
    for (const k of ['Instant', 'Instant or Online', 'in demand', 'Gone', 'Unable to determine fractured stat', 'ppz.listing.mostly_other_currency', 'ppz.listing.only_exalt_divine']) {
      expect(t(k), k).toMatch(/[\u4e00-\u9fff]/)
    }
  })
})

describe('三個數值的詞綴', () => {
  const show = (props: Record<string, unknown>) => text(mount({ render: () => h(ItemModifierText as never, props) } as never).container).replace(/ /g, '')
  it('各 # 顯示自己的數值;沒有 parts 照舊每個 # 都用 roll', () => {
    expect(show({ text: '點燃 #%、冰冷 #%、感電 #%', roll: 42, parts: [49, 41, 36] })).toBe('點燃49%、冰冷41%、感電36%')
    expect(show({ text: '附加 # 至 #', roll: 15 })).toBe('附加15至15')
  })
})

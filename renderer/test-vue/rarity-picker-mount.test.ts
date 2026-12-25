/** 查價條件「稀有度」選單(GitHub issue #210:魔法碑牌改看稀有碑牌的價格):兩代整塊條件區真掛載 + 送出的查詢 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, reactive } from 'vue'
import { createI18n } from 'vue-i18n'
import { nodeDataSource as ds1 } from '../../poe1/src/assets/data/node-source'
import { poe1Adapter, createPresets as presets1 } from '../../poe1/src/index'
import { createTradeRequest as request1 } from '../../poe1/src/web/price-check/trade/pathofexile-trade'
import { parseClipboard as parse1 } from '@/parser'
import Block1 from '../../poe1/src/web/price-check/filters/FiltersBlock.vue'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource as ds2 } from '../../poe2/src/assets/data/node-source'
import { createTradeRequest as request2 } from '../../poe2/src/web/price-check/trade/pathofexile-trade'
import Block2 from '../../poe2/src/web/price-check/filters/FiltersBlock.vue'
import { mount, text, findAll, byAttr } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n')
const OPTS = {
  league: 'Standard', realm: 'intl' as const, clientLanguage: 'en' as const, searchStatRange: 10,
  currency: null, collapseListings: 'api' as const, activateStockFilter: false, merchantOnly: false
}

beforeAll(async () => {
  await poe1Adapter.loadData(ds1(path.join(ROOT, 'data/poe1')), 'en')
  await Poe2.poe2Adapter.loadData(ds2(path.join(ROOT, 'data/poe2')), 'en')
}, 300_000)

function open (game: 'poe1' | 'poe2', clip: string, id?: string) {
  const parsed = game === 'poe1' ? parse1(clip) : Poe2.parseClipboard(clip)
  if (parsed.isErr()) throw new Error(String(parsed.error))
  const item = parsed.value as any
  const { presets, active } = (game === 'poe1' ? presets1 : Poe2.createPresets as any)(item, OPTS)
  const preset = presets.find((p: any) => p.id === (id ?? active))
  const filters = reactive(preset.filters)
  const load = (l: string) => ({ ...JSON.parse(read(`data/${game}/${l}/app_i18n.json`)), ...JSON.parse(read(`renderer/src/i18n/${l}.json`)) })
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
  const { container } = mount(defineComponent({
    setup: () => () => h((game === 'poe1' ? Block1 : Block2) as never, {
      filters, item, stats: preset.stats, presets: presets.map((p: any) => ({ id: p.id, active: p.id === preset.id }))
    })
  }), [i18n], () => {})
  const picker = () => findAll(container, byAttr('data-action', 'item-rarity'))[0]
  return {
    picker,
    shown: () => picker()!.attrs.value ?? (picker() as any).value,
    options: () => findAll(picker()!, n => n.tag === 'option').map(text),
    sent: () => (game === 'poe1' ? request1(filters, preset.stats) : (request2 as any)(filters, preset.stats, item)).query.filters.type_filters?.filters.rarity?.option,
    choose: async (value: string) => { (picker()!.attrs.onChange as (e: unknown) => void)({ target: { value } }); await nextTick() }
  }
}

const TABLET2 = `Item Class: Tablet
Rarity: Magic
Expedition Tablet
--------
Item Level: 81
--------
{ Implicit Modifier }
Adds a Kalguuran Expedition to a Map
10 uses remaining
`
const RING1 = read('poe1/test/fixtures/en/ring-rare-01.txt')
const FLASK1 = 'Item Class: Utility Flasks\nRarity: Magic\nGranite Flask\n--------\nItem Level: 80\n--------\nUnidentified\n'

describe('稀有度選單', () => {
  it('PoE2 魔法碑牌:預設不限(與改版前相同),選「稀有」「魔法」照選的送,選回不限 = 原本的查詢', async () => {
    const v = open('poe2', TABLET2)
    expect(v.options()).toEqual(['稀有度不限', '普通', '魔法', '稀有'])
    expect([v.shown(), v.sent()]).toEqual(['nonunique', 'nonunique'])
    for (const r of ['rare', 'magic', 'normal', 'nonunique']) {
      await v.choose(r)
      expect([v.shown(), v.sent()]).toEqual([r, r])
    }
  })

  it('PoE1 稀有戒指:預設不限,可改只看魔法', async () => {
    const v = open('poe1', RING1)
    expect([v.shown(), v.sent()]).toEqual(['nonunique', 'nonunique'])
    await v.choose('magic')
    expect([v.shown(), v.sent()]).toEqual(['magic', 'magic'])
  })

  // PoE1 上游把「魔法」存成停用的條件(停用 = 送 nonunique):選單要顯示實際送的,選了要真的生效
  it('PoE1 魔法戒指的基底查詢:顯示不限、選「魔法」後送 magic', async () => {
    const v = open('poe1', 'Item Class: Rings\nRarity: Magic\nAmethyst Ring\n--------\nItem Level: 84\n--------\nUnidentified\n', 'filters.preset_exact')
    expect([v.shown(), v.sent()]).toEqual(['nonunique', 'nonunique'])
    await v.choose('magic')
    expect([v.shown(), v.sent()]).toEqual(['magic', 'magic'])
  })

  it('藥劑沒有稀有版本 → 不列「稀有」', () => {
    expect(open('poe1', FLASK1).options()).toEqual(['稀有度不限', '普通', '魔法'])
  })

  it('聖物、硬幣只有魔法 → 只列不限 / 魔法', () => {
    expect(open('poe1', 'Item Class: Relics\nRarity: Magic\nUrn Relic\n--------\nItem Level: 80\n--------\nUnidentified\n').options()).toEqual(['稀有度不限', '魔法'])
    expect(open('poe2', 'Item Class: Relics\nRarity: Magic\nUrn Relic\n--------\nItem Level: 80\n--------\nUnidentified\n').options()).toEqual(['稀有度不限', '魔法'])
  })

  it('傳奇、通貨不畫選單', () => {
    expect(open('poe2', read('poe2/test/zhTW/fixtures/en/jewel-unique-controlled-metamorphosis-01.txt')).picker()).toBeUndefined()
    expect(open('poe1', 'Item Class: Stackable Currency\nRarity: Currency\nChaos Orb\n--------\nStack Size: 1/20\n').picker()).toBeUndefined()
  })
})

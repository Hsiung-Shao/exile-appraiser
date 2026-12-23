import { beforeAll, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { createPresets, createTradeRequest } from '../src/index'
import { setupTests } from './vitest.setup'

/**
 * 碑牌的固定詞綴預設勾選(2026-12-23 使用者要求)。
 * 七種碑牌的固定詞綴由「# uses remaining」一列代表;1.0 的神廟碑牌不在那份對照裡 → 固定詞綴自己一列,
 * 原本照上游「碑牌的固定詞綴不勾」而沒送。交易站上兩者的數值都是剩餘次數(匿名實測)。
 */
const KINDS: Array<[string, string]> = [
  ['深淵', '在地圖內加入一個深淵\n剩餘10次使用次數'],
  ['輻照', '在地圖內加入照耀區域\n剩餘10次使用'],
  ['祭祀', '在地圖內加入祭祀神壇\n剩餘10次使用'],
  ['探險', '在地圖內加入一個卡爾葛墓地\n剩餘10次使用次數'],
  ['譫妄', '在地圖內加入一個譫妄之鏡\n剩餘10次使用次數'],
  ['裂痕', '在地圖內加入一個裂痕\n剩餘10次使用次數'],
  ['神廟', '在地圖內加入瓦爾烽塔\n剩餘10次使用次數']
]
const text = (kind: string, implicit: string): string => `物品種類: 碑牌
稀有度: 魔法
多產的${kind}碑牌
--------
物品等級: 80
--------
{ 固定詞綴 }
${implicit}
--------
{ 前綴 "多產的"(階層：1) }
增加 7(5-7)% 地圖內的怪物群大小
--------
可以使用於個人的地圖裝置來增加地圖的詞綴。
`.replaceAll('\n', '\r\n')
const opts = { league: 'Standard', realm: 'intl' as const, clientLanguage: 'cmn-Hant' as const, searchStatRange: 10, currency: null, collapseListings: 'api' as const, activateStockFilter: false, merchantOnly: false }

beforeAll(async () => {
  setupTests({ language: 'cmn-Hant' })
  await init('cmn-Hant')
})

it.each(KINDS)('%s碑牌:固定詞綴(剩餘次數)預設勾選並送出', (kind, implicit) => {
  const r = parseClipboard(text(kind, implicit))
  if (r.isErr()) throw new Error(String(r.error))
  expect(r.value.unknownModifiers).toEqual([])
  const { presets, active } = createPresets(r.value, opts)
  const q = createTradeRequest(presets.find(p => p.id === active)! as any, r.value) as any
  const sent = q.query.stats.flatMap((g: any) => g.filters).filter((f: any) => !f.disabled)
  const id = kind === '神廟' ? 'implicit.stat_3035440454' : 'pseudo.pseudo_number_of_uses_remaining'
  expect(sent.filter((f: any) => /^(implicit|pseudo)\.(stat_|pseudo_number_of_uses)/.test(f.id))).toEqual([{ id, value: { min: 10 }, disabled: false }])
})

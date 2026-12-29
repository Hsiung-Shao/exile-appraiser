/** PoE2 祭祀面板價格徽章真掛載:事件 → 徽章(假快照)、停格、收起、overlay 顯示回報 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import { nextTick, toRaw } from 'vue'
import { createI18n } from 'vue-i18n'
import type { RitualScanEvent } from '@ipc/types'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { usePoeninja } from '../src/web/background/Prices'
import { loadedGame } from '../src/web/games/active'
import { overlayLayers } from '../src/web/overlay/overlay-content'
import RitualPrices from '../src/web/overlay/RitualPrices.vue'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource as poe2DataSource } from '../../poe2/src/assets/data/node-source'
import { byAttr, findAll, mount, text } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const load = (l: string) => JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8'))
let send: (e: RitualScanEvent) => void
const acks: Array<{ source: string, seq?: number }> = []

beforeAll(async () => {
  await initConfig()
  AppConfig().game = 'poe2'
  await Poe2.poe2Adapter.loadData(poe2DataSource(path.join(ROOT, 'data/poe2')), 'cmn-Hant')
  loadedGame.value = 'poe2'
  Host.onRitualScanResult = (cb) => { send = cb; return () => {} }
  Host.scanMask = (r) => { acks.push(r as typeof acks[number]) }
  const ninja = usePoeninja()
  ninja.queuePricesFetch = () => {}
  // 對外是唯讀的 → 寫進底下的 ref
  ;(toRaw(ninja.snapshot) as { value: unknown }).value = {
    game: 'poe2', prices: {
      'unique|Hiltless|Ultra Greatsword': { c: 4, lc: false }, 'currency|Omen of Greater Exaltation': { c: 200, lc: false }, 'currency|Omen of Sinistral Alchemy': { c: 10, lc: true }
    }, divineRate: 100, exaltedRate: 0.5
  }
})

it('徽章、停格只留那一件(只有價格)、重讀收起、關閉', async () => {
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', missingWarn: false, fallbackWarn: false, messages: { 'cmn-Hant': load('cmn-Hant') } })
  const m = mount(RitualPrices, [i18n])
  const base: RitualScanEvent = {
    seq: 1, ts: 0, reason: 'show', client: { w: 2560, h: 1440 }, hover: null, panel: { x: 756, y: 355, w: 842, h: 702 },
    rewards: [
      { x: 760, y: 430, w: 140, h: 280, items: ['Hiltless'], unique: true },
      { x: 900, y: 920, w: 70, h: 70, items: ['Omen of Greater Exaltation', 'Omen of Sinistral Alchemy'], unique: false }
    ]
  }
  const badges = () => findAll(m.container, byAttr('data-ritual'))
  const rows = () => findAll(m.container, byAttr('data-ritual-row')).map(text)
  send(base); await nextTick(); await nextTick()
  // 預設跟著介面語言(繁中)
  expect(badges().map(text)).toEqual(['1 | N 8 崇高', '2 | N 0.1–2 神聖 ?'])
  AppConfig().ritualUnitLang = 'en'; await nextTick()
  expect(badges().map(text)).toEqual(['1 | N 8 ex', '2 | N 0.1–2 div ?'])
  expect(rows()).toEqual(['1 | 長卷 N 8 ex 僅 ninja', '2 | 大幅提升之兆 N 2 div 左旋煉金之兆 N 20 ex ?'])
  expect(overlayLayers.ritual).toBe(true)
  AppConfig().ritualUnitLang = 'zh'; await nextTick()
  expect(badges().map(text)).toEqual(['1 | N 8 崇高', '2 | N 0.1–2 神聖 ?'])
  // 最低顯示價值:長卷 8 崇高不到 → 標籤與清單都收起,編號不變、寫還有幾件
  AppConfig().ritualMin = { value: 1, unit: 'div' }; await nextTick()
  expect(badges().map(text)).toEqual(['2 | N 0.1–2 神聖 ?'])
  expect(rows()).toHaveLength(1)
  const note = () => findAll(m.container, byAttr('data-ritual-hidden')).map(text)
  expect(note()).toEqual(['另有 1 件未達 1 神聖 或沒有價格'])
  AppConfig().ritualMin = { value: 50, unit: 'div' }; await nextTick()
  expect([badges().length, rows().length, note()]).toEqual([0, 0, ['另有 2 件未達 50 神聖 或沒有價格']])
  AppConfig().ritualMin = { value: 8, unit: 'ex' }; await nextTick()
  expect([badges().length, rows().length, note()]).toEqual([2, 2, []])
  AppConfig().ritualMin = { value: 0, unit: 'ex' }; await nextTick()
  AppConfig().ritualUnitLang = 'en'
  send({ ...base, seq: 2, hover: 1 }); await nextTick(); await nextTick()
  expect(badges()).toHaveLength(1)
  expect(text(badges()[0])).toBe('2 | N 0.1–2 div ?')
  expect(rows()).toHaveLength(2)
  send({ ...base, seq: 3, peek: true }); await nextTick(); await nextTick()
  expect(badges()).toHaveLength(0)
  expect(rows()).toHaveLength(2)
  expect(overlayLayers.ritual).toBe(true)
  send({ ...base, seq: 4, reason: 'hide', rewards: [] }); await nextTick(); await nextTick()
  expect(overlayLayers.ritual).toBe(false)
  // 每個事件都要回報(main 等這個才擷取下一張)
  expect([...new Set(acks.filter(a => a.source === 'ritual' && a.seq != null).map(a => a.seq))]).toEqual([1, 2, 3, 4])
})

it('兩個來源都有價格:清單兩個都列、標籤只顯示選的那一個;切中英', async () => {
  const rec = fs.readFileSync(path.join(ROOT, 'core/test/recordings/currency-exchange/poe2.json'), 'utf8')
  Host.proxy = (async () => new Response(rec, { status: 200 })) as typeof Host.proxy
  AppConfig().leagueId = 'Conquerors of Wraeclast'
  const snap = (toRaw(usePoeninja().snapshot) as { value: { prices: Record<string, unknown> } }).value
  snap.prices['currency|Greater Chaos Orb'] = { c: 3, lc: false }
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', missingWarn: false, fallbackWarn: false, messages: { 'cmn-Hant': load('cmn-Hant') } })
  const m = mount(RitualPrices, [i18n])
  const badge = () => text(findAll(m.container, byAttr('data-ritual'))[0])
  const row = () => text(findAll(m.container, byAttr('data-ritual-row'))[0])
  send({
    seq: 9, ts: 0, reason: 'show', client: { w: 2560, h: 1440 }, hover: null, panel: { x: 756, y: 355, w: 842, h: 702 },
    rewards: [{ x: 760, y: 430, w: 70, h: 70, items: ['Greater Chaos Orb'], unique: false }]
  })
  await expect.poll(badge).toMatch(/CX/)
  expect(badge()).toMatch(/^1 \| CX [\d.]+ ex$/)
  expect(row()).toMatch(/^1 \| 高階混沌石 CX [\d.]+ ex \| N 6 ex$/)
  expect(findAll(m.container, byAttr('data-ritual-note'))).toHaveLength(1)
  AppConfig().ritualUnitLang = 'zh'; await nextTick()
  expect(badge()).toMatch(/^1 \| 通 [\d.]+ 崇高$/)
  AppConfig().ritualLabelSource = 'ninja'; await nextTick()
  expect(badge()).toBe('1 | N 6 崇高')
  expect(row()).toMatch(/^1 \| 高階混沌石 通 [\d.]+ 崇高 \| N 6 崇高$/)
  expect(findAll(m.container, byAttr('data-ritual-note'))).toHaveLength(1)
})

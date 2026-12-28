/** PoE2 祭祀面板價格徽章真掛載:事件 → 徽章(假快照、繁中名稱)、停格列名、收起、overlay 顯示回報 */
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

it('徽章、停格列出名稱與候選、重讀收起、關閉', async () => {
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', missingWarn: false, fallbackWarn: false, messages: { 'cmn-Hant': load('cmn-Hant') } })
  const m = mount(RitualPrices, [i18n])
  const base: RitualScanEvent = {
    seq: 1, ts: 0, reason: 'show', client: { w: 2560, h: 1440 }, hover: null,
    rewards: [
      { x: 760, y: 430, w: 140, h: 280, items: ['Hiltless'], unique: true },
      { x: 900, y: 920, w: 70, h: 70, items: ['Omen of Greater Exaltation', 'Omen of Sinistral Alchemy'], unique: false }
    ]
  }
  const badges = () => findAll(m.container, byAttr('data-ritual'))
  send(base); await nextTick(); await nextTick()
  expect(badges().map(text)).toEqual(['8 ex', '0.1–2 div ?'])
  expect(overlayLayers.ritual).toBe(true)
  send({ ...base, seq: 2, hover: 1 }); await nextTick(); await nextTick()
  expect(badges()).toHaveLength(1)
  expect(text(badges()[0])).toContain('大幅提升之兆')
  send({ ...base, seq: 3, peek: true }); await nextTick(); await nextTick()
  expect(badges()).toHaveLength(0)
  expect(overlayLayers.ritual).toBe(true)
  send({ ...base, seq: 4, reason: 'hide', rewards: [] }); await nextTick(); await nextTick()
  expect(overlayLayers.ritual).toBe(false)
  // 每個事件都要回報(main 等這個才擷取下一張)
  expect([...new Set(acks.filter(a => a.source === 'ritual' && a.seq != null).map(a => a.seq))]).toEqual([1, 2, 3, 4])
})

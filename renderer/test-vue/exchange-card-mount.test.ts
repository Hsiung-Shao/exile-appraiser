/** 通貨交易所卡片真掛載:一定看得出是 1 小時內的成交、不是即時價格;時段取自資料本身 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { AppConfig, initConfig } from '@/web/Config'
import { Host } from '@/web/background/IPC'
import { useLeagues } from '@/web/background/Leagues'
import ExchangeCard from '../src/web/price-panel/ExchangeCard.vue'
import { byAttr, findAll, mount, text } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const REC = fs.readFileSync(path.join(ROOT, 'core/test/recordings/currency-exchange/poe2.json'), 'utf8').replaceAll('Conquerors of Wraeclast', 'LEAGUE')
const EMPTY = '{"next_change_id":0,"markets":[]}'
const hhmm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const stamp = (ms: number) => `${new Date(ms).getMonth() + 1}/${new Date(ms).getDate()} ${hhmm(ms)}`
const H = 3600_000
let now = Date.UTC(2026, 11, 19, 0, 20)

const asked: Array<{ hour: number, fresh: boolean }> = []
let answer: (hour: number) => Response
async function settle () { for (let i = 0; i < 30; i++) { await Promise.resolve(); await nextTick(); await new Promise(resolve => setImmediate(resolve)) } }

function show (refName = 'Greater Chaos Orb') {
  const load = (l: string) => JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8'))
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
  const Root = defineComponent({ setup: () => () => h(ExchangeCard, { game: 'poe2', refName, itemIcon: '/x.png', itemName: '高階混沌石' }) })
  return mount(Root, [i18n])
}

describe('ExchangeCard', () => {
  beforeEach(async () => {
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    await initConfig()
    AppConfig().game = 'poe2'
    AppConfig().realm = 'intl'
    await useLeagues().load()
    asked.length = 0
    vi.spyOn(Host, 'proxy').mockImplementation(async (url, init) => {
      const hour = Number(/\/poe2\/(\d+)$/.exec(url)![1]) * 1000
      asked.push({ hour, fresh: (init?.headers as Record<string, string> | undefined)?.['Cache-Control'] === 'no-cache' })
      return answer(hour)
    })
    answer = () => new Response(REC.replaceAll('LEAGUE', AppConfig().leagueId!))
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('標「非即時價格」、實際時段與說明;同一小時不重抓;換到下一小時還沒出來時沿用舊的並標舊時段', async () => {
    const closed = Date.UTC(2026, 11, 18, 23)
    const a = show()
    await settle()
    expect(asked).toEqual([{ hour: closed, fresh: true }])
    const card = text(a.container)
    expect(card).toContain('非即時價格')
    expect(card).toContain(`${stamp(closed)}–${hhmm(closed + H)} 這 1 小時的成交`)
    expect(card).toContain('不是現在的價格')
    const div = findAll(a.container, n => n.attrs?.['data-exchange-row'] === 'div')
    expect(text(div[0])).toContain('6.7')
    expect(text(div[0])).toContain('6 – 7')
    expect(text(div[0])).toContain('11,668')
    expect(text(div[0])).toContain('神聖石')
    a.app.unmount()

    show('Exalted Orb'); await settle()
    expect(asked).toHaveLength(1)

    now += H
    answer = (h) => h === closed + H ? new Response(EMPTY, { status: 404 }) : new Response('{}', { status: 500 })
    const b = show(); await settle()
    expect(asked.slice(1)).toEqual([{ hour: closed + H, fresh: true }])
    expect(text(b.container)).toContain(`${stamp(closed)}–${hhmm(closed + H)} 這 1 小時的成交`)
    show(); await settle()
    expect(asked).toHaveLength(2)

    now += 3 * 60_000
    answer = () => new Response(REC.replaceAll('LEAGUE', AppConfig().leagueId!))
    const c = show(); await settle()
    expect(text(c.container)).toContain(`${stamp(closed + H)}–${hhmm(closed + 2 * H)} 這 1 小時的成交`)
  })

  it('隔天再查而抓取失敗:不顯示昨天的成交', async () => {
    now += 25 * H
    answer = () => new Response('{}', { status: 500 })
    const a = show(); await settle()
    expect(findAll(a.container, n => n.attrs?.['data-exchange-row'] != null)).toHaveLength(0)
    expect(findAll(a.container, byAttr('data-exchange-window'))).toHaveLength(0)
    expect(text(a.container)).toContain('暫時拿不到')
  })

  it('抓到一半換走又換回來:立刻重抓,不卡在讀取中', async () => {
    now += 5 * H
    const home = AppConfig().leagueId
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const plain = vi.mocked(Host.proxy).getMockImplementation()!
    vi.mocked(Host.proxy).mockImplementationOnce(async (u, i) => { await gate; return await plain(u, i) })
    show(); await settle()
    AppConfig().leagueId = 'Other'
    release(); await settle()
    AppConfig().leagueId = home
    await settle()
    const b = show(); await settle()
    expect(findAll(b.container, n => n.attrs?.['data-exchange-row'] != null).length).toBeGreaterThan(0)
  })

  it('不能在交易所買賣的物品、台服:整塊不畫、不連線', async () => {
    now += 5 * H
    const a = show('Headhunter'); await settle()
    expect(findAll(a.container, byAttr('data-exchange-card'))).toHaveLength(0)
    AppConfig().realm = 'tw'
    const b = show(); await settle()
    expect(findAll(b.container, byAttr('data-exchange-card'))).toHaveLength(0)
    expect(asked).toEqual([])
  })
})

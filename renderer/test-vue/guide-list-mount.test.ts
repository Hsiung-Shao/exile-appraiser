/** 章節助手:要選一個 / 要找齊幾樣的內容一項一行(2026-12-23 使用者要求),小卡與設定頁劇情指南都要看得到 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { AppConfig, initConfig } from '@/web/Config'
import { defaultGuideConfig } from '../src/web/overlay/guide-config'
import { guideData, loadGuideData } from '../src/web/overlay/guide-state'
import GuideCard from '../src/web/overlay/GuideCard.vue'
import GuideMapView from '../src/web/settings/GuideMapView.vue'
import { findAll, mount, text } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const load = (l: string) => JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8'))
async function settle () { for (let i = 0; i < 30; i++) { await Promise.resolve(); await nextTick(); await new Promise(resolve => setImmediate(resolve)) } }
function show (c: unknown, props = {}) {
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
  return mount(defineComponent({ setup: () => () => h(c as never, props) }), [i18n])
}

describe('條列項目', () => {
  beforeEach(async () => {
    vi.stubGlobal('getComputedStyle', () => ({ fontSize: '13px' })) // mini-dom 沒有;地圖用它量標籤大小
    await initConfig()
    const c = AppConfig()
    c.game = 'poe2'
    c.language = 'cmn-Hant'
    c.uiLanguage = 'cmn-Hant'
    c.overlayMode = true
    guideData.value = null
    const g = (await loadGuideData())!
    const i = g.acts.find(a => a.act === 4)!.steps.findIndex(s => s.area === 'G4_4_2')
    // 提示關著也要看得到:條列項目是步驟本身,不是提示
    c.campaignGuide = { ...defaultGuideConfig(), enabled: true, hints: false, miniMap: false, poe2Step: { act: 4, i } }
  })
  afterEach(() => { guideData.value = null; vi.unstubAllGlobals() })

  const items = (root: Parameters<typeof findAll>[0], name: string) => findAll(root, n => n.attrs?.['data-guide'] === name).map(u => findAll(u, n => n.tag === 'li').map(text))

  it('小卡:亡者之殿的刺青二選一 = 兩行', async () => {
    const a = show(GuideCard, { interactive: false })
    await settle()
    expect(text(a.container)).toContain('每個二選一：')
    expect(items(a.container, 'list')).toEqual([['+5 力量、敏捷、智慧', '+5% 火焰、冰冷、閃電抗性']])
    expect(findAll(a.container, n => n.attrs?.['data-guide'] === 'hints')).toEqual([])
  })

  it('簡易版:獎勵跟詳細版一樣上色(2026-12-23 使用者回報原本整句白字)', async () => {
    const c = AppConfig()
    const act1 = guideData.value!.acts.find(a => a.act === 1)!.steps
    c.campaignGuide = { ...c.campaignGuide, mode: 'simple', poe2Step: { act: 1, i: act1.findIndex(s => s.area === 'G1_11') } }
    const a = show(GuideCard, { interactive: false })
    await settle()
    const colored = findAll(a.container, n => n.tag === 'span' && /^k-/.test(String(n.attrs?.class ?? ''))).map(n => [n.attrs.class, text(n)])
    expect(colored).toEqual([['k-passive', '2 點天賦點'], ['k-gem', '1 等輔助寶石']])
  })

  it('設定頁劇情指南:同一份條列', async () => {
    const a = show(GuideMapView)
    await settle()
    expect(items(a.container, 'map-list')).toEqual([['+5 力量、敏捷、智慧', '+5% 火焰、冰冷、閃電抗性']])
  })
})

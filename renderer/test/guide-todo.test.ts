// 章節助手待辦打勾的 renderer 端:回讀 → 進度與打勾、回讀期間的新事件不漏不重、手動覆寫、從頭開始、小卡三種樣子的接線
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { AppConfig } from '../src/web/Config'
import { defaultGuideConfig, normGuideConfig } from '../src/web/overlay/guide-config'
import { guideAction, guideData, guideProgress, localizeGuide } from '../src/web/overlay/guide-state'
import { guideBlockTodos, guideLogEvent, resetGuide, setGuideTodo, syncGuideLog } from '../src/web/overlay/guide-todo'
import { hotkeySlots } from '../src/web/settings/hotkey-conflicts'
import type { GuideData } from '../../core/src/campaign/guide'
import type { GuideLogEvent } from '../../core/src/campaign/todo'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')
const data = JSON.parse(read('data/poe2/campaign/guide.json')) as GuideData

let pos = 0
const T = (n: number) => `2026/12/12 04:${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
const area = (a: string): GuideLogEvent => ({ k: 'area', area: a, pos: ++pos, at: T(pos) })
const points = (): GuideLogEvent => ({ k: 'points', set: false, pos: ++pos, at: T(pos) })
let replay: () => Promise<{ events: GuideLogEvent[], upTo: number } | null>
const flush = async () => { await nextTick(); await new Promise(resolve => setTimeout(resolve, 0)) }
const c = () => AppConfig().campaignGuide
const done = () => guideBlockTodos.value.filter(x => x.done).map(x => x.text!.zh)

beforeEach(async () => {
  pos = 0
  replay = async () => null
  ;(globalThis as unknown as { window: unknown }).window = { host: { readGuideLog: () => replay() } }
  AppConfig().game = 'poe2'
  AppConfig().overlayMode = true
  AppConfig().campaignGuide = { ...defaultGuideConfig(), enabled: true }
  guideData.value = data
  await flush()
})

describe('自動打勾', () => {
  it('回讀補上程式沒開時的進度:區域、天賦點、等級', async () => {
    const events = [...['G1_1', 'G1_town', 'G1_2', 'G1_4', 'G1_5', 'G1_6', 'G1_7', 'G1_8', 'G1_11'].map(area), points(), { k: 'level', name: 'X', cls: '刺客', level: 13, pos: 0, at: T(50) } as GuideLogEvent]
    replay = async () => ({ events, upTo: 100 })
    await syncGuideLog()
    expect(data.acts[0].steps[guideProgress()!.i].area).toBe('G1_11')
    expect(done()).toContain('鴉鈴：2 點天賦點')
    expect(c().charLevel).toBe(13)
    expect(c().todo.poe2.run).toBe(T(1))
  })
  it('回讀期間收到的新事件:已經讀到的不重算、沒讀到的補上', async () => {
    const events = [area('G1_1'), area('G1_town'), area('G1_11')]
    let release = () => {}
    replay = () => new Promise(resolve => { release = () => { resolve({ events, upTo: 10 }) } })
    const p = syncGuideLog()
    guideLogEvent({ ...points(), pos: 10 }) // 已在回讀範圍
    release()
    await p
    expect(done()).not.toContain('鴉鈴：2 點天賦點')
    replay = () => new Promise(resolve => { release = () => { resolve({ events, upTo: 10 }) } })
    const q = syncGuideLog()
    guideLogEvent({ ...points(), pos: 11 })
    release()
    await q
    expect(done()).toContain('鴉鈴：2 點天賦點')
  })
  it('往前調過的進度不被拉回來;新的一輪才跟記錄走', async () => {
    replay = async () => ({ events: [area('G1_1'), area('G1_town')], upTo: 10 })
    await syncGuideLog()
    guideAction('next'); guideAction('next')
    const at = guideProgress()
    pos = 0
    await syncGuideLog()
    expect(guideProgress()).toEqual(at)
    pos = 200
    await syncGuideLog()
    expect(guideProgress()).not.toEqual(at)
  })
  it('遊戲沒開 = 照存檔;手動勾 / 取消自動勾的都記住', async () => {
    replay = async () => ({ events: [area('G1_1'), area('G1_town'), area('G1_11'), points()], upTo: 10 })
    await syncGuideLog()
    const raven = guideBlockTodos.value.find(x => x.text!.zh!.startsWith('鴉鈴'))!
    setGuideTodo([raven.key], false)
    expect(done()).not.toContain('鴉鈴：2 點天賦點')
    replay = async () => null
    await syncGuideLog()
    expect(done()).not.toContain('鴉鈴：2 點天賦點')
    setGuideTodo([raven.key], true)
    expect(c().todo.poe2.manual).toEqual({})
    expect(normGuideConfig(JSON.parse(JSON.stringify(c()))).todo).toEqual(c().todo)
  })
  it('從第 1 章開始:打勾清掉、之前的記錄不再算', async () => {
    const events = [area('G1_1'), area('G1_town'), area('G1_11'), points()]
    replay = async () => ({ events, upTo: 10 })
    await syncGuideLog()
    resetGuide()
    await flush()
    expect(guideProgress()).toBeNull()
    expect(c().todo.poe2.auto).toEqual([])
  })
})

describe('設定與接線', () => {
  it('舊設定檔 = 詳細版、沒縮小;壞值回預設', () => {
    expect(normGuideConfig({ enabled: true })).toMatchObject({ mode: 'full', collapsed: false })
    expect(normGuideConfig({ mode: 'simple', collapsed: true })).toMatchObject({ mode: 'simple', collapsed: true })
    expect(normGuideConfig({ mode: 'x', collapsed: 1, todo: 3 })).toMatchObject({ mode: 'full', collapsed: false })
  })
  it('縮小熱鍵:切換、兩代都檢查衝突', () => {
    guideAction('toggle')
    expect(c().collapsed).toBe(true)
    guideAction('toggle')
    expect(c().collapsed).toBe(false)
    for (const game of ['poe1', 'poe2'] as const) {
      expect(hotkeySlots({ ...AppConfig(), game, hotkeyGuideToggle: 'Ctrl + ;' } as never).find(s => s.id === 'guideToggle')?.hotkey, game).toBe('Ctrl + ;')
    }
  })
  it('簡中:待辦換字、比對用的台詞不換', () => {
    const dict = JSON.parse(read('renderer/src/i18n/cmn-Hans.guide.poe2.json')) as Record<string, string>
    const todos = data.acts.flatMap(a => a.steps.flatMap(s => s.todo ?? []))
    expect(todos.filter(t => !dict[t.zh!])).toEqual([])
    const out = localizeGuide(data, dict)
    expect(out.lines).toBe(data.lines)
    expect(out.acts[0].steps.find(s => s.todo)!.todo![0].zh).toBe(dict[todos[0].zh!])
  })
  it('小卡:縮小鈕 / 勾選框只在懸浮選單開著時能點;三語字串齊', () => {
    const card = read('renderer/src/web/overlay/GuideCard.vue')
    expect(card).toMatch(/v-if="interactive" type="button" class="gd-fold"/)
    expect(card).toMatch(/\.gd \{[^}]*pointer-events: none/)
    for (const f of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const m = JSON.parse(read(`renderer/src/i18n/${f}.json`)).ppz
      for (const k of ['mode', 'mode_simple', 'mode_full', 'mode_simple_note', 'mode_full_note', 'todo_help', 'todo_perm', 'todo_opt', 'todo_none', 'collapse', 'expand']) expect(m.guide[k], `${f}.${k}`).toBeTruthy()
      expect(m.hk.guide_toggle, f).toBeTruthy()
    }
  })
})

// 章節助手待辦打勾的 renderer 端:回讀 → 每個角色的進度與打勾、回讀期間的新事件不漏不重、手動覆寫、換角色、小卡三種樣子的接線
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { AppConfig } from '../src/web/Config'
import { defaultGuideConfig, normGuideConfig } from '../src/web/overlay/guide-config'
import { guideAction, guideArea, guideData, guideJumpAct, guideOffRoute, guideProgress, localizeGuide } from '../src/web/overlay/guide-state'
import { guideBlockTodos, guideChar, guideChars, guideLogEvent, pickGuideChar, resetGuide, setGuideTodo, syncGuideLog } from '../src/web/overlay/guide-todo'
import { hotkeySlots } from '../src/web/settings/hotkey-conflicts'
import type { GuideData } from '../../core/src/campaign/guide'
import { todoRev, type GuideLogEvent } from '../../core/src/campaign/todo'
import type { GuideLogReplay, GuideLogRequest } from '../../ipc/types'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')
const data = JSON.parse(read('data/poe2/campaign/guide.json')) as GuideData

let pos = 0
const T = (n: number) => `2026/12/12 04:${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
const area = (a: string): GuideLogEvent => ({ k: 'area', area: a, pos: ++pos, at: T(pos) })
const login = (a: string): GuideLogEvent => ({ k: 'area', area: a, login: pos, pos: ++pos, at: T(pos) })
const points = (): GuideLogEvent => ({ k: 'points', set: false, pos: ++pos, at: T(pos) })
const lv = (name: string, level: number, cls = '刺客'): GuideLogEvent => ({ k: 'level', name, cls, level, pos: ++pos, at: T(pos) })

/** 假的 Client.txt:整份事件;照 `from` 接續,跟 main 的 readGuideLog 一樣 */
let log: GuideLogEvent[] = []
let requests: GuideLogRequest[] = []
const answer = (q: GuideLogRequest): GuideLogReplay => {
  const i = q.from?.head === 'H' ? log.findIndex(e => e.k === 'area' && e.login === q.from!.pos) : -1
  return { events: i === -1 ? log : log.slice(i), upTo: pos, head: 'H', full: i === -1, atLogin: false }
}
let reply: (q: GuideLogRequest) => Promise<GuideLogReplay | null>
const flush = async () => { await nextTick(); await new Promise(resolve => setTimeout(resolve, 0)) }
const c = () => AppConfig().campaignGuide
const done = () => guideBlockTodos.value.filter(x => x.done).map(x => x.text!.zh)
const RAVEN = '鴉鈴：2 點天賦點'
const toRaven = () => 'G1_town G1_2 G1_4 G1_5 G1_6 G1_7 G1_8 G1_11'.split(' ').map(area)

beforeEach(async () => {
  pos = 0
  log = []
  requests = []
  reply = async () => null
  ;(globalThis as unknown as { window: unknown }).window = { host: { readGuideLog: (q: GuideLogRequest) => { requests.push(q); return reply(q) } } }
  AppConfig().game = 'poe2'
  AppConfig().overlayMode = true
  AppConfig().campaignGuide = { ...defaultGuideConfig(), enabled: true }
  guideData.value = data
  await flush()
  reply = async q => answer(q)
  requests = []
})

describe('自動打勾', () => {
  it('回讀補上程式沒開時的進度:區域、天賦點、等級', async () => {
    log = [login('G1_1'), lv('甲', 2), ...toRaven(), points(), lv('甲', 13)]
    await syncGuideLog()
    expect(data.acts[0].steps[guideProgress()!.i].area).toBe('G1_11')
    expect(done()).toContain(RAVEN)
    expect(c()).toMatchObject({ charName: '甲', charLevel: 13 })
  })
  it('另開一隻:小卡換成新角色從頭;切回原本那隻,進度與打勾都還在', async () => {
    log = [login('G1_1'), lv('甲', 2), ...toRaven(), points()]
    await syncGuideLog()
    guideLogEvent(login('G1_1'))
    expect(guideChar.value).toMatchObject({ name: null, level: 1 })
    expect(guideProgress()).toEqual({ act: 1, i: 0 })
    expect(c().charLevel).toBe(1)
    guideLogEvent(lv('乙', 2, '僧侶'))
    guideLogEvent(area('G1_town'))
    expect(guideChars.value.map(x => x.name)).toEqual(['乙', '甲'])
    // 猜成乙(最近玩、停在同一個城鎮);甲升級 → 小卡換回甲
    guideLogEvent(login('G1_town'))
    guideLogEvent(area('G1_11'))
    expect(guideChar.value!.name).toBe('乙')
    expect(done()).not.toContain(RAVEN)
    guideLogEvent(lv('甲', 14))
    expect(guideChar.value!.name).toBe('甲')
    expect(data.acts[0].steps[guideProgress()!.i].area).toBe('G1_11')
    expect(done()).toContain(RAVEN)
    expect(guideChars.value.find(x => x.name === '乙')!.auto).toHaveLength(1)
  })
  it('自己選角色:這次登入改算給它', async () => {
    log = [login('G1_1'), lv('甲', 2), ...toRaven(), points(), login('G1_1'), lv('乙', 2), area('G1_town'), login('G1_town'), area('G1_11')]
    await syncGuideLog()
    expect(guideChar.value!.name).toBe('乙')
    pickGuideChar(guideChars.value.find(x => x.name === '甲')!.id)
    expect(done()).toContain(RAVEN)
    expect(c().charName).toBe('甲')
  })
  it('第二次回讀從上次登入接續,結果不變;記錄檔換掉也不丟角色', async () => {
    log = [login('G1_1'), lv('甲', 2), ...toRaven(), login('G1_town'), area('G1_11'), points()]
    await syncGuideLog()
    const before = JSON.stringify(c().todo.poe2)
    requests = []
    await syncGuideLog()
    expect(requests[0].from).toEqual({ pos: 10, head: 'H' })
    expect(requests[0].names).toEqual(['甲'])
    expect(JSON.stringify(c().todo.poe2)).toBe(before)
    log = [login('G1_town'), area('G1_11')]
    reply = async () => ({ events: log, upTo: pos, head: 'NEW', full: true, atLogin: false })
    await syncGuideLog()
    expect(guideChars.value).toHaveLength(1)
    expect(done()).toContain(RAVEN)
  })
  it('回讀停在選角畫面:下一個區域當成登入', async () => {
    log = [login('G1_1'), lv('甲', 2), ...toRaven()]
    reply = async q => ({ ...answer(q), atLogin: true })
    await syncGuideLog()
    guideLogEvent(area('G1_1'))
    expect(guideChar.value).toMatchObject({ name: null, level: 1 })
  })
  it('回讀期間收到的新事件:已經讀到的不重算、沒讀到的補上;進新區域小卡跟上', async () => {
    log = [login('G1_1'), lv('甲', 2), ...toRaven()]
    let release = () => {}
    reply = q => new Promise(resolve => { const r = answer(q); release = () => { resolve(r) } })
    const p = syncGuideLog()
    guideLogEvent({ ...points(), pos: 5 })
    release()
    await p
    expect(done()).not.toContain(RAVEN)
    const q = syncGuideLog()
    guideLogEvent(points())
    guideLogEvent(area('G1_12'))
    release()
    await q
    expect(guideChar.value!.auto).toContain(guideCharKey(RAVEN))
    expect(data.acts[0].steps[guideProgress()!.i].area).toBe('G1_12')
    expect(guideOffRoute.value).toBeNull()
  })
  it('遊戲沒開 = 照存檔;手動勾 / 取消自動勾的都記住', async () => {
    log = [login('G1_1'), lv('甲', 2), ...toRaven(), points()]
    await syncGuideLog()
    const raven = guideBlockTodos.value.find(x => x.text!.zh === RAVEN)!
    setGuideTodo([raven.key], false)
    expect(done()).not.toContain(RAVEN)
    reply = async () => null
    await syncGuideLog()
    expect(done()).not.toContain(RAVEN)
    setGuideTodo([raven.key], true)
    expect(guideChar.value!.manual).toEqual({})
    expect(normGuideConfig(JSON.parse(JSON.stringify(c()))).todo).toEqual(c().todo)
  })
  it('一個角色都還不認得(沒有記錄)也能手動打勾', async () => {
    reply = async () => null
    await syncGuideLog()
    const x = guideBlockTodos.value[0]
    setGuideTodo([x.key], true)
    expect(guideBlockTodos.value[0].done).toBe(true)
  })
  it('換介面語言(簡中換字)不清掉手動勾的', async () => {
    log = [login('G1_1'), lv('甲', 2), area('G1_town')]
    await syncGuideLog()
    setGuideTodo(['1:2:0'], true)
    guideData.value = localizeGuide(data, JSON.parse(read('renderer/src/i18n/cmn-Hans.guide.poe2.json')) as Record<string, string>)
    await flush()
    guideData.value = data
    await flush()
    expect(c().todo.poe2.rev).toBe(todoRev(data))
    expect(guideChar.value!.manual).toEqual({ '1:2:0': true })
  })
  it('自己跳章:接著算、重開也一樣,不影響別的角色', async () => {
    log = [login('G1_1'), lv('甲', 2), area('G1_town'), login('G1_1'), lv('乙', 2), area('G1_town')]
    await syncGuideLog()
    const other = JSON.stringify(guideChars.value.find(x => x.name === '甲'))
    guideJumpAct(4)
    guideLogEvent({ ...area('G4_2_1'), at: '2099/01/01 00:00:00' })
    const at = guideProgress()
    expect(at?.act).toBe(4)
    log.push({ ...area('G4_2_1'), at: '2099/01/01 00:00:00' })
    await syncGuideLog()
    expect(guideProgress()).toEqual(at)
    expect(JSON.stringify(guideChars.value.find(x => x.name === '甲'))).toBe(other)
  })
  it('從第 1 章開始:只清目前角色;重讀也不會跑回來', async () => {
    log = [login('G1_1'), lv('甲', 2), ...toRaven(), points(), login('G1_1'), lv('乙', 2), ...toRaven(), points()]
    await syncGuideLog()
    resetGuide()
    await syncGuideLog()
    expect(guideChar.value).toMatchObject({ name: '乙', auto: [], step: { act: 1, i: 0 } })
    expect(guideChars.value.find(x => x.name === '甲')!.auto.length).toBeGreaterThan(3)
  })
  it('回讀途中換遊戲 / 關掉:結果丟掉,另一代不動', async () => {
    log = [login('G1_1'), area('G1_town')]
    let release = () => {}
    reply = q => new Promise(resolve => { release = () => { resolve(answer(q)) } })
    const p = syncGuideLog()
    AppConfig().game = 'poe1'
    release()
    await p
    expect(c().todo.poe1).toEqual(defaultGuideConfig().todo.poe1)
    expect(c().step).toBeNull()
  })
  it('改別的設定(整個 campaignGuide 物件換掉)不重讀;改路線選項才重讀', async () => {
    AppConfig().campaignGuide = { ...c(), fontSize: 20 }
    await flush()
    expect(requests).toHaveLength(0)
    AppConfig().campaignGuide = { ...c(), leagueStart: !c().leagueStart }
    await flush()
    expect(requests).toHaveLength(1)
  })
  it('瀏覽器預覽端換角色 / 打勾 → 這邊跟著換', async () => {
    log = [login('G1_1'), lv('甲', 2), ...toRaven(), points(), login('G1_1'), lv('乙', 2), area('G1_town')]
    await syncGuideLog()
    const jia = guideChars.value.find(x => x.name === '甲')!.id
    AppConfig().campaignGuide = { ...c(), todo: { ...c().todo, poe2: { ...structuredClone(JSON.parse(JSON.stringify(c().todo.poe2))), cur: jia } } }
    await flush()
    expect(c().charName).toBe('甲')
    // 正在玩的(記錄裡看得到名字)是乙:只是看甲,遊戲有動靜就回來
    guideLogEvent(area('G1_2'))
    expect(guideChar.value!.name).toBe('乙')
    expect(guideChars.value.find(x => x.name === '甲')!.level).toBe(2)
  })
})
const guideCharKey = (zh: string): string => {
  for (const a of data.acts) for (const [i, s] of a.steps.entries()) { const n = s.todo?.findIndex(t => t.zh === zh) ?? -1; if (n !== -1) return `${a.act}:${i}:${n}` }
  throw new Error(zh)
}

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
  it('小卡:縮小鈕 / 角色選單只在懸浮選單開著時能點;三語字串齊', () => {
    const card = read('renderer/src/web/overlay/GuideCard.vue')
    expect(card).toMatch(/v-if="interactive" type="button" class="gd-fold"/)
    expect(card).toMatch(/<select v-if="interactive" :value="guideChar\?\.id"/)
    expect(card).toMatch(/\.gd \{[^}]*pointer-events: none/)
    for (const f of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const m = JSON.parse(read(`renderer/src/i18n/${f}.json`)).ppz
      for (const k of ['mode', 'mode_simple', 'mode_full', 'mode_simple_note', 'mode_full_note', 'todo_help', 'todo_perm', 'todo_opt', 'todo_none', 'collapse', 'expand', 'char', 'char_new', 'char_unknown', 'char_help']) expect(m.guide[k], `${f}.${k}`).toBeTruthy()
      expect(m.hk.guide_toggle, f).toBeTruthy()
    }
  })
})

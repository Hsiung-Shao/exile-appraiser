// 章節助手待辦自動打勾:句型 → 事件、事件 → 哪些待辦完成(真實路線資料 + 照使用者 Client.txt 時間軸整理的事件;不含聊天與角色名)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseAreaLine } from '../src/speedrun/client-log'
import { flattenGuide, type GuideData } from '../src/campaign/guide'
import { createTodoFolder, foldTodo, normLine, parseTodoLine, statOf, todoItems, todoLineTexts, todoRev, type GuideLogEvent, type TodoSeed } from '../src/campaign/todo'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const load = (g: string) => JSON.parse(fs.readFileSync(path.join(root, `data/${g}/campaign/guide.json`), 'utf8')) as GuideData
const g1 = load('poe1'); const g2 = load('poe2')
const setup = (g: GuideData) => {
  const steps = flattenGuide(g, { leagueStart: true, bandit: 'kill', library: false })
  const items = todoItems(g, steps)
  const name = (key: string) => { const it = items.find(x => x.key === key)!; return it.text?.zh ?? `${steps[it.idx].step.area} ${steps[it.idx].step.p.map(p => p.zh).join(' ')}` }
  return { steps, items, name, run: (ev: GuideLogEvent[], o?: TodoSeed) => { const f = foldTodo(g, steps, items, ev, o); return { ...f, names: [...f.done].map(name) } } }
}
let clock = 0
const at = () => `2026/12/12 ${String(Math.floor(clock / 3600)).padStart(2, '0')}:${String(Math.floor(clock / 60) % 60).padStart(2, '0')}:${String(clock++ % 60).padStart(2, '0')}`
const area = (a: string): GuideLogEvent => ({ k: 'area', area: a, pos: clock, at: at() })
const areas = (s: string) => s.split(' ').map(area)
/** PoE2:同一秒兩行 */
const pair = (): GuideLogEvent[] => { const t = at(); return [{ k: 'points', set: false, pos: 0, at: t }, { k: 'points', set: true, pos: 0, at: t }] }
const pre = '2026/12/12 04:50:14 1169567156 3ef23181 [INFO Client 43208] '

describe('同一張支線圖有兩個入口(第 5 章逸樂之窟)', () => {
  const { run } = setup(g2)
  const door = '側門進逸樂之窟：2 點武器套裝天賦點'; const later = '逸樂之窟的入口：2 點武器套裝天賦點'
  // 失敗代表:側門打過的人走到地窖迴廊,還會看到一條叫他再去一次的待辦
  it('從側門打過 → 地窖迴廊那條也算完成', () => {
    expect(run(areas('G5_9 G5_10 G5_4 G5_10 G5_11 G5_12')).names).toEqual(expect.arrayContaining([door, later]))
  })
  it('進度未知時第一個進的就是逸樂之窟 → 後面那條也算完成', () => {
    expect(run(areas('G5_4 G5_10 G5_11 G5_12')).names).toContain(later)
  })
  it('從地窖迴廊進去 → 打勾;兩邊都沒進去 → 都不打勾', () => {
    expect(run(areas('G5_9 G5_10 G5_11 G5_12 G5_4')).names).toContain(later)
    const none = run(areas('G5_9 G5_10 G5_11 G5_12 G5_13')).names
    expect(none).not.toContain(later)
    expect(none).not.toContain(door)
  })
})

describe('Client.txt 句型', () => {
  const p = (s: string) => parseTodoLine(pre + s, t => t === normLine('終於……團聚了……'))
  it('獎勵訊息(兩語)', () => {
    expect(p(': 你得到了 2 點天賦點數。')).toEqual({ k: 'points', set: false })
    expect(p(': 你得到了 2 點武器套裝天賦點數。\r')).toEqual({ k: 'points', set: true })
    expect(p(': You have received a Passive Skill Point.')).toEqual({ k: 'points', set: false })
    expect(p(': You have received 2 Weapon Set Passive Skill Points.')).toEqual({ k: 'points', set: true })
    expect(p(': (+2 從 終結饑荒)')).toEqual({ k: 'quest', name: '終結饑荒' })
    expect(p(': (+0 從 與盜賊們打交道)')).toBeNull()
    expect(p(': 工藝配方已解鎖')).toEqual({ k: 'craft' })
    expect(p(': 你已獲得經驗值。')).toEqual({ k: 'stat', stat: 'xp' })
    expect(p(': Someone已獲得+30[Spirit|精魂]。')).toEqual({ k: 'stat', stat: 'spirit' })
    expect(p(': Someone has received +10% to [Resistances|Cold Resistance].')).toEqual({ k: 'stat', stat: 'cold' })
  })
  it('不是劇情獎勵的不算', () => {
    for (const s of ['你得到了 1 點天賦重置點數。', '你收到 1 點輿圖天賦點。', '你已獲得3點深淵輿圖天賦點數。', 'Someone已獲得 1 點創世之樹傳奇物品技能點。']) expect(p(`: ${s}`), s).toBeNull()
    expect(statOf('增加25%[StunThreshold|暈眩門檻]')).toBe('draught')
  })
  it('玩家聊天不會中;台詞只留要找的', () => {
    expect(p('Someone: 你得到了 2 點天賦點數。')).toBeNull()
    expect(p('#Someone: 終於……團聚了……')).toBeNull()
    expect(p('@From Someone: 終於……團聚了……')).toBeNull()
    expect(p('#Someone: [INFO Client 1] : 你得到了 2 點天賦點數。')).toBeNull()
    expect(parseAreaLine(pre + '#Someone: Generating level 1 area "G1_1" with seed 1')).toBeNull()
    expect(parseAreaLine(pre + '#Someone: [DEBUG Client 1] Generating level 1 area "G1_1" with seed 1')).toBeNull()
    expect(p('政務官．德雷文: 終於……團聚了……')).toEqual({ k: 'line', text: '終於……團聚了……' })
  })
})

describe('PoE2 自動打勾', () => {
  const s = setup(g2)
  const act1 = 'G1_1 G1_town G1_2 G1_4 G1_5 G1_6 G1_7 G1_8 G1_11 G1_12'
  it('天賦點訊息沒帶任務名:這一區沒有就配給最近走過、還沒拿的', () => {
    const r = s.run([...areas(act1), ...pair(), ...areas('G1_13_1 G1_13_2 G1_14 G1_15 G1_town'), ...pair()])
    expect(r.names.filter(n => /天賦點/.test(n))).toEqual(['鴉鈴：2 點天賦點', '魯特琴交給烏娜：2 點天賦點'])
  })
  it('進到打完才進得去的下一區 = 打完了;永久獎勵不因為走過去就打勾', () => {
    const r = s.run(areas(act1))
    expect(r.names).toContain('農場主人（浮腫米勒）')
    expect(r.names).toContain('換符文尖刺，解放黑衣幽魂')
    const perm = new Set(s.items.filter(x => x.k === 'perm').map(x => x.key))
    expect([...r.done].filter(k => perm.has(k))).toEqual([])
  })
  it('頭目台詞', () => {
    const r = s.run([...areas('G1_1 G1_town G1_2 G1_4 G1_5 G1_6 G1_7'), { k: 'line', text: normLine(g2.lines!.BitterGuyDeath.zh!), pos: 0, at: at() }])
    expect(r.names).toEqual(expect.arrayContaining(['政務官．德雷文', '配偶．阿席妮雅', '守墓者：拿戒指']))
  })
  // 第四章 1.0(2026-12-25 使用者回報;順序與台詞照使用者 12/12 的 Client.txt)
  it('第四章:武器部件照「第幾個」說話、不分島 → 只勾人所在的那一區;先去過的阿拉塔斯 / 尼加卡努不算做完', () => {
    const say = (id: string): GuideLogEvent => ({ k: 'line', text: normLine(g2.lines![id].zh!), pos: clock, at: at() })
    const piece = (n: string) => say(`SinA4_Wild_${n}PieceAfterConvo`)
    const act4 = (r: { done: Set<string> }) => [...r.done].filter(k => k.startsWith('4:')).map(k => { const it = s.items.find(x => x.key === k)!; return `${s.steps[it.idx].step.area} ${it.text!.zh}` })
    const toSiren = [
      ...areas('G4_town G4_1_1 G4_1_2'), say('Matiki_Wild_Krutog_OpenCage_Random'), ...areas('G4_town G4_4_1 G4_4_2 G4_4_3 G4_4_1 G4_8a G4_town G4_11_1a G4_3_1 G4_3_2'),
      say('SirenBoss_Death_01'), piece('First')
    ]
    const siren = act4(s.run(toSiren))
    expect(siren).toEqual(expect.arrayContaining(['G4_1_2 克魯托克', 'G4_1_2 打開牢籠救出馬提奇', 'G4_1_2 回城跟馬提奇講話', 'G4_3_2 海妖．黛莫拉', 'G4_3_2 武器部件交給黑衣幽魂']))
    for (const x of ['G4_5_2 囚犯，武器部件交給黑衣幽魂', 'G4_7 天之禍殃，武器部件交給黑衣幽魂', 'G4_7 回城跟黑衣幽魂、瑪寇魯講話', 'G4_8a 跟著傳道士進教堂', 'G4_10 回家前往尼加卡努']) expect(siren).not.toContain(x)
    // 走去伯勞鳥之島 ≠ 監獄打完
    expect(act4(s.run([...toSiren, ...areas('G4_town G4_5_1 G4_5_2 G4_town G4_7')]))).not.toContain('G4_5_2 囚犯，武器部件交給黑衣幽魂')
    const all = act4(s.run([
      ...toSiren, ...areas('G4_town G4_5_1 G4_5_2'), piece('Second'), ...areas('G4_town G4_7'), piece('Third'),
      ...areas('G4_town G4_8b'), say('Lorandis_Wild_Church_One'), ...areas('G4_10'), say('TwilightOverlordBoss_Death'), ...areas('G4_town G4_11_1b'), say('RhodriA4_Wild_NgakanuHostile')
    ]))
    expect(all).toEqual(expect.arrayContaining(['G4_5_2 囚犯，武器部件交給黑衣幽魂', 'G4_7 天之禍殃，武器部件交給黑衣幽魂', 'G4_7 回城跟黑衣幽魂、瑪寇魯講話', 'G4_8a 跟著傳道士進教堂', 'G4_10 回家前往尼加卡努']))
    // 換順序跑也一樣:第一個部件在伯勞鳥之島拿
    const shrike = act4(s.run([...areas('G4_town G4_2_1 G4_2_2 G4_town G4_7'), piece('First')]))
    expect(shrike).toContain('G4_7 天之禍殃，武器部件交給黑衣幽魂')
    expect(shrike).not.toContain('G4_3_2 武器部件交給黑衣幽魂')
  })
  it('終局地圖裡得到的點數不算', () => {
    expect(s.run([...areas(act1 + ' MapHiddenGrotto'), ...pair()]).names.filter(n => /天賦點/.test(n))).toEqual([])
  })
  it('同一隻重進起點(實例重開):進度照留', () => {
    expect(s.run([...areas(act1), ...pair(), area('G1_1')]).names).toContain('鴉鈴：2 點天賦點')
  })
  it('最後一個任務在終局城鎮交付(12/13 實際記錄的順序):照樣算', () => {
    const ptr = s.steps.findIndex(x => x.step.area === 'G6_5')
    const before = s.items.filter(x => x.idx < ptr && x.d.includes('points')).map(x => x.key)
    const r = s.run([area('G6_5'), ...pair(), ...areas('G6_6_1 G6_6_2 G_Endgame_Town'), ...pair()], { done: before, ptr })
    expect(r.names).toEqual(expect.arrayContaining(['專精之書：2 點武器套裝天賦點', '高地神塔找多里亞尼：2 點武器套裝天賦點']))
  })
  it('從存檔接下去:已經拿過的不再配', () => {
    const raven = s.items.find(x => x.text?.zh?.startsWith('鴉鈴'))!
    const ptr = s.steps.findIndex(x => x.step.area === 'G1_12')
    expect(s.run(pair(), { done: [raven.key], ptr }).done.size).toBe(1)
  })
  it('資料:永久獎勵只用「拿到了」的訊號;台詞都找得到、不共用', () => {
    for (const it of s.items) {
      if (it.k === 'perm') expect(it.d.every(d => /^(points|stat:)/.test(d)), it.key).toBe(true)
      for (const d of it.d) if (d.startsWith('line:')) expect(g2.lines![d.slice(5)], d).toBeTruthy()
    }
    const t = todoLineTexts(g2)
    expect(new Set(t).size).toBe(t.length)
    expect(t.every(x => x.length >= 4 && !x.includes('Audio/'))).toBe(true)
  })
})

describe('PoE1 自動打勾', () => {
  const s = setup(g1)
  it('走到下一區 = 走路那一步完成;沒回城直接走、章節交界同一區分兩塊都要算', () => {
    const r = s.run(areas('1_1_1 1_1_town 1_1_2 1_1_3 1_1_4_1 1_1_5 1_1_6 1_1_7_1 1_1_7_2 1_1_8 1_1_9 1_1_11_1 1_1_11_2 1_2_1'))
    expect(r.names.some(n => n.startsWith('1_1_11_1 怨忿之窟深處'))).toBe(true)
    expect(r.names.some(n => n.startsWith('1_1_11_2') && n.includes('莫薇兒'))).toBe(true)
    expect(r.names.some(n => n === '1_1_11_2 南部森林')).toBe(true)
  })
  it('/passives 逐條清單直接對任務名', () => {
    const r = s.run([area('1_1_1'), { k: 'quest', name: '終結饑荒', pos: 0, at: at() }, { k: 'quest', name: '戰爭之父', pos: 0, at: at() }])
    expect(r.names.some(n => n.includes('終結饑荒'))).toBe(true)
    expect(r.names.some(n => n.includes('戰爭之父'))).toBe(true)
  })
  it('沙瀑女王交付兩次:只有最後一次是永久獎勵', () => {
    const q = s.items.filter(x => s.steps[x.idx].step.q?.id === 'a9q5')
    expect(q.map(x => x.k ?? null)).toEqual([null, 'perm'])
    const ids = s.items.filter(x => x.quest).map(x => x.quest)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('離記錄位置很遠(換另一隻角色玩):獎勵不配到前面的;小卡跳過去之後才接著算', () => {
    const f = createTodoFolder(g1, s.steps, s.items)
    for (const e of areas('1_1_1 1_1_town 1_1_2 1_2_1 2_7_town 2_7_4')) f.apply(e)
    f.apply({ k: 'points', set: false, pos: 0, at: at() })
    expect([...f.state.done].filter(k => s.items.find(x => x.key === k)!.quest)).toEqual([])
    f.moveTo(s.steps.findIndex(x => x.step.area === '2_7_4'))
    f.apply({ k: 'points', set: false, pos: 0, at: at() })
    expect([...f.state.done].filter(k => s.items.find(x => x.key === k)!.quest)).toHaveLength(1)
  })
  it('給天賦點的任務:23 個都有訊號', () => {
    expect(s.items.filter(x => x.quest).length).toBeGreaterThanOrEqual(23)
    expect(s.items.filter(x => x.quest).every(x => x.d.includes('points') && x.k === 'perm')).toBe(true)
  })
})

it('資料版本:只看結構,改錯字 / 簡中換字不清掉玩家勾的;待辦增減才算改版', () => {
  const g = structuredClone(g2)
  const s = g.acts[0].steps.find(x => x.todo)!
  s.todo![0].en += '!'
  expect(todoRev(g)).toBe(todoRev(g2))
  s.todo!.push({ en: 'x', zh: 'x' })
  expect(todoRev(g)).not.toBe(todoRev(g2))
})

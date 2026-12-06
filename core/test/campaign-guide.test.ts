// 2026-12-06 章節助手:路線資料(data/poe1/campaign/guide.json)與純函式。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  blockEnd, blockStart, classOf, flattenGuide, indexOfRef, locate, nextBlock, nextStop, prevBlock, questReward, stepActive, stepParts, stepText,
  type GuideData, type GuideOptions
} from '../src/campaign/guide'
import { parseLevelLine } from '../src/speedrun/client-log'
import { gemLabel, gemPlan, gemSearchStrings, parsePobXml, pobCodeBytes, stepKey } from '../src/campaign/guide'
import zlib from 'node:zlib'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const g = JSON.parse(fs.readFileSync(path.join(root, 'data/poe1/campaign/guide.json'), 'utf8')) as GuideData
const DEF: GuideOptions = { leagueStart: true, bandit: 'kill', library: false }

describe('資料完整', () => {
  it('D1 十章都有步驟;每步的句型、區域、任務都對得到,佔位數 = token 數', () => {
    expect(g.acts.map(a => a.act)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    for (const a of g.acts) {
      expect(a.steps.length, `act ${a.act}`).toBeGreaterThan(10)
      for (const s of a.steps) {
        const tpl = g.templates[s.t]
        expect(tpl, s.t).toBeTruthy()
        expect(g.areas[s.area], s.area).toBeTruthy()
        if (s.q) expect(g.quests[s.q.id], s.q.id).toBeTruthy()
        for (const lang of ['en', 'zh'] as const) {
          const holes = new Set([...tpl[lang].matchAll(/\{(\d+)\}/g)].map(m => Number(m[1])))
          expect(holes.size, `${s.t} ${lang}`).toBe(s.p.length)
        }
      }
    }
  })
  it('D2 繁中名稱取自 GGPK:區域 / 任務幾乎都有繁中;七個基礎職業都有', () => {
    const areas = Object.values(g.areas)
    expect(areas.filter(a => a.zh).length).toBe(areas.length)
    const quests = Object.values(g.quests)
    expect(quests.filter(q => q.zh).length).toBe(quests.length)
    expect(Object.keys(g.classes).sort()).toEqual(['Duelist', 'Marauder', 'Ranger', 'Scion', 'Shadow', 'Templar', 'Witch'])
  })
})

describe('步驟文字與獎勵', () => {
  it('T1 第一步:中英句型 + GGPK 名稱', () => {
    const s = g.acts[0].steps[0]
    expect(stepText(g, s, 'en')).toBe('Find and kill Hillock')
    expect(stepText(g, s, 'cmn-Hant')).toBe('找到並擊殺 西拉克')
  })
  it('T2 繁中每一步都沒有英文(2026-12-06 使用者回報);路線泛稱取 GGPK 同組物品的共同字', () => {
    const steps = g.acts.flatMap(a => a.steps)
    const latin = steps.map(s => stepText(g, s, 'cmn-Hant')).filter(x => /[A-Za-z]{2,}/.test(x))
    expect(latin).toEqual([])
    expect(steps.map(s => stepText(g, s, 'cmn-Hant'))).toEqual(expect.arrayContaining(['找到 3 個 雕紋', '找到 1 個 半身像', '選擇 眾神殿']))
    const pantheon = steps.find(s => s.p.some(p => p.en === 'Pantheons'))!
    expect(stepText(g, pantheon, 'en')).toBe('Select Pantheons')
  })
  it('T3 交付任務的獎勵:天賦點、盜賊屬性(取自 stats 資料)、依職業的寶石', () => {
    const dweller = questReward(g, { id: 'a1q7' }, null, 'cmn-Hant')!
    expect(dweller.skill).toBe(1)
    const enemy = questReward(g, { id: 'a1q1' }, 'Witch', 'cmn-Hant')!
    expect(enemy.items!.length).toBeGreaterThan(2)
    expect(enemy.items!.every(x => x.gem)).toBe(true)
    expect(questReward(g, { id: 'a1q1' }, null, 'cmn-Hant')!.items).toBeNull()
    // 不同職業的選項不同
    const marauder = questReward(g, { id: 'a1q1' }, 'Marauder', 'en')!.items!.map(x => x.name)
    const witch = questReward(g, { id: 'a1q1' }, 'Witch', 'en')!.items!.map(x => x.name)
    expect(marauder).not.toEqual(witch)
    const bandit = g.quests.a2q2
    if (bandit?.stats) expect(bandit.stats[0].zh).toBe('+15% 全部元素抗性')
  })
  it('T4 指定獎勵選項時只算那一個(a1q2 / a1q2b)', () => {
    const all = questReward(g, { id: 'a1q2' }, 'Witch', 'en')
    const b = questReward(g, { id: 'a1q2', offer: 'a1q2b' }, 'Witch', 'en')
    if (all?.items && b?.items) expect(b.items.length).toBeLessThanOrEqual(all.items.length)
  })
})

describe('社群提示', () => {
  it('H1 每則提示都有繁中、沒有英文(聊天指令 /passives 除外);名稱照 GGPK', () => {
    const subs = g.acts.flatMap(a => a.steps).flatMap(s => s.sub ?? [])
    expect(subs.length).toBeGreaterThan(150)
    expect(subs.filter(h => !h.zh || /[A-Za-z]{2,}/.test(h.zh.replace('/passives', '')))).toEqual([])
    const zh = new Set(subs.map(h => h.zh))
    for (const x of ['3 個恐喙鳥巢之間有小溪相連', '擊殺 ↙ 島上的那群怪物,拿 紋身', '在中央有坑的房間,往 ↙ 或 ↗ 找有 已汙染傳奇 的側間']) expect(zh.has(x), x).toBe(true)
    expect(subs.find(h => h.en.startsWith("Interact with the switch"))!.zh).toContain('藏匿的寶石:費斯特之鏡')
  })
})

describe('分色與下一站', () => {
  it('K1 分段串起來 = stepText(全部步驟、兩語);名稱帶種類', () => {
    for (const s of g.acts.flatMap(a => a.steps)) {
      for (const lang of ['en', 'cmn-Hant'] as const) expect(stepParts(g, s, lang).map(x => x.text).join('')).toBe(stepText(g, s, lang))
    }
    expect(stepParts(g, g.acts[0].steps[0], 'cmn-Hant')).toEqual([{ text: '找到並擊殺 ' }, { text: '西拉克', k: 'kill' }])
    const kinds = new Set(g.acts.flatMap(a => a.steps).flatMap(s => s.p.map(p => p.k)))
    for (const k of ['kill', 'area', 'waypoint', 'item', 'quest']) expect(kinds.has(k as never), k).toBe(true)
  })
  it('K2 下一站 = 下一個換了區域的塊;章節交界的同區塊跳過;最後一塊 = null', () => {
    const steps = flattenGuide(g, DEF)
    expect(nextStop(steps, 0)).toEqual({ area: steps[blockEnd(steps, 0) + 1].step.area, act: 1 })
    for (let i = 0; i < steps.length; i = blockEnd(steps, i) + 1) {
      const n = nextStop(steps, i)
      if (n) expect(n.area).not.toBe(steps[i].step.area)
    }
    const last = blockStart(steps, steps.length - 1)
    expect(nextStop(steps, last)).toBeNull()
    // 第 1 章最後一塊(Merveil)的下一站是第 2 章的區域
    const end1 = steps.map(s => s.act).lastIndexOf(1)
    expect(nextStop(steps, end1)!.act).toBe(2)
  })
})

describe('路線條件', () => {
  it('C1 #ifdef / #ifndef', () => {
    const s = { area: 'x', t: 'x', p: [], cond: ['LEAGUE_START', '!BANDIT_KILL'] }
    expect(stepActive(s, new Set(['LEAGUE_START']))).toBe(true)
    expect(stepActive(s, new Set(['LEAGUE_START', 'BANDIT_KILL']))).toBe(false)
    expect(stepActive({ area: 'x', t: 'x', p: [] }, new Set())).toBe(true)
  })
  it('C2 盜賊選擇只留一種分支;開季路線步驟較多', () => {
    const kill = flattenGuide(g, DEF)
    const alira = flattenGuide(g, { ...DEF, bandit: 'alira' })
    expect(kill.length).not.toBe(alira.length)
    expect(flattenGuide(g, { ...DEF, leagueStart: false }).length).toBeLessThan(kill.length)
    for (const s of kill) expect(s.step.cond?.some(c => c.startsWith('BANDIT_') && c !== 'BANDIT_KILL') ?? false).toBe(false)
  })
})

describe('進度', () => {
  const steps = flattenGuide(g, DEF)
  const starts: number[] = []
  for (let i = 0; i < steps.length; i = blockEnd(steps, i) + 1) starts.push(i)

  it('P1 照路線依序進入每個區域 → 每次都正好到下一個區域塊(整條路線,不跳、不脫離)', () => {
    let p = 0
    for (const b of starts.slice(1)) {
      // 章節交界:新一章第一塊沿用上一章最後的區域(「➞ 前往下一章」),人沒有換區域 → 不會有進入事件
      if (steps[b].step.area === steps[b - 1].step.area) {
        expect(steps[b].act).toBe(steps[b - 1].act + 1)
        continue
      }
      const at = locate(steps, p, steps[b].step.area)
      expect(at, `${steps[b].act}-${steps[b].i} ${steps[b].step.area}`).toBe(b)
      p = at!
    }
  })
  it('P2 同一區重進不動;路線外的區域 = null;回頭進上一區 → 往前找', () => {
    const p = starts[5]
    expect(locate(steps, p, steps[p].step.area)).toBe(p)
    expect(locate(steps, p, 'MapWorldsBogus')).toBeNull()
    // 回頭:找一個上一塊的區域在往後 80 步內不再出現的位置(否則往後找會先中)
    const k = starts.findIndex((b, n) => n > 0 && !steps.slice(b, b + 81).some(s => s.step.area === steps[starts[n - 1]].step.area))
    expect(k).toBeGreaterThan(0)
    expect(locate(steps, starts[k], steps[starts[k - 1]].step.area)).toBe(starts[k - 1])
  })
  it('P3 上一區 / 下一區 / 塊的起點', () => {
    expect(nextBlock(steps, 0)).toBe(starts[1])
    expect(prevBlock(steps, starts[2])).toBe(starts[1])
    expect(prevBlock(steps, 0)).toBe(0)
    expect(blockStart(steps, starts[3] + 0)).toBe(starts[3])
    const last = starts[starts.length - 1]
    expect(nextBlock(steps, last)).toBe(last)
  })
  it('P4 進度以 {act, i} 存:換設定被過濾掉時取同章下一個還在的步驟', () => {
    expect(indexOfRef(steps, null)).toBe(0)
    const s = steps[starts[10]]
    expect(indexOfRef(steps, { act: s.act, i: s.i })).toBe(starts[10])
    const leagueOnly = g.acts[0].steps.findIndex(x => x.cond?.includes('LEAGUE_START'))
    const noLs = flattenGuide(g, { ...DEF, leagueStart: false })
    const at = indexOfRef(noLs, { act: 1, i: leagueOnly })
    expect(noLs[at].act).toBe(1)
  })
})

describe('Client.txt 升級訊息 → 職業', () => {
  it('L1 英文 / 繁中 / 全形括號;聊天不中', () => {
    expect(parseLevelLine('2026/12/06 12:00:00 123 abc [INFO Client 1234] : MyWitch (Witch) is now level 2')).toEqual({ name: 'MyWitch', cls: 'Witch', level: 2 })
    expect(parseLevelLine('2026/12/06 12:00:00 123 abc [INFO Client 1234] : 小女巫 (死靈師) 現在等級 70')).toEqual({ name: '小女巫', cls: '死靈師', level: 70 })
    // 繁中客戶端實機(2026-12-06 使用者 Client.txt)
    expect(parseLevelLine('2026/12/06 14:17:22 685190937 cffb06be [INFO Client 59788] : testsssssasda（女巫）目前等級： 2')).toEqual({ name: 'testsssssasda', cls: '女巫', level: 2 })
    expect(parseLevelLine('[INFO Client 1] : 某人（女巫） 現在等級 3')).toEqual({ name: '某人', cls: '女巫', level: 3 })
    expect(parseLevelLine('[INFO Client 1] #Someone: MyWitch (Witch) is now level 2')).toBeNull()
    expect(parseLevelLine('[INFO Client 1] : You have entered The Coast.')).toBeNull()
  })
  it('L2 職業 / 昇華名(中英)→ 基礎職業', () => {
    expect(classOf(g, 'Witch')).toBe('Witch')
    expect(classOf(g, '女巫')).toBe('Witch')
    expect(classOf(g, 'Necromancer')).toBe('Witch')
    expect(classOf(g, '死靈師')).toBe('Witch')
    expect(classOf(g, 'Juggernaut')).toBe('Marauder')
    expect(classOf(g, 'Nobody')).toBeNull()
  })
})

describe('寶石計畫', () => {
  const steps = flattenGuide(g, DEF)
  const xml = `<?xml version="1.0"?><PathOfBuilding><Build level="90" className="Witch" ascendClassName="Necromancer">
    </Build><Skills><SkillSet id="1"><Skill><Gem nameSpec="Raise Zombie" gemId="Metadata/Items/Gems/SkillGemRaiseZombie" level="20"/>
    <Gem nameSpec="Arcane Surge" gemId="Metadata/Items/Gems/SupportGemArcaneSurge"/><Gem gemId="Metadata/Items/Gems/SkillGemRaiseZombie"/>
    <Gem nameSpec="Fireball" gemId="Metadata/Items/Gems/SkillGemFireball"/><Gem nameSpec="Nope" gemId="Metadata/Items/Gems/SkillGemDoesNotExist"/></Skill></SkillSet></Skills></PathOfBuilding>`

  it('P1 PoB 分享碼:base64url + zlib → 職業 / 昇華 / 寶石(去重、去前綴)', () => {
    const code = zlib.deflateSync(Buffer.from(xml)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')
    const bytes = pobCodeBytes(` ${code}\n`)!
    const back = zlib.inflateSync(Buffer.from(bytes)).toString('utf8')
    expect(parsePobXml(back)).toEqual({
      cls: 'Witch', ascendancy: 'Necromancer',
      gems: ['Gems/SkillGemRaiseZombie', 'Gems/SupportGemArcaneSurge', 'Gems/SkillGemFireball', 'Gems/SkillGemDoesNotExist']
    })
    expect(pobCodeBytes('不是 base64!')).toBeNull()
    expect(parsePobXml('<html/>')).toBeNull()
  })
  it('P2 每個獎勵選項選一顆(依 PoB 順序),其餘最早能買的那步買;資料沒有的列 missing', () => {
    const want = ['Gems/SkillGemRaiseZombie', 'Gems/SupportGemArcaneSurge', 'Gems/SkillGemFireball', 'Gems/SkillGemDoesNotExist']
    const plan = gemPlan(g, steps, 'Witch', want)
    const first = steps.find(s => s.step.q?.id === 'a1q1')!
    const r = plan.steps.get(stepKey(first))!
    expect(r.take).toEqual(['Gems/SkillGemRaiseZombie'])
    expect(r.buy).toEqual([{ npc: 'Nessa', gems: ['Gems/SupportGemArcaneSurge', 'Gems/SkillGemFireball'] }])
    // 每顆只出現一次
    const all = [...plan.steps.values()].flatMap(v => [...v.take, ...v.buy.flatMap(b => b.gems)])
    expect(all.filter(k => k === 'Gems/SkillGemFireball')).toHaveLength(1)
    expect(new Set(all).size).toBe(all.length)
    expect(plan.missing).toEqual(['Gems/SkillGemDoesNotExist'])
    expect(gemPlan(g, steps, null, want).missing).toEqual(want)
  })
  it('P3 每個寶石都有繁中名;商人都有繁中名;選項商人的寶石都在 gems', () => {
    for (const [k, v] of Object.entries(g.gems)) expect(v.zh, k).toBeTruthy()
    for (const [k, v] of Object.entries(g.npcs)) expect(v.zh, k).toBeTruthy()
    for (const q of Object.values(g.quests)) for (const o of Object.values(q.vendor ?? {})) for (const [k, v] of Object.entries(o)) {
      expect(g.gems[k], k).toBeTruthy()
      expect(g.npcs[v.npc], v.npc).toBeTruthy()
    }
    expect(gemLabel(g, 'Gems/SkillGemRaiseZombie', 'cmn-Hant')).toBe(g.gems['Gems/SkillGemRaiseZombie'].zh)
  })
  it('P4 搜尋字串:每段 ≤ 50 字、加引號、以 | 串接', () => {
    const names = Array.from({ length: 12 }, (_, i) => `寶石名稱${i}號`)
    const out = gemSearchStrings(names)
    expect(out.length).toBeGreaterThan(1)
    for (const s of out) { expect(s.length).toBeLessThanOrEqual(50); expect(s).toMatch(/^".+"$/) }
    expect(out.join('').replace(/"/g, '').split('|').join('').length).toBe(names.join('').length)
    expect(gemSearchStrings(['a', 'b'])).toEqual(['"a|b"'])
  })
  it('P5 帶方向的社群提示標 dir', () => {
    const subs = g.acts.flatMap(a => a.steps.flatMap(s => s.sub ?? []))
    expect(subs.filter(h => h.dir).length).toBeGreaterThan(50)
    for (const h of subs) expect(!!h.dir, h.en).toBe(/[←→↑↓↖↗↘↙]/.test(h.en))
  })
})

// @ts-check
// 章節助手 PoE1:待辦自動打勾要用、路線檔沒有的訊號,以及區域等級(2026-12-23)。
//   - 頭目擊敗台詞(GGPK npctextaudio 的代號)與「打完才進得去的下一章」→ 步驟的 `d`;規則 core/src/campaign/todo.ts。
//     只收使用者 Client.txt 或 GGPK 裡確定是死亡時說的台詞;大多數頭目沒有。
//   - 「終結饑荒」給 2 點天賦點:GGPK queststaticrewards 沒有這一筆,依據 = 遊戲 `/passives` 的逐條清單「(+2 從 終結饑荒)」。
//
//   node scripts/poe1-campaign/todo-signals.mjs --ggpk <ggpk_rows_<版本>.sqlite>   直接補進現有的 guide.json(結果與重跑 sync-campaign-guide.mjs 相同)
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

/** `next` = 進得了下一章的第一區就一定打完 */
export const BOSS_SIGNALS = /** @type {Array<{ act: number, kill: string, lines?: string[], next?: true }>} */ ([
  { act: 1, kill: 'Hillock', lines: ['HillockDefeatedTwo', 'HillockDefeatedThree', 'HillockDefeatedFour', 'HillockDefeatedFive', 'HillockDefeatedSix', 'HillockDefeatedSeven', 'HillockDefeatedEight', 'HillockDefeatedNine', 'HillockDefeatedTen'] },
  { act: 1, kill: 'Merveil, the Siren', next: true },
  { act: 2, kill: 'Vaal Oversoul', next: true },
  { act: 3, kill: 'General Gravicius', lines: ['GraviciusDeathRandom', 'GraviciusDeath2', 'GraviciusDeath3'] },
  { act: 3, kill: 'Dominus, High Templar', lines: ['DominusDeath'], next: true },
  { act: 4, kill: 'Daresso, King of Swords', lines: ['DaressoDeath'] },
  { act: 4, kill: 'Maligaro, The Inquisitor', lines: ['MaligaroDeathRandom', 'MaligaroDeath2', 'MaligaroDeath3'] },
  { act: 4, kill: 'Malachai, The Nightmare', next: true },
  { act: 5, kill: 'High Templar Avarius', lines: ['AvariusDeath'] },
  { act: 5, kill: 'Kitava, the Insatiable', next: true },
  { act: 6, kill: 'Tsoagoth, The Brine King', next: true },
  { act: 9, kill: 'The Depraved Trinity', next: true },
  { act: 10, kill: 'Kitava, the Insatiable', lines: ['SinKitavaDeath'] }
])
const QUEST_SKILL = { a10q3: 2 }

/** 就地補進 guide;`npcText(id)` = 台詞兩語 */
export function addTodoSignals (/** @type {any} */ guide, /** @type {(id: string) => { en: string, zh: string | null } | undefined} */ npcText) {
  /** @type {Record<string, { en: string, zh: string | null }>} */
  const lines = {}
  for (const b of BOSS_SIGNALS) {
    const steps = guide.acts.find((/** @type {any} */ a) => a.act === b.act).steps.filter((/** @type {any} */ s) => s.p.some((/** @type {any} */ p) => p.k === 'kill' && p.en === b.kill))
    if (!steps.length) throw new Error(`第 ${b.act} 章沒有擊殺 ${b.kill} 的步驟`)
    const d = (b.lines ?? []).map(id => {
      const t = npcText(id)
      if (!t?.en) throw new Error(`GGPK npctextaudio 沒有 ${id}`)
      lines[id] = t
      return `line:${id}`
    })
    if (b.next) {
      // 下一章的第一步常常還在這一章的最後一張圖 → 取第一個屬於下一章的區域
      const re = new RegExp(`^[12]_${b.act + 1}_`)
      d.push(`area:${guide.acts.find((/** @type {any} */ a) => a.act === b.act + 1).steps.find((/** @type {any} */ s) => re.test(s.area)).area}`)
    }
    for (const s of steps) s.d = d
  }
  for (const [q, n] of Object.entries(QUEST_SKILL)) guide.quests[q].skill = n
  guide.lines = Object.fromEntries(Object.entries(lines).sort(([a], [b]) => a < b ? -1 : 1))
}

/** 路線區域的等級(GGPK worldareas.AreaLevel);城鎮不列。PoE1 沒有「建議 / 最低等級」的來源,只有區域等級 */
export function addAreaLevels (/** @type {any} */ guide, /** @type {DatabaseSync} */ db) {
  const lv = new Map(db.prepare("select en from row where tbl = 'worldareas'").all().map(r => { const a = JSON.parse(String(r.en)); return [a.Id, a] }))
  const ids = [...new Set(guide.acts.flatMap((/** @type {any} */ a) => a.steps.map((/** @type {any} */ s) => s.area)))].sort()
  guide.areaLevels = {}
  for (const id of ids) {
    const a = lv.get(id)
    if (!a) throw new Error(`GGPK worldareas 沒有 ${id}`)
    if (!a.IsTown && a.AreaLevel > 0) guide.areaLevels[id] = { lv: a.AreaLevel }
  }
}

/** row 資料庫 → 台詞查詢 */
export function npcTextOf (/** @type {DatabaseSync} */ db) {
  const m = new Map()
  for (const r of db.prepare("select en, zh_tw from row where tbl = 'npctextaudio'").all()) {
    const en = JSON.parse(String(r.en)); const zh = r.zh_tw ? JSON.parse(String(r.zh_tw)) : {}
    m.set(en.Id, { en: String(en.Text ?? '').trim(), zh: String(zh.Text ?? '').trim() || null })
  }
  return (/** @type {string} */ id) => m.get(id)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--ggpk')
  if (i === -1) { console.error('用法:node scripts/poe1-campaign/todo-signals.mjs --ggpk <sqlite>'); process.exit(1) }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const file = path.join(root, 'data/poe1/campaign/guide.json')
  const guide = JSON.parse(fs.readFileSync(file, 'utf8'))
  const db = new DatabaseSync(process.argv[i + 1], { readOnly: true })
  addTodoSignals(guide, npcTextOf(db))
  addAreaLevels(guide, db)
  fs.writeFileSync(file, JSON.stringify(guide) + '\n')
  console.log(`頭目訊號 ${BOSS_SIGNALS.length} 筆、台詞 ${Object.keys(guide.lines).length} 句`)
  const src = JSON.parse(fs.readFileSync(path.join(root, 'data/MANIFEST.json'), 'utf8')).sources['data/poe1/campaign']
  execFileSync(process.execPath, [path.join(root, 'scripts/verify-data-manifest.mjs'), '--write', '--prefix', 'data/poe1/campaign', '--source', src.repo, '--path', src.path, '--commit', src.commit], { stdio: 'inherit' })
}

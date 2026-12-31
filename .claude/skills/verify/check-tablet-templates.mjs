// 碑牌高價範本旅程的斷言:node .claude/skills/verify/check-tablet-templates.mjs <證據目錄>
// 讀 state-tablet.json(drive-tablet-templates.js 的回傳)與 state-reload.json(重新載入頁面後的 {query})。
import fs from 'node:fs'
import path from 'node:path'
const dir = process.argv[2]
const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
const s = read('state-tablet.json')
const re = read('state-reload.json')
const log = []
let fail = 0
const check = (name, ok, info = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${info}`}`); if (!ok) fail++ }
const TYPES = { irradiated: ['輻照碑牌', 'Irradiated Tablet'], ritual: ['祭祀碑牌', 'Ritual Tablet'], expedition: ['探險碑牌', 'Expedition Tablet'], delirium: ['譫妄碑牌', 'Delirium Tablet'], breach: ['裂痕碑牌', 'Breach Tablet'], abyss: ['深淵碑牌', 'Abyss Tablet'], temple: ['神廟碑牌', 'Temple Tablet'], overseer: ['總督碑牌', 'Overseer Tablet'] }
for (const [id, names] of Object.entries(TYPES)) {
  ['繁中', 'English'].forEach((lang, i) => {
    const t = s.templates[`poe2_tablet_${id}|${lang}`]
    check(`${id} ${lang}:切到碑牌頁、有種類條件、不超長、無衝突`, t?.page === 'tablet_mods' && t.query.includes(names[i]) && t.query.length <= 250 && !t.bad, JSON.stringify(t))
  })
}
const terms = q => [...q.matchAll(/"([^"]*)"/g)].map(m => m[1].split('|'))
const all = (q, f) => terms(q).length > 0 && terms(q).every(t => t.includes(f))
check('額外變動詞綴在每一段都有(單條就亮)', all(s.solo.before, '動詞'), s.solo.before)
check('按下後傳奇頭目也在每一段', all(s.solo.on, '更') && !all(s.solo.before, '更'), s.solo.on)
check('再按一次還原', s.solo.off === s.solo.before, s.solo.off)
check('存檔有單條就亮與碑牌種類', s.saved.some(([, v]) => v.includes('solo') && v.includes('delirium')))
check('重新載入後字串相同', re.query === s.solo.off, re.query)
fs.writeFileSync(path.join(dir, 'run.log'), log.join('\n') + '\n')
fs.writeFileSync(path.join(dir, 'exit_code.txt'), String(fail ? 1 : 0))
console.log(log.join('\n'))
process.exit(fail ? 1 : 0)

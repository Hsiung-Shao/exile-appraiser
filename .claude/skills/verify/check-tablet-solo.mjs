// 碑牌「單條就亮」與種類旅程的斷言:node .claude/skills/verify/check-tablet-solo.mjs <證據目錄>
// 讀 state-tablet.json(drive-tablet-solo.js 的回傳)與 state-reload.json(重新載入頁面後的 {query})。
import fs from 'node:fs'
import path from 'node:path'
const dir = process.argv[2]
const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
const s = read('state-tablet.json')
const re = read('state-reload.json')
const log = []
let fail = 0
const check = (name, ok, info = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${info}`}`); if (!ok) fail++ }
const TYPES = { irradiated: '輻照碑牌', ritual: '祭祀碑牌', expedition: '探險碑牌', delirium: '譫妄碑牌', breach: '裂痕碑牌', abyss: '深淵碑牌', temple: '神廟碑牌', overseer: '總督碑牌' }
const terms = q => [...q.matchAll(/"([^"]*)"/g)].map(m => m[1].split('|')).filter(t => t[0] !== '碑牌')
const all = (q, f) => terms(q).length > 0 && terms(q).every(t => t.includes(f))
check('範本清單沒有各種碑牌的高價範本', s.templateIds.join() === 'poe2_waystone_danger,poe2_tablet_value', s.templateIds.join())
check('套用範本後切到碑牌頁且有輸出', s.page === 'tablet_mods' && !!s.applied, `${s.page} ${s.applied}`)
check('至少中 1 個時沒有單條就亮按鈕', s.soloShownAtOne === false)
check('按下後每一段都有它', all(s.solo.on, '動詞') && !all(s.solo.before, '動詞'), s.solo.on)
check('再按一次還原', s.solo.off === s.solo.before, s.solo.off)
for (const [id, name] of Object.entries(TYPES)) check(`種類 ${name}`, s.types[id]?.endsWith(` ${name}`) && !s.types[id].includes('"碑牌"'), s.types[id])
check('存檔有單條就亮與碑牌種類', s.saved.some(v => v.includes('solo') && v.includes('tablet_type')))
check('重新載入後字串相同', re.query === s.last, re.query)
fs.writeFileSync(path.join(dir, 'run.log'), log.join('\n') + '\n')
fs.writeFileSync(path.join(dir, 'exit_code.txt'), String(fail ? 1 : 0))
console.log(log.join('\n'))
process.exit(fail ? 1 : 0)

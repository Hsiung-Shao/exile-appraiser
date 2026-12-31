// 「詞綴數量」旅程的斷言:node .claude/skills/verify/check-mod-count.mjs <證據目錄>
// 讀 state-poe2.json / state-poe1.json(drive-mod-count.js)與 state-regex.json(drive-affix-regex.js)。
import fs from 'node:fs'
import path from 'node:path'
const dir = process.argv[2]
const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
const log = []
let fail = 0
const check = (name, ok, info) => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(info)}`}`); if (!ok) fail++ }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const id = k => `pseudo.pseudo_number_of_${k}_mods`
for (const game of ['poe2', 'poe1']) {
  const s = read(`state-${game}.json`)
  check(`${game} 一列,預設全部、不勾、最小 = 這件的條數`, s.count === 1 && s.initial.picked === '全部' && s.initial.on === 'false' && eq(s.initial.values, [String(s.affixes), '']), s.initial)
  check(`${game} 沒勾不送`, eq(s.initialSent.sent, []), s.initialSent)
  check(`${game} 按前綴 → 勾選並送前綴條件`, s.prefix.on === 'true' && eq(s.prefixSent.sent, [{ id: id('prefix'), value: { min: Number(s.prefix.values[0]) }, disabled: false }]), s.prefixSent)
  check(`${game} 換回全部、最大 7 → 送總數條件`, eq(s.allSent.sent, [{ id: id('affix'), value: { min: s.affixes, max: 7 }, disabled: false }]), s.allSent)
}
const r = read('state-regex.json')
check('正則:6 條 / 正好 5 條 / 最多 3 條 / 英文', eq([r.min6, r.only5, r.max3, r.en], ['"復活數: 0"', '"復活數: 1"', '"復活數: [3-6]"', '"Available: 0"']), r)
fs.writeFileSync(path.join(dir, 'run.log'), log.join('\n') + '\n')
fs.writeFileSync(path.join(dir, 'exit_code.txt'), String(fail ? 1 : 0))
console.log(log.join('\n'))
process.exit(fail ? 1 : 0)

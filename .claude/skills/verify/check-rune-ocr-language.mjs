// 斷言:英文遊戲的符文面板,辨識語言是繁中時讀不到、切成英文後兩列都對上(features/rune-ocr-language.md)。
// 用法:node .claude/skills/verify/check-rune-ocr-language.mjs <證據目錄>(讀目錄裡所有 switch*.txt)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
const files = readdirSync(dir).filter(f => /^switch.*\.txt$/.test(f)).sort()
const out = []
const ok = (n, c) => out.push(`${c ? 'PASS' : 'FAIL'} ${n}`)
ok('有自我測試輸出', files.length > 0)
for (const f of files) {
  const parts = readFileSync(join(dir, f), 'utf8').split('===== C. 切換辨識語言 zh-Hant-TW → en-US').slice(1)
  for (const name of ['自動定位', '手動區域']) {
    const p = parts.find(x => x.startsWith(`(${name})`)) ?? ''
    const [before, after] = [p.split('C② ')[0], p.split('C② ')[1] ?? '']
    ok(`${f} ${name}:繁中讀不到這個面板`, before.includes('C① zh-Hant-TW') && !/rows\(\d+ 列\)/.test(before))
    ok(`${f} ${name}:切成英文後送兩列`, after.includes('rows(2 列)'))
    ok(`${f} ${name}:兩個名稱都對上`, after.includes("→ item Craiceann's Rune of Recovery") && after.includes("→ item Craiceann's Rune of Warding"))
  }
}
const fail = out.filter(l => l.startsWith('FAIL')).length
out.push(`${out.length - fail}/${out.length} PASS`)
writeFileSync(join(dir, 'run.log'), out.join('\n') + '\n')
writeFileSync(join(dir, 'exit_code.txt'), fail ? '1' : '0')
console.log(out.join('\n'))
process.exit(fail ? 1 : 0)

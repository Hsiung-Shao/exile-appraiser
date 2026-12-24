// 台服通貨交易所旅程(features/exchange-tw.md)的斷言,寫 run.log 與 exit_code.txt。
// 用法:node .claude/skills/verify/check-exchange-tw.mjs <證據目錄>
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
if (!dir) { console.error('用法:node check-exchange-tw.mjs <證據目錄>'); process.exit(2) }
const read = name => existsSync(join(dir, name)) ? JSON.parse(readFileSync(join(dir, name), 'utf8')) : {}
const lines = []
const check = (what, ok) => lines.push(`${ok ? 'PASS' : 'FAIL'} ${what}`)
const cxHosts = s => [...new Set((s.urls ?? []).filter(u => u.includes('/currency-exchange/')).map(u => new URL(u).host))].join()

for (const game of ['poe2', 'poe1']) {
  const s = read(`state-card-${game}.json`)
  check(`${game} 卡片只抓台服網域`, cxHosts(s) === 'webtw.poecdn.com')
  check(`${game} 卡片有成交列`, (s.rows ?? []).length > 0)
  check(`${game} 卡片寫明非即時與時段`, /非即時價格/.test(s.card) && /這 1 小時的成交/.test(s.card) && /不是現在的價格/.test(s.card))
}
const r = read('state-rune.json')
const badge = ref => (r.badges ?? []).find(b => b.ref === ref)?.text ?? ''
check('符文徽章只抓台服網域', cxHosts(r) === 'webtw.poecdn.com')
check('高階混沌石有均價、不是掛單 / 市集', /^\d.*(崇高|神聖)/.test(badge('Greater Chaos Orb')))
check('1 神聖石 = 1 神聖', /^1 ?神聖/.test(badge('Divine Orb')))
check('徽章下方寫時段與非即時', /通貨交易所 \d\d:\d\d–\d\d:\d\d 成交均價 · 非即時/.test(r.note ?? ''))

const failed = lines.some(l => l.startsWith('FAIL'))
const codeFile = join(dir, 'exit_code.txt')
const before = existsSync(codeFile) ? readFileSync(codeFile, 'utf8').trim() : '0'
appendFileSync(join(dir, 'run.log'), lines.join('\n') + '\n')
writeFileSync(codeFile, failed || before !== '0' ? '1' : '0')
console.log(lines.join('\n'))
process.exit(failed ? 1 : 0)

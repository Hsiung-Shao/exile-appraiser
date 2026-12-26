// 通貨價格卡旅程(features/currency-prices.md)的斷言,寫 run.log 與 exit_code.txt。
// 用法:node .claude/skills/verify/check-currency-prices.mjs <證據目錄>
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
if (!dir) { console.error('用法:node check-currency-prices.mjs <證據目錄>'); process.exit(2) }
const lines = []
const check = (what, ok) => lines.push(`${ok ? 'PASS' : 'FAIL'} ${what}`)
for (const [name, want] of [['poe2', 'ninja,exchange'], ['poe1', 'ninja,exchange'], ['single', 'exchange']]) {
  const f = join(dir, `state-${name}.json`)
  const s = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}
  const src = s.sources ?? []
  const rows = s.rows ?? []
  check(`${name} 來源欄 = ${want}`, src.map(x => x.id).join() === want)
  check(`${name} 有換算列與「你的這一疊」`, rows.filter(r => r.cells.every(Boolean)).length >= 3 && rows.some(r => r.row === 'have'))
  check(`${name} 標「非即時價格」、交易所時段與說明`, s.tag === '非即時價格' && src.some(x => /\d+\/\d+ \d\d:\d\d–\d\d:\d\d 這 1 小時的成交/.test(x.text)) && /不是現在的價格/.test(s.note ?? ''))
  check(`${name} 沒有超出卡片寬度`, s.overflow === false)
  if (src.length !== 2) continue
  check(`${name} poe.ninja 標抓取時間`, /\d+\/\d+ \d\d:\d\d 抓取/.test(src[0].text))
  check(`${name} 兩欄同寬`, Math.abs(src[0].width - src[1].width) <= 2)
  const both = rows.filter(r => r.cells[0] && r.cells[1])
  check(`${name} 兩邊字級 / 粗細 / 顏色 / 計價圖示相同`, both.length > 0 && both.every(({ cells: [a, b] }) => ['size', 'weight', 'color', 'icon'].every(k => a[k] === b[k])))
}
const failed = lines.some(l => l.startsWith('FAIL'))
writeFileSync(join(dir, 'run.log'), lines.join('\n') + '\n')
writeFileSync(join(dir, 'exit_code.txt'), failed ? '1' : '0')
console.log(lines.join('\n'))
process.exit(failed ? 1 : 0)

// @ts-check
// 遊戲內通貨交易所的物品清單:GGPK `currencyexchange`(Item → baseitemtypes)→ data/poe{1,2}/exchange-ids.json,並重寫 MANIFEST 該前綴。
//   node scripts/sync-exchange-ids.mjs --game poe1|poe2 --from <ggpk-engine 路徑>
// 用途:官方通貨交易所 API(renderer/src/web/background/currency-exchange.ts)以 `Metadata/Items/…` 表示物品,查價以英文 refName 對接。
// 輸入:`<from>/tools/{ggpk_zh,ggpk2_zh}` 的抽取快取(currencyexchange.datc64)與版本庫(baseitemtypes 的列號 → Id / 英文名);兩者版本必須相同。
// 版面(dat-schema CurrencyExchange):Item @0(外鍵 16 bytes)、Category @16、SubCategory @32、EnabledInStandardLeague @48、EnabledInChallengeLeague @49、GoldPurchaseFee @50、兩個 bool → 列寬 56。
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const flag = (/** @type {string} */ n) => { const i = process.argv.indexOf(n); return i < 0 ? undefined : process.argv[i + 1] }
const game = flag('--game')
const from = flag('--from')
if ((game !== 'poe1' && game !== 'poe2') || !from) {
  console.error('用法:node scripts/sync-exchange-ids.mjs --game poe1|poe2 --from <ggpk-engine 路徑>')
  process.exit(2)
}
const SRC = { poe1: { dir: 'ggpk_zh', table: 'cache/data_all/data' }, poe2: { dir: 'ggpk2_zh', table: 'cache/data/balance' } }[game]
const base = path.resolve(ROOT, from, 'tools', SRC.dir)
const ROW_SIZE = 56
const PREFIX = 'Metadata/Items/'

const db = new DatabaseSync(path.join(base, 'db', `${SRC.dir}.sqlite`), { readOnly: true })
const ver = /** @type {{ id: number, game_version: string }} */ (db.prepare('select id, game_version from version where complete = 1 order by id desc limit 1').get())
const stamp = JSON.parse(fs.readFileSync(path.join(base, 'cache/SOURCE.json'), 'utf8'))
if (stamp.game_version !== ver.game_version) throw new Error(`快取是 ${stamp.game_version},版本庫是 ${ver.game_version}:先重跑 snapshot`)
const names = new Map(db.prepare("select row, ident, en from cell where version_id = ? and tbl = 'baseitemtypes' and col = 'Name'").all(ver.id)
  .map(r => [Number(r.row), { id: String(r.ident), en: String(r.en ?? '') }]))

const buf = fs.readFileSync(path.join(base, SRC.table, 'currencyexchange.datc64'))
const rows = buf.readUInt32LE(0)
const boundary = buf.indexOf(Buffer.alloc(8, 0xbb), 4)
if (!rows || boundary !== 4 + rows * ROW_SIZE) throw new Error(`currencyexchange 列寬變了(${(boundary - 4) / rows},預期 ${ROW_SIZE}):先重驗版面`)

/** @type {Record<string, string[]>} */
const ids = {}
let count = 0
for (let r = 0; r < rows; r++) {
  const at = 4 + r * ROW_SIZE
  const flags = [buf[at + 48], buf[at + 49]]
  if (flags.some(f => f > 1)) throw new Error(`currencyexchange 第 ${r} 列的開關不是 0 / 1:版面不對`)
  if (!flags[0] && !flags[1]) continue
  const item = names.get(Number(buf.readBigUInt64LE(at)))
  if (!item?.id.startsWith(PREFIX)) throw new Error(`currencyexchange 第 ${r} 列對不到物品`)
  if (!item.en) continue
  const list = (ids[item.en] ??= [])
  const id = item.id.slice(PREFIX.length)
  if (!list.includes(id)) { list.push(id); count++ }
}
const rel = `data/${game}/exchange-ids.json`
const sorted = Object.fromEntries(Object.entries(ids).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => [k, v.sort()]))
fs.writeFileSync(path.join(ROOT, rel), JSON.stringify({ schema: 1, ids: sorted }, null, 1) + '\n')
console.log(`寫入 ${rel}:${Object.keys(sorted).length} 個名稱、${count} 個物品(GGPK ${ver.game_version},表 ${rows} 列)`)
execFileSync(process.execPath, [path.join(ROOT, 'scripts/verify-data-manifest.mjs'), '--write', '--prefix', rel,
  '--fetched-at', new Date(stamp.stamped_at).toISOString(),
  '--source', `${game === 'poe1' ? 'PoE1' : 'PoE2'} GGPK currencyexchange → baseitemtypes;game_version ${ver.game_version}`,
  '--path', `${SRC.dir}/${SRC.table}/currencyexchange.datc64(維護者本機 GGPK 抽取,不進 git;scripts/sync-exchange-ids.mjs 產生)`], { stdio: 'inherit' })

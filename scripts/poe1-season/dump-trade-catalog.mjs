// 類型掃描第 6 段(查詢的類別 / 基底欄位)的離線對照:把存下來的交易站 `/api/trade/data/items` 與
// `/api/trade/data/filters` 縮成「有哪些基底名稱、有哪些類別選項、有哪些篩選欄位(`群組.欄位`)」,寫進 poe1/test/docs/trade-catalog.json。
//
//   node scripts/poe1-season/dump-trade-catalog.mjs --items <items.json> --filters <filters.json> --items-date YYYY-MM-DD --filters-date YYYY-MM-DD
//
// 只讀存檔,不連網。stat id 由 poe1/test/docs/trade-stats.json 推出(poe1/test/trade-snapshot.ts)。
// 2026-11-25 起 `update.mjs --write` 也呼叫 `writeTradeCatalog`(交易站回應直接帶進來)。
import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const CATALOG_FILE = path.join(ROOT, 'poe1/test/docs/trade-catalog.json')

/** items / filters / exchange = 交易站回應(`{ result }`;exchange = `/api/trade/data/static`,舊存檔沒有就省略);回傳寫進檔的物件 */
export function buildTradeCatalog (/** @type {any} */ items, /** @type {any} */ filters, /** @type {string} */ itemsDate, /** @type {string} */ filtersDate, /** @type {any} */ exchange = undefined) {
  const category = filters.result.find((/** @type {any} */ g) => g.id === 'type_filters')
    ?.filters.find((/** @type {any} */ f) => f.id === 'category')
  if (!category) throw new Error('filters 存檔沒有 type_filters.category')
  /** 基底名稱(有 disc 的帶上 `|disc`,與查詢的 `{ option, discriminator }` 對應) */
  const types = new Set()
  for (const g of items.result) for (const e of g.entries) types.add(e.disc ? `${e.type}|${e.disc}` : e.type)
  return {
    source: 'www.pathofexile.com /api/trade/data/{items,filters}',
    fetchedAt: { items: itemsDate, filters: filtersDate },
    categories: category.option.options.map((/** @type {any} */ o) => o.id).filter(Boolean).sort(),
    types: [...types].sort(),
    // 查詢送的 `X_filters.filters.Y` 要在這裡找得到(poe1/test/trade-filter-ids.test.ts)
    filters: filters.result.flatMap((/** @type {any} */ g) => g.filters.map((/** @type {any} */ f) => `${g.id}.${f.id}`)).sort(),
    // 大宗兌換代碼(2026-12-18,規則 38):資料的 tradeTag 都要在這裡(poe1/test/trade-exchange-tags.test.ts),否則 /exchange 回 400
    ...(exchange ? { exchange: exchange.result.flatMap((/** @type {any} */ g) => g.entries.map((/** @type {any} */ e) => e.id)).filter((/** @type {string} */ id) => id !== 'sep').sort() } : {})
  }
}

export function writeTradeCatalog (/** @type {Parameters<typeof buildTradeCatalog>} */ ...a) {
  const out = buildTradeCatalog(...a)
  fs.writeFileSync(CATALOG_FILE, JSON.stringify(out, null, 1) + '\n')
  console.log(`寫入 ${path.relative(ROOT, CATALOG_FILE)}:類別 ${out.categories.length}、基底 ${out.types.length}、篩選欄位 ${out.filters.length}、兌換代碼 ${out.exchange?.length ?? '(沒給)'}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const flag = (/** @type {string} */ n) => {
    const i = args.indexOf(n)
    if (i < 0 || !args[i + 1]) throw new Error(`缺少 ${n}`)
    return args[i + 1]
  }
  writeTradeCatalog(JSON.parse(fs.readFileSync(flag('--items'), 'utf8')), JSON.parse(fs.readFileSync(flag('--filters'), 'utf8')), flag('--items-date'), flag('--filters-date'))
}

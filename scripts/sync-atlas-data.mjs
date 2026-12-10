// @ts-check
// 輿圖策略資料單向同步(2026-12-09,移植 PobTools 輿圖策略):PobTools `pob-zh-engine/host/data` → data/poe1/atlas/,
// 再重寫 MANIFEST 的 data/poe1/atlas 前綴。
//   node scripts/sync-atlas-data.mjs --from <pob-zh-engine 絕對路徑> [--allow-dirty]
// 複製的檔:
//   * atlas_index.json → index.json(哪一季是目前、比較基準;`versions` 只留實際複製的賽季)
//   * 目前賽季 atlas_versions/<active>/ 全部(樹、中英對照、機制分類、sprite sheet)
//   * 比較基準賽季 atlas_versions/<compareBase>/ 只複製三個 JSON(版本比較用;舊賽季不顯示在畫布上,sprite 不帶)
//   * astrolabes_poe1.json / atlas_maps_poe1.json / threads_poe1.json(星盤、主力地圖、綢帶)
// 來源 repo 這些檔有未提交變更 → 失敗(MANIFEST 記的 commit 必須等於內容);--allow-dirty 只給本機驗證。
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (/** @type {string} */ name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const fromArg = flag('--from')
if (!fromArg) {
  console.error('用法:node scripts/sync-atlas-data.mjs --from <pob-zh-engine 絕對路徑>')
  process.exit(2)
}
const ENGINE = path.resolve(ROOT, fromArg)
const SRC = path.join(ENGINE, 'host', 'data')
const DST = path.join(ROOT, 'data', 'poe1', 'atlas')
const SRC_REL = 'host/data'

const index = JSON.parse(fs.readFileSync(path.join(SRC, 'atlas_index.json'), 'utf8'))
const active = String(index.active ?? '')
const base = String(index.compareBase ?? '')
if (!active) {
  console.error('atlas_index.json 沒有 active')
  process.exit(1)
}

const git = (/** @type {string[]} */ a) => execFileSync('git', a, { cwd: ENGINE, encoding: 'utf8' }).trim()
const watched = [
  `${SRC_REL}/atlas_index.json`, `${SRC_REL}/atlas_versions/${active}`,
  ...(base ? [`${SRC_REL}/atlas_versions/${base}`] : []),
  `${SRC_REL}/astrolabes_poe1.json`, `${SRC_REL}/atlas_maps_poe1.json`, `${SRC_REL}/threads_poe1.json`
]
const dirty = git(['status', '--porcelain', '--', ...watched])
if (dirty && !args.includes('--allow-dirty')) {
  console.error('來源有未提交變更:\n' + dirty)
  process.exit(1)
}
const commit = git(['rev-parse', 'HEAD'])

fs.rmSync(DST, { recursive: true, force: true })
fs.mkdirSync(path.join(DST, 'versions'), { recursive: true })

function copy (/** @type {string} */ from, /** @type {string} */ to) {
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.copyFileSync(from, to)
}

// 目前賽季:整個資料夾(含 atlas/*.webp)
const activeDir = path.join(SRC, 'atlas_versions', active)
for (const name of ['atlas_tree_poe1.json', 'atlas_tree_zh.json', 'atlas_mechanics.json']) {
  copy(path.join(activeDir, name), path.join(DST, 'versions', active, name))
}
const sheets = JSON.parse(fs.readFileSync(path.join(activeDir, 'atlas_tree_poe1.json'), 'utf8')).sheets
for (const s of sheets) {
  copy(path.join(activeDir, s.file), path.join(DST, 'versions', active, s.file))
}
// 比較基準:只有 JSON
const kept = [{ tag: active, sprites: true }]
if (base && base !== active && fs.existsSync(path.join(SRC, 'atlas_versions', base, 'atlas_tree_poe1.json'))) {
  for (const name of ['atlas_tree_poe1.json', 'atlas_tree_zh.json', 'atlas_mechanics.json']) {
    const f = path.join(SRC, 'atlas_versions', base, name)
    if (fs.existsSync(f)) copy(f, path.join(DST, 'versions', base, name))
  }
  kept.push({ tag: base, sprites: false })
}
fs.writeFileSync(path.join(DST, 'index.json'), JSON.stringify({
  format: 'exile-appraiser-atlas-index',
  active,
  compareBase: kept.length > 1 ? base : '',
  versions: kept
}, null, 1) + '\n')

for (const name of ['astrolabes_poe1.json', 'atlas_maps_poe1.json', 'threads_poe1.json']) {
  copy(path.join(SRC, name), path.join(DST, name))
}

console.log(`複製完成:目前 ${active}(含 ${sheets.length} 張 sprite)` + (kept.length > 1 ? `、比較基準 ${base}(只有 JSON)` : ''))

execFileSync(process.execPath, [
  path.join(ROOT, 'scripts', 'verify-data-manifest.mjs'), '--write', '--prefix', 'data/poe1/atlas',
  '--commit', commit,
  '--source', `PobTools(Pob2)pob-zh-engine/host/data 輿圖策略資料(atlas_versions/${active}` + (kept.length > 1 ? ` + ${base} JSON` : '') + '、星盤 / 地圖 / 綢帶目錄;樹與 sprite 源自 GGG atlastree-export,譯名 / 目錄源自 GGPK);scripts/sync-atlas-data.mjs 產生',
  '--path', 'pob-zh-engine/host/data/{atlas_index.json,atlas_versions/,astrolabes_poe1.json,atlas_maps_poe1.json,threads_poe1.json}'
], { stdio: 'inherit' })

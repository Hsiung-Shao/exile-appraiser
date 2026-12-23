// @ts-check
// exile-leveling 還沒收、但這一版已經有的寶石:補進章節助手的寶石計畫(`gems` + 任務後開賣的 `vendor`)。
// 屬性 / 需求等級 / 名稱取 GGPK 3.30.0.6(skillgems 智慧 100%、baseitemtypes DropLevel 34);開賣職業取官方 3.30.0 更新說明
// (https://www.pathofexile.com/forum/view-thread/4013680:貴族完成「突破封印」可選,野蠻人 / 決鬥者 / 聖堂武僧可向佩塔盧斯和芙安珈買);
// 莉莉·羅斯賣全部寶石,與其他連結寶石相同。上游補上之後這裡的項目會自動略過,可以刪掉。
//
//   node scripts/poe1-campaign/new-gems.mjs     直接補進現有的 data/poe1/campaign/guide.json(手邊沒有 exile-leveling 原始檔時;結果與重跑 sync-campaign-guide.mjs 相同)
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** @type {Record<string, { gem: Record<string, unknown>, vendor: Record<string, { npc: string, cls?: string[] }> }>} */
export const NEW_GEMS = {
  'Gems/SkillGemArcaneLink': {
    gem: { en: 'Arcane Link', zh: '連結：秘能', lv: 34, attr: 'int' },
    vendor: {
      a4q2: { npc: 'Petarus and Vanja', cls: ['Marauder', 'Duelist', 'Templar'] },
      a6q4: { npc: 'Lilly Roth' }
    }
  }
}

/** 就地補進 guide(已經有的不動);回傳補了幾顆 */
export function addNewGems (/** @type {any} */ guide, list = NEW_GEMS) {
  let n = 0
  for (const [key, { gem, vendor }] of Object.entries(list)) {
    if (guide.gems[key]) continue
    for (const [q, v] of Object.entries(vendor)) {
      if (!guide.npcs[v.npc] || !guide.quests[q]) throw new Error(`章節資料沒有 ${v.npc} / ${q}`)
      ;((guide.quests[q].vendor ??= {})[q] ??= {})[key] = v
    }
    guide.gems = Object.fromEntries(Object.entries({ ...guide.gems, [key]: gem }).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
    n++
  }
  return n
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const file = path.join(root, 'data/poe1/campaign/guide.json')
  const guide = JSON.parse(fs.readFileSync(file, 'utf8'))
  console.log(`補 ${addNewGems(guide)} 顆`)
  fs.writeFileSync(file, JSON.stringify(guide) + '\n')
  const src = JSON.parse(fs.readFileSync(path.join(root, 'data/MANIFEST.json'), 'utf8')).sources['data/poe1/campaign']
  execFileSync(process.execPath, [path.join(root, 'scripts/verify-data-manifest.mjs'), '--write', '--prefix', 'data/poe1/campaign', '--source', src.repo, '--path', src.path, '--commit', src.commit], { stdio: 'inherit' })
}

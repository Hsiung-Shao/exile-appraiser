// GitHub issue #96:PoE2 繁中介面字串(data/poe2/cmn-Hant/app_i18n.json)從上游帶進來的誤譯。
// 鎖住修正後的字,並擋同一組裡兩個不同的鍵譯成同一個字(固定 / 隨機、長杖 / 法杖這種分不出來的情況)。
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const file = path.resolve(__dirname, '../../data/poe2/cmn-Hant/app_i18n.json')
const zh = JSON.parse(fs.readFileSync(file, 'utf8'))

describe('PoE2 繁中介面字串(#96)', () => {
  it('issue 列出的 6 處', () => {
    expect(zh.filters.tag_implicit).toBe('固定')
    expect(zh.filters.tag_explicit).toBe('隨機')
    expect(zh.item_category.weapon_staff).toBe('長杖')
    expect(zh.item_category.weapon_wand).toBe('法杖')
    expect(zh.item.aps).toBe('每秒攻擊次數：{0}')
    expect(zh.item.open_on_craftofexile).toBe('在 Craft of Exile 開啟這個底材')
    expect(zh.item_category.armour_focus).toBe('法器')
    expect(zh.item.mod_explicit).toBe('隨機詞綴')
  })

  it('階級(Tier)與等級分開', () => {
    expect(zh.item.mod_tier).toBe('階級：{0}')
    expect(zh.filters.tier).toBe('階級 {0}')
  })

  it('物品類別不重名、沒有錯字', () => {
    const seen = new Map<string, string>()
    for (const [k, v] of Object.entries(zh.item_category as Record<string, string>)) {
      expect(seen.get(v), `${k} 與 ${seen.get(v)} 同名「${v}」`).toBeUndefined()
      seen.set(v, k)
    }
    const all = JSON.stringify(zh)
    expect(all).not.toMatch(/詞墜|法器2/)
  })
})

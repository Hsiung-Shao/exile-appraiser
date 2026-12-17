import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'

// 規則 38(2026-12-18):物品帶 tradeTag 就走大宗兌換(`trade/common.ts` `apiToSatisfySearch`),
// 代碼不在交易站 /api/trade/data/static 裡 → /exchange 回 400「No valid exchange `want` tags were found.」、整件查不到。
// 交易站清單存在 trade-catalog.json `exchange`(`update.mjs --write` 自動更新);資料由 `planTradeTags` 跟著改。
const ROOT = path.resolve(__dirname, '..')
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/docs/trade-catalog.json'), 'utf8')) as { exchange?: string[] }
const rowsOf = (lang: string) => fs.readFileSync(path.join(ROOT, '../data/poe1', lang, 'items.ndjson'), 'utf8')
  .split('\n').filter(Boolean).map(l => JSON.parse(l) as { refName: string, tradeTag?: string })

describe('PoE1 大宗兌換代碼', () => {
  // 失敗代表:trade-catalog.json 沒有兌換清單(update.mjs 沒把 static 帶進 writeTradeCatalog),下面的守門形同虛設
  it('交易站兌換清單有存下來', () => {
    expect(catalog.exchange?.length ?? 0).toBeGreaterThan(500)
    expect(catalog.exchange).toContain('chaos')
  })

  // 失敗代表:有物品帶著交易站不收的兌換代碼 → 查價一定失敗;重跑 update.mjs --write(規則 38)
  it.each(['en', 'cmn-Hant'])('%s 每個 tradeTag 都在交易站兌換清單裡', (lang) => {
    const ids = new Set(catalog.exchange)
    expect(rowsOf(lang).filter(r => r.tradeTag && !ids.has(r.tradeTag)).map(r => `${r.refName} → ${r.tradeTag}`)).toEqual([])
  })

  // 失敗代表:兩語的代碼不同步(一語拿掉、另一語還在)
  // (兩語檔列數與順序不同、同 refName 可以有好幾列 → 比每個 refName 的代碼集合;例:Voidborn Reliquary Key 一列有代碼一列沒有)
  it('兩語的 tradeTag 一致', () => {
    const tagsOf = (lang: string) => {
      const m = new Map<string, Set<string>>()
      for (const r of rowsOf(lang)) if (r.tradeTag) (m.get(r.refName) ?? m.set(r.refName, new Set()).get(r.refName)!).add(r.tradeTag)
      return m
    }
    const en = tagsOf('en'); const zh = tagsOf('cmn-Hant')
    const names = [...new Set([...en.keys(), ...zh.keys()])]
    expect(names.filter(n => [...(en.get(n) ?? [])].sort().join() !== [...(zh.get(n) ?? [])].sort().join())).toEqual([])
  })
})

/**
 * 王戰收益的物品繁中名:`data/poe1/cmn-Hant/items.ndjson`(refName → name,每個 refName 取第一筆)為主,
 * 隨附的 `data/poe1/boss/boss_items_zh.json`(PobTools 為 3.30 新物品補的 24 筆,GGPK 譯名)補缺。
 * 「Tombfist (1 Abyssal Socket)」這類:翻括號前的名字,括號註記維持來源原文(PobTools 同規則)。
 */
import type { BossDb } from './profit'

/** 這份資料需要的英文名(去掉括號註記) */
export function bossBaseNames (db: BossDb): Set<string> {
  const out = new Set<string>()
  for (const b of db.bosses) {
    for (const v of b.variants) {
      for (const d of v.drops) out.add(splitBossItemName(d.en).base)
      for (const t of v.tickets) out.add(splitBossItemName(t.en).base)
    }
  }
  return out
}

export function splitBossItemName (en: string): { base: string, note: string } {
  const p = en.indexOf(' (')
  return p < 0 ? { base: en, note: '' } : { base: en.slice(0, p), note: en.slice(p) }
}

/** items.ndjson 文字 + 補充表 → 只收 `want` 裡的名字 */
export function buildBossZhNames (ndjson: string, extra: Record<string, string>, want: Set<string>): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of ndjson.split('\n')) {
    if (!line) continue
    let o: { name?: unknown, refName?: unknown }
    try { o = JSON.parse(line) } catch { continue }
    if (typeof o.refName !== 'string' || typeof o.name !== 'string') continue
    if (want.has(o.refName) && !out.has(o.refName)) out.set(o.refName, o.name)
  }
  for (const [en, zh] of Object.entries(extra)) {
    if (want.has(en) && !out.has(en) && typeof zh === 'string') out.set(en, zh)
  }
  return out
}

export function bossItemDisplayName (en: string, zh: ReadonlyMap<string, string>): string {
  const { base, note } = splitBossItemName(en)
  return (zh.get(base) ?? base) + note
}

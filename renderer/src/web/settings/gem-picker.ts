/**
 * 流派計畫的寶石選單(2026-12-06,使用者要求「下拉選單需要設計過」):純函式,GemPicker.vue 用。
 * 寶石資料 = guide.json `gems`(GGPK 名稱 / 需求等級 / 顏色 / 是否輔助)。
 */
import type { GuideData, GuideGem, GuideLang } from '../../../../core/src/campaign/guide'

export type GemKind = 'skill' | 'support'
export type GemAttr = 'all' | 'str' | 'dex' | 'int'
export interface GemRow { key: string, name: string, alt: string, lv: number, attr: GuideGem['attr'] | null, support: boolean, taken: boolean, transfigured: boolean }

/** 一頁最多列幾個(818 顆全列太長;多的提示打字縮小) */
export const GEM_PICKER_MAX = 80

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '')

/**
 * 篩選 + 排序:有搜尋字 → 名稱開頭符合的在前、其次包含,同級依需求等級;
 * 沒有搜尋字 → 依需求等級(拓荒照拿到的順序看),同等級依名稱。
 * 中英文名都能搜;技能與輔助分開兩個分頁。
 */
export function filterGems (
  gems: Record<string, GuideGem>, o: { q: string, kind: GemKind, attr: GemAttr, taken: readonly string[] }, lang: GuideLang
): { rows: GemRow[], more: number } {
  const q = norm(o.q)
  const out: Array<GemRow & { rank: number }> = []
  for (const [key, g] of Object.entries(gems)) {
    if (!!g.support !== (o.kind === 'support')) continue
    if (o.attr !== 'all' && g.attr !== o.attr) continue
    const zh = g.zh || g.en
    let rank = 0
    if (q) {
      const names = [norm(zh), norm(g.en)]
      if (names.some(n => n.startsWith(q))) rank = 0
      else if (names.some(n => n.includes(q))) rank = 1
      else continue
    }
    const name = lang === 'cmn-Hant' ? zh : g.en
    out.push({ key, name, alt: lang === 'cmn-Hant' && g.zh && g.zh !== g.en ? g.en : '', lv: g.lv, attr: g.attr ?? null, support: !!g.support, taken: o.taken.includes(key), transfigured: !!g.alt, rank })
  }
  out.sort((a, b) => a.rank - b.rank || a.lv - b.lv || a.name.localeCompare(b.name))
  const rows = out.slice(0, GEM_PICKER_MAX).map(({ rank, ...r }) => r)
  return { rows, more: Math.max(0, out.length - rows.length) }
}

/**
 * 選單用的寶石清單:GGPK 寶石表有同名的多個底材(大逃殺 `…Royale`、改版前後的 `New…` 等),同名只留一個 ——
 * 任務獎勵 / 商人清單裡有的優先(寶石計畫才算得出在哪拿),其次不是 Royale 的,再其次 key 最短的。
 * `alias`:被併掉的 key → 留下的 key(舊計畫存了被併掉的 key 時,「已在這串」照樣認得)。
 */
export function pickerGems (d: GuideData): { gems: Record<string, GuideGem>, alias: Map<string, string> } {
  const reachable = new Set<string>()
  for (const q of Object.values(d.quests)) {
    for (const byCls of Object.values(q.offers ?? {})) for (const ks of Object.values(byCls)) ks.forEach(k => reachable.add(k))
    for (const v of Object.values(q.vendor ?? {})) Object.keys(v).forEach(k => reachable.add(k))
  }
  const cmp = (a: string, b: string) => (reachable.has(a) ? 0 : 1) - (reachable.has(b) ? 0 : 1) ||
    (/Royale/.test(a) ? 1 : 0) - (/Royale/.test(b) ? 1 : 0) || a.length - b.length || (a < b ? -1 : 1)
  const nameOf = (k: string) => `${d.gems[k].zh}|${d.gems[k].en}|${d.gems[k].support ? 1 : 0}`
  const best = new Map<string, string>()
  for (const k of Object.keys(d.gems)) {
    const cur = best.get(nameOf(k))
    if (!cur || cmp(k, cur) < 0) best.set(nameOf(k), k)
  }
  const gems: Record<string, GuideGem> = {}
  const alias = new Map<string, string>()
  for (const k of best.values()) gems[k] = d.gems[k]
  for (const k of Object.keys(d.gems)) {
    const keep = best.get(nameOf(k))!
    if (keep !== k) alias.set(k, keep)
  }
  return { gems, alias }
}

/** ↑↓ 移動游標時跳過已在這串的寶石;沒有可選的回 -1 */
export function moveCursor (rows: readonly GemRow[], from: number, dir: 1 | -1): number {
  if (!rows.some(r => !r.taken)) return -1
  let i = from
  for (let n = 0; n < rows.length; n++) {
    i = (i + dir + rows.length) % rows.length
    if (!rows[i].taken) return i
  }
  return -1
}

/** 打開選單時的預設分頁:這串還沒有主動技能 → 技能,否則輔助 */
export function defaultKind (gems: Record<string, GuideGem>, link: readonly string[]): GemKind {
  return link.some(k => gems[k] && !gems[k].support) ? 'support' : 'skill'
}

// 語料頁詞綴的數值條件(2026-12-31,使用者:「碑牌詞綴也要能夠調整數值」)。目前只有 PoE2 碑牌頁。
//
// 片段 = 數值 + 單位 + 這條詞綴原本單選的唯一片段(Corpus 產生),在同一行內以 `.*` 相接:
//   增加#%地圖內的怪物群大小 ≥ 6   → `([6-9]|[1-9][0-9]{1,})(\([^)]*\))?%.*內的怪`
//   地圖增加#%怪物稀有度 ≥ 15      → `圖增.*(1[5-9]|…)(\([^)]*\))?%`(片段在數字前面)
//   * 不寫整句:實機同一條會印「地圖內 / 地圖中」「增加 7% 地圖」等不同寫法,唯一片段才是驗過不誤中別條的部分。
//   * `(\([^)]*\))?` = 按住 Alt 的範圍「7(5-7)%」;搜尋讀的是哪一種還沒有 1.0 的實測,兩種都要中。
//   * `.*` 只在同一行內(`^` / `$` 以行為單位,2026-10-09 實測;`.*` 本身未實測)。
//   * ≥ 不需要前界:後界是單位,只吃到尾段時尾段 ≥ N 推得出整個數字 ≥ N;有上限時補前界 `[^0-9]`。
import type { RegexLang, RegexPage } from './data'
import { buildCorpus, entryLines } from './data'
import { domainMax, rangeRegex, readableRangeRegex } from './numeric'
import { rangeOp, type AlgoValue } from './pages/types'

const VALUE_PAGES: ReadonlySet<string> = new Set(['poe2/tablet_mods'])

/** 遊戲也印過、數字與唯一片段前後對調的寫法(實機剪貼簿);清單資料沒有 */
const REORDERED: Readonly<Record<string, Partial<Record<RegexLang, string>>>> = {
  // issue #225
  TowerRitualRerollCostIncrease: { zh: '地圖中的祭祀神壇重骰所需的貢禮數量減少#%' }
}

/** 值是 1 時不印數字的寫法:「額外的一個保險箱」「首名出土」/「an additional Strongbox」 */
const ONE_WORD: Readonly<Record<RegexLang, { re: RegExp, frag: string }>> = {
  zh: { re: /[一首]/, frag: '[一首]' },
  en: { re: /\ban\b/i, frag: 'an' }
}

/** 同一件事、英文幾乎同字的兩條(「# additional Azmeri Spirit」/「… Spirits」):單獨指定不出來時共用一個片段 */
const SAME_MEANING: readonly string[] = ['TowerAdditionalAzmeriWisp1', 'TowerMapBossAdditionalSpirit']

/** 這一列與它的同義列(含自己) */
function withSame (page: RegexPage, i: number): number[] {
  if (!SAME_MEANING.includes(page.entries[i].id)) return [i]
  return page.entries.flatMap((e, k) => SAME_MEANING.includes(e.id) ? [k] : [])
}

const RANGE_TEXT = '(\\([^)]*\\))?'
const RANGE_TEXT_SHORT = '(\\(.*\\))?'
const DIGITS = 3
const escapeText = (s: string): string => s.replace(/[\\^$.|?*+()[\]{}]/g, c => '\\' + c)

interface Shape {
  /** 片段在數字前面(before)、後面(after)、或後面且緊接數字(join:片段本身以單位開頭) */
  side: 'before' | 'after' | 'join'
  unit: string
  tokens: string[]
}

interface ValueSpec {
  shapes: Shape[]
  /** 值 1 的寫法不印數字 */
  one: boolean
  /** 值 1 的寫法連「一 / an」都沒有 → 整句 */
  oneLines: string[]
}

export function isValuePage (page: RegexPage): boolean {
  return VALUE_PAGES.has(`${page.game}/${page.id}`)
}

/** 這一列在這個語言有沒有數值可以填 */
export function entryHasValue (page: RegexPage, i: number, lang: RegexLang): boolean {
  if (!isValuePage(page) || !page.entries[i]) return false
  const l = entryLines(page.entries[i], lang)
  return [...l.texts, ...l.alts].some(t => t.includes('#'))
}

/** 有沒有真的設了條件(空值、「≥ 1」而值 1 本來就是最小 = 沒有) */
export function valueActive (page: RegexPage, i: number, v: AlgoValue | undefined, lang: RegexLang): boolean {
  const op = rangeOp(v)
  if (!op || !entryHasValue(page, i, lang)) return false
  return !(op === 'ge' && v!.min! <= 1)
}

/** 「任 n 個」時這一列是不是「單條就亮」(只有數值頁有這個開關) */
export function isSolo (page: RegexPage, i: number, values: Readonly<Record<string, AlgoValue>> | undefined): boolean {
  return isValuePage(page) && values?.[page.entries[i]?.id]?.solo === true
}

/** 勾選拆成「沒有數值條件」與「有」兩組 */
export function splitValued (
  page: RegexPage, picks: readonly number[], values: Readonly<Record<string, AlgoValue>> | undefined, lang: RegexLang
): { plain: number[], valued: number[] } {
  const plain: number[] = []
  const valued: number[] = []
  for (const i of picks) (valueActive(page, i, values?.[page.entries[i]?.id], lang) ? valued : plain).push(i)
  return { plain, valued }
}

const specCache = new WeakMap<RegexPage, Map<string, ValueSpec | null>>()

/** 這一列的組法;沒有唯一片段(無法單獨指定)= null */
function specOf (page: RegexPage, i: number, lang: RegexLang): ValueSpec | null {
  let m = specCache.get(page)
  if (!m) specCache.set(page, m = new Map())
  const key = `${lang}|${i}`
  const hit = m.get(key)
  if (hit !== undefined) return hit
  const spec = makeSpec(page, i, lang)
  m.set(key, spec)
  return spec
}

function makeSpec (page: RegexPage, i: number, lang: RegexLang): ValueSpec | null {
  const e = page.entries[i]
  const corpus = buildCorpus(page, lang)
  let built = corpus.build([i], 'any')
  if (built.unresolved.length) built = corpus.build(withSame(page, i), 'any')
  if (built.unresolved.length || !built.usedTokens.length) return null
  const l = entryLines(e, lang)
  const extra = REORDERED[e.id]?.[lang]
  const lines = [...l.texts, ...l.alts, ...(extra ? [extra] : [])]
  // 有多種寫法的詞綴,一個 token 可能是「動詞|隨」
  const tokens = built.usedTokens.flatMap(t => t.split('|'))
  const shapes: Shape[] = []
  for (const line of lines) {
    const at = line.indexOf('#')
    if (at < 0) continue
    let found = false
    for (const token of tokens) {
      const pos = new RegExp(token, 'i').exec(line)?.index
      if (pos === undefined) continue
      found = true
      const side: Shape['side'] = pos < at ? 'before' : pos === at + 1 ? 'join' : 'after'
      // 片段在前面時單位是字串的結尾:不能停在空白(「# seconds」→「 s」;尾端空白的行為沒有實測)
      const unit = line.slice(at + 1, at + (side === 'before' && line[at + 1] === ' ' ? 3 : 2))
      if (!unit.trim() && side === 'before') return null
      const same = shapes.find(s => s.side === side && s.unit === unit)
      if (!same) shapes.push({ side, unit, tokens: [token] })
      else if (!same.tokens.includes(token)) same.tokens.push(token)
    }
    if (!found) return null
  }
  if (!shapes.length) return null
  const ones = lines.filter(t => !t.includes('#') && !/(^|[^0-9])1([^0-9]|$)/.test(t))
  return {
    shapes,
    one: ones.some(t => ONE_WORD[lang].re.test(t)),
    oneLines: ones.filter(t => !ONE_WORD[lang].re.test(t))
  }
}

/** 數值條件的片段;輸入不成立(下限大於上限…)或這一列無法單獨指定 = null。`compact` = 整串超過上限時的短寫 */
export function valueFragment (page: RegexPage, i: number, v: AlgoValue, lang: RegexLang, compact = false): string | null {
  const op = rangeOp(v)
  const spec = specOf(page, i, lang)
  if (!op || !spec) return null
  const range = { min: op === 'le' ? undefined : v.min, max: op === 'ge' ? undefined : v.max }
  const short = compact && (range.min ?? 0) <= domainMax(DIGITS)
  let num = short ? rangeRegex(range, { digits: DIGITS }) : readableRangeRegex(range, { digits: DIGITS, open: op === 'ge' })
  if (!num) return null
  const hasOne = (range.min ?? 0) <= 1 && (range.max ?? 1) >= 1
  if (hasOne && spec.one) num = `(${num}|${ONE_WORD[lang].frag})`
  const parts = spec.shapes.map(s => {
    // join:片段本身以單位開頭(「%怪物的」),單位後面有些詞綴印空白(「增加 12% 地圖內…」)
    const list = s.side === 'join' ? s.tokens.map(t => t.slice(s.unit.length)) : s.tokens
    const token = list.length > 1 ? `(${list.join('|')})` : list[0]
    const value = `${num}${compact ? RANGE_TEXT_SHORT : RANGE_TEXT}`
    const unit = escapeText(s.unit)
    if (s.side === 'before') return `${token}${op === 'ge' ? '.*' : '(.*[^0-9])?'}${value}${unit}`
    const left = op === 'ge' ? '' : '(^|[^0-9])'
    return s.side === 'join' ? `${left}${value}${unit}${token ? ` *${token}` : ''}` : `${left}${value}${unit}.*${token}`
  })
  if (hasOne) parts.push(...spec.oneLines.map(t => escapeText(t)))
  return parts.length > 1 ? `(${parts.join('|')})` : parts[0]
}

/** 這一列自己的行(combine 的衝突檢查略過) */
export function ownLinesOf (page: RegexPage, i: number, lang: RegexLang): Set<string> {
  return new Set(withSame(page, i).flatMap(k => {
    const l = entryLines(page.entries[k], lang)
    return [...l.texts, ...l.alts, ...l.hidden]
  }))
}

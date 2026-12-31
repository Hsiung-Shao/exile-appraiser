// 演算法頁(schema 2 `kind: 'numeric' | 'sockets'`)的型別。
//
// 對外形狀與語料頁(mods)一致:`RegexPage` + `entries: RegexEntry[]`,所以清單、勾選、書籤、分享碼都能共用;
// 差別只在每個項目多了 `input`(數值 / 選項)與 `fragment()`:演算法頁**不經 Corpus 覆蓋演算法**,
// 片段由程式直接組出,視為使用者確定的 term(combine.ts 對它們只做「會不會誤中其他頁詞綴」的檢查)。
import type { RegexEntry, RegexLang, RegexPage } from '../data'
import type { RarityChoice } from '../rarity'

/**
 * R10:稀有度 | 汙染 term 縮短時的語料防護。`hits` = 候選片段是否命中參與合併之語料頁的某一行
 * (項目行、隱藏行、ambient;條件列自己的「已汙染」行除外);`itemText` = 其中有詞綴類(mods)語料頁,
 * 也就是語料代表被搜尋物品本身的行。
 */
export interface CondGuard {
  hits: (frag: string) => boolean
  itemText: boolean
}

export type AlgoKind = 'numeric' | 'sockets'

/** 數值條件:≥ / ≤ / 區間 */
export type RangeOp = 'ge' | 'le' | 'range'

/**
 * 一個演算法項目的輸入值(分享碼的 `numeric:{pageId:{entryId: AlgoValue}}`)。
 * range:min / max(缺 = 無界;兩者都有 = 區間);select / colors:choice;count:choice(顏色)+ min(數量)。
 */
export interface AlgoValue {
  min?: number
  max?: number
  choice?: string
  /** 「任 n 個」時這一條單獨中就算數(目前只有碑牌詞綴;at-least.ts) */
  solo?: true
}

export interface AlgoOption {
  id: string
  zh: string
  en: string
}

export type AlgoInput =
  | { kind: 'range', digits: 1 | 2 | 3, percent: boolean, ops: RangeOp[], lo: number, hi: number, def: AlgoValue }
  | { kind: 'select', options: AlgoOption[], def: AlgoValue }
  /** 鏈接顏色:choice = 顏色字母串(r / g / b),例如 "rgb"、"rrg";總數 2…maxTotal */
  | { kind: 'colors', maxTotal: number, def: AlgoValue }
  /** 插槽顏色數:choice = 顏色(r / g / b / w)、min = 至少幾個 */
  | { kind: 'count', options: AlgoOption[], lo: number, hi: number, def: AlgoValue }
  /**
   * 稀有度 | 汙染條件列(第 40 步,rarity.ts):稀有度可多選、汙染二選一(可都不選);
   * choice = 稀有度字母(n / m / r / u)+ 選填 `|u`(未汙染)/ `|c`(已汙染),舊單字 normal / magic / rare / unique 照讀
   */
  | { kind: 'rarity', options: AlgoOption[], corruption: AlgoOption[], def: AlgoValue }

export interface AlgoEntry extends RegexEntry {
  input: AlgoInput
  /** 片段對繁中客戶端的顯示假設尚未進遊戲實測(UI 標「待實測」) */
  untested?: boolean
  /** 產生片段;輸入不成立(例如空區間)回 null */
  fragment: (v: AlgoValue, lang: RegexLang) => string | null
  /**
   * 同一頁同一 anyGroup 的勾選併成**一個** term(`a|b`,任一成立);沒有 = 各自一個 AND term。
   * 商店頁的連結 / 顏色類是 'sockets'(2026-10-31 使用者裁定:逛商店是「任一種好東西就亮」)
   */
  anyGroup?: string
  /**
   * 數值條件跟著面板模式(2026-12-19 使用者裁定):「含任一個」時,數值區的與宿主頁詞綴併進同一個 any term,
   * 獨立頁(物品詞綴數值)的併成自己的一個 term;「全部都有」「一個都沒有」照舊各自一個 AND term。
   */
  followMode?: boolean
  /**
   * 一列輸出多個 term(第 40 步條件列:稀有度、汙染各一個);有它時 combine 逐 term 加入,`fragment` 只是顯示用(以空白相連)。
   * 沒有任何 term = null(與 fragment 相同,當成輸入不成立)
   */
  terms?: (v: AlgoValue, lang: RegexLang) => string[] | null
  /**
   * R10,只在稀有度 | 汙染條件列:combine 把參與合併的所有條件列併成一個選取(稀有度取交集、汙染須一致),
   * 再以它與語料防護(`guard`;沒有語料頁參與 = null)要 term(依序 [稀有度?, 汙染?];沒有 = null)
   */
  condTerms?: (c: RarityChoice, lang: RegexLang, guard: CondGuard | null) => string[] | null
  /**
   * 語料行(原文,含 `#`)本身就是這個項目要比對的對象 → combine 的 fragment 衝突檢查略過它(第 35 步:
   * 階級片段比對名稱「（階級 N）」,地圖詞綴頁的隱藏行收了魔法地圖名稱「堅定的地圖（階級#）」,中了是對的)
   */
  ownLine?: (line: string) => boolean
}

export interface AlgoPage extends RegexPage {
  kind: AlgoKind
  entries: AlgoEntry[]
  /**
   * 嵌入式數值區(第 32 步):宿主詞綴頁 id。有值 = 不出現在頁面下拉選單,顯示在宿主頁頂端、合併時緊接宿主頁
   * (見 ../sections.ts)。
   */
  sectionOf?: string
}

export function isAlgoPage (p: RegexPage | null | undefined): p is AlgoPage {
  return !!p && (p.kind === 'numeric' || p.kind === 'sockets')
}

/** 由 min / max 推 ≥ / ≤ / 區間;都沒有 = null(不成立) */
export function rangeOp (v: AlgoValue | undefined): RangeOp | null {
  if (!v) return null
  const hasMin = typeof v.min === 'number' && Number.isFinite(v.min)
  const hasMax = typeof v.max === 'number' && Number.isFinite(v.max)
  if (hasMin && hasMax) return 'range'
  if (hasMin) return 'ge'
  if (hasMax) return 'le'
  return null
}

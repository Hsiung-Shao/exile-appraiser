/**
 * 輿圖「加成統計」(2026-12-09,移植 PobTools `atlas_stat_agg.cpp`):已配置節點的詞條依模板加總。
 * - 沒有數字 = 布林(只列一次);一個數字 = 依「數字換成 #」的模板加總;多個數字 = 原句、計數。
 * - 中文:拿英文代表句的翻譯,找到值相同的數字換成總和;找不到 = 顯示英文(zhFallback)。
 */

export interface StatNumTok { pos: number, len: number, val: number, plus: boolean }

const isDigit = (c: string | undefined) => c != null && c >= '0' && c <= '9'
const isAsciiAlnum = (c: string | undefined) => c != null && /[A-Za-z0-9]/.test(c)

/** 數字(可帶小數);前面的 +/- 只在再前面不是英數字時算進去 */
export function findStatNumbers (s: string): StatNumTok[] {
  const out: StatNumTok[] = []
  let i = 0
  const n = s.length
  while (i < n) {
    if (!isDigit(s[i])) { i++; continue }
    let start = i
    if (start > 0 && (s[start - 1] === '+' || s[start - 1] === '-')) {
      if (start === 1 || !isAsciiAlnum(s[start - 2])) start--
    }
    let j = i
    while (j < n && isDigit(s[j])) j++
    if (j + 1 < n && s[j] === '.' && isDigit(s[j + 1])) {
      j++
      while (j < n && isDigit(s[j])) j++
    }
    out.push({ pos: start, len: j - start, val: parseFloat(s.slice(start, j)), plus: s[start] === '+' })
    i = j
  }
  return out
}

/** 四位小數內去尾零;forcePlus 非負加「+」 */
export function fmtStatNum (v: number, forcePlus = false): string {
  const r = Math.round(v * 10000) / 10000
  let s: string
  if (Math.abs(r - Math.round(r)) < 1e-9) s = String(Math.round(r))
  else s = r.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')
  if (forcePlus && r >= 0) s = '+' + s
  return s
}

/** `[A|B]` → B、`[A]` → A(GGG 詞條的標記) */
export function stripStatMarkup (s: string): string {
  if (!s.includes('[')) return s
  let out = ''
  let i = 0
  while (i < s.length) {
    if (s[i] === '[') {
      const close = s.indexOf(']', i + 1)
      if (close >= 0) {
        const bar = s.indexOf('|', i + 1)
        const start = bar >= 0 && bar < close ? bar + 1 : i + 1
        out += s.slice(start, close)
        i = close + 1
        continue
      }
    }
    out += s[i++]
  }
  return out
}

export type StatAggKind = 'summed' | 'boolean' | 'multi'

export interface StatAggGroup {
  kind: StatAggKind
  /** summed:英文模板(# 佔位);其他:原英文句 */
  key: string
  sum: number
  count: number
  plusSign: boolean
  /** 加總用的不同英文句 + 各自的值 */
  reps: Array<[string, number]>
  dispEn: string
  dispZh: string
  zhFallback: boolean
  searchKey: string
}

export class StatAggregator {
  readonly groups: StatAggGroup[] = []
  private readonly pos = new Map<string, number>()

  add (line: string): void {
    const toks = findStatNumbers(line)
    let kind: StatAggKind
    let key: string
    if (toks.length === 0) { kind = 'boolean'; key = line } else if (toks.length === 1) {
      kind = 'summed'
      key = line.slice(0, toks[0].pos) + '#' + line.slice(toks[0].pos + toks[0].len)
    } else { kind = 'multi'; key = line }
    const mapKey = kind[0] + ':' + key
    const at = this.pos.get(mapKey)
    if (at == null) {
      this.pos.set(mapKey, this.groups.length)
      this.groups.push({
        kind, key, count: 1,
        sum: kind === 'summed' ? toks[0].val : 0,
        plusSign: kind === 'summed' ? toks[0].plus : false,
        reps: kind === 'summed' ? [[line, toks[0].val]] : [],
        dispEn: '', dispZh: '', zhFallback: false, searchKey: ''
      })
      return
    }
    const g = this.groups[at]
    g.count++
    if (kind === 'summed') {
      g.sum += toks[0].val
      if (!g.reps.some(r => r[0] === line)) g.reps.push([line, toks[0].val])
    }
  }

  /** 組顯示字串;zh = 英文句 → 繁中(沒有翻譯回傳原字串),null = 不顯示中文 */
  build (zh: ((en: string) => string) | null): StatAggGroup[] {
    for (const g of this.groups) {
      g.zhFallback = false
      if (g.kind !== 'summed') {
        g.dispEn = g.key
        g.dispZh = zh ? zh(g.key) : g.key
      } else {
        const hash = g.key.indexOf('#')
        g.dispEn = g.key.slice(0, hash) + fmtStatNum(g.sum, g.plusSign) + g.key.slice(hash + 1)
        g.dispZh = ''
        if (zh) {
          for (const [en, repVal] of g.reps) {
            const z = zh(en)
            if (z === en) continue
            for (const t of findStatNumbers(z)) {
              if (Math.abs(t.val - repVal) < 1e-6) {
                g.dispZh = z.slice(0, t.pos) + fmtStatNum(g.sum, t.plus) + z.slice(t.pos + t.len)
                break
              }
            }
            if (g.dispZh) break
          }
        }
        if (!g.dispZh) { g.dispZh = g.dispEn; g.zhFallback = true }
      }
      g.dispEn = stripStatMarkup(g.dispEn)
      g.dispZh = stripStatMarkup(g.dispZh)
      g.searchKey = (g.key + '\n' + g.dispEn + '\n' + g.dispZh).toLowerCase()
    }
    return this.groups
  }
}

// 演算法頁:地圖 / 換界石的數值條件(kind 'numeric');第 32 步起是宿主詞綴頁頂端的數值區(`sectionOf`)。
// 每條 = clientstrings 標籤(`labels[key]`,暫代檔 data/regex/labels.<game>.json 或 schema 2 資料檔的 `labels`)+ 數值正則。
// 標籤缺鍵 → 該條不出現(不猜譯名)。
import type { RegexGame, RegexLabels, RegexLang } from '../data'
import { rangeRegex } from '../numeric'
import { isTierNameLine, labelBase, mapTierFragment, shortPropertyFragment } from './frag'
import { RARITY_LABEL_KEYS, rarityConditionEntry } from '../rarity'
import { rangeOp, type AlgoEntry, type AlgoOption, type AlgoPage, type AlgoValue, type RangeOp } from './types'

interface NumSpec {
  id: string
  key: string
  /** 標籤結尾、同頁不會中別行的幾個字(frag.ts shortPropertyFragment;測試 numeric-short.test.ts) */
  short?: { zh: string, en: string }
  digits: 1 | 2 | 3
  percent: boolean
  def: AlgoValue
  ops?: RangeOp[]
  lo?: number
  hi?: number
}

const ALL_OPS: RangeOp[] = ['ge', 'le', 'range']

// 更多聖甲蟲(`ItemDisplayMapScarabDropBonus`)2026-11-08 移除:3.30 拿掉聖甲蟲。舊存檔勾過它 → 還原時算進 missed
// 物品數量(`quantity`)2026-11-26 換成輿圖掉落物(`atlas_drops`):3.30 地圖拿掉物品數量(Discord 回報)。舊存檔勾過它 → 算進 missed
const POE1_MAP: NumSpec[] = [
  { id: 'tier', key: 'ItemDisplayMapTier', digits: 2, percent: false, def: { min: 16 }, lo: 1, hi: 17 },
  { id: 'atlas_drops', key: 'ItemDisplayMapDropScalingBonus', short: { zh: '落物', en: 'Drops' }, digits: 3, percent: true, def: { min: 80 } },
  { id: 'rarity', key: 'ItemDisplayMapRarityIncrease', short: { zh: '稀有度', en: 'Rarity' }, digits: 3, percent: true, def: { min: 80 } },
  { id: 'pack', key: 'ItemDisplayMapPackSizeIncrease', short: { zh: '大小', en: 'Size' }, digits: 3, percent: true, def: { min: 30 } },
  { id: 'currency', key: 'ItemDisplayMapCurrencyDropBonus', short: { zh: '通貨', en: 'Currency' }, digits: 3, percent: true, def: { min: 50 } },
  { id: 'maps', key: 'ItemDisplayMapMapDropBonus', short: { zh: '地圖', en: 'Maps' }, digits: 3, percent: true, def: { min: 50 } },
  { id: 'divination', key: 'ItemDisplayMapDivinationCardDropBonus', short: { zh: '運卡', en: 'Cards' }, digits: 3, percent: true, def: { min: 50 } }
]

const POE2_WAYSTONE: NumSpec[] = [
  { id: 'tier', key: 'ItemDisplayMapTier', digits: 2, percent: false, def: { min: 15 }, lo: 1, hi: 16 },
  { id: 'rarity', key: 'ItemDisplayMapItemRarity', short: { zh: '品稀有度', en: 'm Rarity' }, digits: 3, percent: true, def: { min: 50 } },
  { id: 'pack', key: 'ItemDisplayMapPack', short: { zh: '大小', en: 'Size' }, digits: 3, percent: true, def: { min: 30 } },
  { id: 'monster_rarity', key: 'ItemDisplayMapMonsterRarity', short: { zh: '物稀有度', en: 'r Rarity' }, digits: 3, percent: true, def: { min: 30 } },
  { id: 'waystone_drop', key: 'ItemDisplayMapWaystoneDropChance', short: { zh: '落機率', en: 'Chance' }, digits: 3, percent: true, def: { min: 100 } },
  { id: 'magic_monsters', key: 'ItemDisplayMapMagicMonsterQuantityBonus', short: { zh: '法怪物', en: 'c Monsters' }, digits: 3, percent: true, def: { min: 30 } },
  { id: 'rare_monsters', key: 'ItemDisplayMapRareMonsterQuantityBonus', short: { zh: '有怪物', en: 'e Monsters' }, digits: 3, percent: true, def: { min: 30 } },
  { id: 'experience', key: 'ItemDisplayMapExperienceGained', short: { zh: '經驗值', en: 'Gained' }, digits: 3, percent: true, def: { min: 20 } },
  { id: 'effectiveness', key: 'ItemDisplayMapMonsterEffectiveness', short: { zh: '效能', en: 'ness' }, digits: 3, percent: true, def: { min: 20 } }
]

/**
 * 稀有度列(第 35 步;第 40 步起是「稀有度 | 汙染」條件列,rarity.ts):id 仍是 `item_rarity_class`、預設仍是 `rare`
 * → 舊值照讀、輸出逐字相同;稀有度可多選、多了汙染二選一。放在數值區最後(不插隊)。
 */
export const RARITY_ENTRY_ID = 'item_rarity_class'

/**
 * 換界石「詞綴數量」(2026-12-31 使用者要求)。遊戲搜尋不能數詞綴,但換界石的「可用的復活數」= 6 − 詞綴數、最少 0
 * (國際服掛單 24 件逐件對過:1 條 = 5 … 5 條 = 1、7 條以上 = 0)→ 換算成復活數那一行。6 條與更多條分不出來,所以上限 6 = 6 條以上。
 */
const REVIVES_KEY = 'NumberOfPortalsPerWaystone'
const MAX_REVIVES = 6

function affixCountEntry (labels: RegexLabels): AlgoEntry | null {
  const zh = labels.zh[REVIVES_KEY]
  const en = labels.en[REVIVES_KEY]
  if (!zh || !en) return null
  const name = { zh: labelBase(zh).replace(/^可用的/, ''), en: labelBase(en).replace(/^Revives /, '') }
  return {
    id: 'affix_count',
    g: 0,
    t17: false,
    affixZh: '',
    zh: ['詞綴數量(6 = 6 條以上)'],
    en: ['Modifiers (6 = 6 or more)'],
    hiddenZh: [],
    hiddenEn: [],
    input: { kind: 'range', digits: 1, percent: false, ops: ALL_OPS, lo: 0, hi: MAX_REVIVES, def: { min: MAX_REVIVES } },
    fragment: (v, lang) => {
      if (!rangeOp(v)) return null
      const revives = (n: number) => Math.max(0, MAX_REVIVES - n)
      const re = rangeRegex({ min: revives(v.max ?? MAX_REVIVES), max: revives(v.min ?? 0) }, { digits: 1 })
      return re ? `${name[lang]}: ${re}` : null
    }
    // 沒有 followMode:篩哪一種換界石,跟勾選的詞綴同時成立(同階級)
  }
}

/** 本檔用到的 clientstrings 鍵(測試檢查它們都在 labels 暫代檔裡) */
export const NUMERIC_LABEL_KEYS: Record<RegexGame, string[]> = {
  poe1: [...POE1_MAP.map(s => s.key), ...RARITY_LABEL_KEYS],
  poe2: [...POE2_WAYSTONE.map(s => s.key), REVIVES_KEY, ...RARITY_LABEL_KEYS]
}

export function labelOf (labels: RegexLabels, key: string, lang: RegexLang): string | undefined {
  return (lang === 'zh' ? labels.zh : labels.en)[key]
}

function numEntry (s: NumSpec, labels: RegexLabels): AlgoEntry | null {
  const zh = labels.zh[s.key]
  const en = labels.en[s.key]
  if (!zh || !en) return null
  return {
    id: s.id,
    g: 0,
    t17: false,
    affixZh: '',
    zh: [labelBase(zh)],
    en: [labelBase(en)],
    hiddenZh: [],
    hiddenEn: [],
    input: {
      kind: 'range', digits: s.digits, percent: s.percent, ops: s.ops ?? ALL_OPS,
      lo: s.lo ?? 0, hi: s.hi ?? (s.digits === 3 ? 999 : 99), def: s.def
    },
    // 階級在物品名稱「（階級 N）」,不在屬性行(見 frag.ts mapTierFragment);其餘是「標籤: +N%」屬性行
    fragment: s.id === 'tier'
      ? (v, lang) => mapTierFragment(v, s.digits, lang, s.hi ?? 0)
      : (v, lang) => shortPropertyFragment(lang === 'zh' ? zh : en, s.short?.[lang], v, s.digits),
    // 階級 = 篩哪一種地圖,不跟模式(否則「含任一個」只要階級符合就亮)
    ...(s.id === 'tier' ? { ownLine: isTierNameLine } : { followMode: true })
  }
}

export function numericPages (game: RegexGame, labels: RegexLabels | null): AlgoPage[] {
  if (!labels) return []
  const specs = game === 'poe1' ? POE1_MAP : POE2_WAYSTONE
  const entries = [...specs.map(s => numEntry(s, labels)), game === 'poe2' ? affixCountEntry(labels) : null, rarityConditionEntry(labels, RARITY_ENTRY_ID, 'rare')].filter((e): e is AlgoEntry => e !== null)
  if (!entries.length) return []
  const poe1 = game === 'poe1'
  return [{
    game,
    id: poe1 ? 'map_numeric' : 'waystone_numeric',
    kind: 'numeric',
    // 第 32 步起嵌在詞綴頁頂端(不是獨立頁);id 只在內部使用(合併的 perPage、golden 雜湊)
    sectionOf: poe1 ? 'map_mods' : 'waystone_mods',
    title: poe1 ? '地圖數值條件' : '換界石數值條件',
    titleEn: poe1 ? 'Map values' : 'Waystone values',
    note: poe1
      ? '地圖屬性行(階級、輿圖掉落物、稀有度…)的數值條件,跟著上方模式:含任一個 = 與詞綴一起算,任一成立;其他模式每條都要成立。階級、稀有度、汙染一律要成立。標籤取自 GGPK clientstrings;只取標籤結尾幾個字,比對「標籤: +N%」,階級比對名稱「（階級 N）」。'
      : '換界石屬性行(階級、稀有度、怪群大小…)的數值條件,跟著上方模式:含任一個 = 與詞綴一起算,任一成立;其他模式每條都要成立。階級、詞綴數量、稀有度、汙染一律要成立。遊戲搜尋不能直接數詞綴,詞綴數量是換算成「可用的復活數」(6 減詞綴數)去比對,所以 6 條與更多條分不出來。標籤取自 GGPK clientstrings;只取標籤結尾幾個字,比對「標籤: +N%」,階級比對名稱「（階級 N）」。',
    limit: 250,
    groups: ['數值'],
    groupsEn: ['Values'],
    entries,
    ambientZh: [],
    ambientEn: [],
    namePrefixZh: [],
    nameSuffixZh: [],
    namePrefixEn: [],
    nameSuffixEn: []
  }]
}

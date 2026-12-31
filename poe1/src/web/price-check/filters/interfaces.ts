import type { ItemInfluence, ItemCategory } from '@/parser'
import type { StatCalculated } from '@/parser/modifiers'
import type { ModCount } from '@exile-appraiser/core/games/mod-count'
import type { RarityFilter } from '@exile-appraiser/core/games/rarity-choice'

export interface FilterPreset {
  id: string
  filters: ItemFilters
  stats: FilterOrGroup[]
}

interface SearchFilter {
  name?: string
  nameTrade?: string
  baseType?: string
  baseTypeTrade?: string
  discriminatorTrade?: string
  category?: ItemCategory
}

interface SearchFilterSub extends SearchFilter {
  sub?: SearchFilter & { disabled: boolean }
}

export interface ItemFilters {
  searchExact: SearchFilterSub
  searchRelaxed?: SearchFilterSub & { disabled: boolean }
  // exile-appraiser: 2026-12-25 GitHub issue #210:可改選稀有度(`choices` = 選單的選項)
  rarity?: RarityFilter & { disabled: boolean }
  linkedSockets?: FilterNumeric
  whiteSockets?: FilterNumeric
  corrupted?: {
    value: boolean
    exact?: boolean
  }
  // exile-appraiser: 2026-12-23 使用者要求:像汙染一樣選物品是否破裂、不指定哪條詞綴;null = 不限,`selectable` = 名稱列畫按鈕
  fractured?: {
    value: boolean | null
    selectable?: boolean
  }
  imbuedGem?: {
    disabled: true
  }
  mirrored?: {
    disabled: boolean
    hidden: boolean
  }
  split?: {
    disabled: boolean
    hidden: boolean
  }
  foil?: {
    disabled: boolean
  }
  foulborn?: {
    value: boolean
  }
  vestigial?: {
    value: boolean
  }
  influences?: Array<{
    value: ItemInfluence
    disabled: boolean
  }>
  quality?: FilterNumeric
  gemLevel?: FilterNumeric
  mapTier?: FilterNumeric
  mapBlighted?: {
    value: 'Blighted' | 'Blight-ravaged' | false
  }
  mapCompletionReward?: {
    name: string
    nameTrade: string
  }
  itemLevel?: FilterNumeric
  stackSize?: FilterNumeric
  unidentified?: {
    value: true
    disabled: boolean
  }
  // exile-appraiser: 3.30 未鑑定階級與「命運」(交易站 misc_filters.unidentified_tier / fated)
  unidentifiedTier?: FilterNumeric
  fated?: { disabled: boolean }
  // exile-appraiser: 3.30「二次汙染」(交易站 misc_filters.twice_corrupted)
  twiceCorrupted?: { disabled: boolean }
  veiled?: {
    statRefs: string[]
    disabled: boolean
  }
  areaLevel?: FilterNumeric
  /**
   * 最後通牒雕刻。`challenge` / `reward` 是交易站的 option id(值來自 GGPK 的 ident);
   * `sacrifice` 是「需求獻祭」那一行的物品名,只有查得到對應資料列時才會填。
   */
  ultimatum?: {
    challenge?: string
    reward?: string
    sacrifice?: string
    /** 獎勵的傳奇名(交易站 `ultimatum_output`),查得到資料列才填 */
    rewardUnique?: string
    disabled: boolean
  }
  sentinelCharge?: FilterNumeric
  /** exile-appraiser: 2026-11-26 GitHub issue #76 已儲存經驗(交易站 misc_filters.stored_experience) */
  storedExperience?: FilterNumeric
  trade: {
    offline: boolean
    merchantOnly: boolean
    listed: string | null
    currency: string | null
    league: string
    collapseListings: 'api' | 'app'
    collapseMerchant: boolean
  }
}

export interface FilterNumeric {
  value: number
  max?: number | undefined
  disabled: boolean
}

export type FilterOrGroup =
  | StatFilter
  | FilterGroup

export interface FilterGroup {
  group: 'not' | 'one' | 'mercenary'
  expanded: boolean // NOTE: mutable in UI
  meta: StatFilter
  stats: StatFilter[]
}

export interface StatFilter {
  group?: never
  tradeId: string[]
  statRef: string
  text: string
  tag: FilterTag
  oils?: string[]
  mercenary?: { icon?: string, tier?: number }
  sources: StatCalculated['sources']
  not?: true
  roll?: {
    value: number
    min: number | '' | undefined // NOTE: mutable in UI
    max: number | '' | undefined // NOTE: mutable in UI
    default: { min: number, max: number }
    bounds?: { min: number, max: number }
    tradeInvert?: boolean
    dp: boolean
    isNegated: boolean
    goodness?: number
  }
  option?: {
    value: number // NOTE: mutable in UI
  }
  hidden?: string
  disabled: boolean // NOTE: mutable in UI
  // exile-appraiser: 2026-10-16 詞綴全部列出(mechanism-toggle.ts)。
  // revealed = 本來被丟掉、現在列出的原始詞綴列:preset 的自動勾選跳過、不計入「可見列數」;
  // fromAggregate = 被偽屬性 / 防禦 / DPS 合計吃掉的原始詞綴列:未勾選時不送進查詢(避免條件數暴增)。
  revealed?: boolean
  fromAggregate?: boolean
  // noMechanism = 這件物品不給機制選擇(傳奇 / 普通、地圖類;create-presets 標,查詢端沒有 item 時靠它)
  noMechanism?: boolean
  // mechanismExclude = 使用者在機制選擇選了「一般」(預設「不限」= 不排除;2026-10-18)
  mechanismExclude?: boolean
  // exile-appraiser: 2026-12-31 「詞綴數量」列(mod-count.ts);沒勾不送
  modCount?: ModCount
}

const _INTERNAL_TRADE_IDS = [
  'item.not_group',
  'item.count_one_group',
  'item.base_percentile',
  'item.memory_strands',
  'item.armour',
  'item.evasion_rating',
  'item.energy_shield',
  'item.ward',
  'item.block',
  'item.total_dps',
  'item.physical_dps',
  'item.elemental_dps',
  'item.crit',
  'item.aps',
  'item.has_empty_modifier',
  'item.mercenary_6link',
  'item.map_item_quantity',
  'item.map_atlas_drops', // exile-appraiser: 3.30 輿圖掉落物
  'item.map_item_rarity',
  'item.map_pack_size',
  'item.heist_job_lockpicking',
  'item.heist_job_bruteforce',
  'item.heist_job_perception',
  'item.heist_job_demolition',
  'item.heist_job_counterthaumaturgy',
  'item.heist_job_trapdisarmament',
  'item.heist_job_agility',
  'item.heist_job_deception',
  'item.heist_job_engineering',
  'item.heist_target_priceless',
  'item.heist_wings_revealed',
  'item.heist_wings_total',
  'item.chart_sulphur'
] as const

export type InternalTradeId = typeof _INTERNAL_TRADE_IDS[number]
export const INTERNAL_TRADE_IDS = _INTERNAL_TRADE_IDS as readonly string[]

export enum ItemHasEmptyModifier {
  Any = 0,
  Prefix = 1,
  Suffix = 2
}

export enum FilterTag {
  Pseudo = 'pseudo',
  Explicit = 'explicit',
  Implicit = 'implicit',
  Crafted = 'crafted',
  Enchant = 'enchant',
  Scourge = 'scourge',
  Fractured = 'fractured',
  Corrupted = 'corrupted',
  Synthesised = 'synthesised',
  Foulborn = 'foulborn',
  Vestigial = 'vestigial',
  Eldritch = 'eldritch',
  Variant = 'variant',
  Property = 'property',
  Shaper = 'explicit-shaper',
  Elder = 'explicit-elder',
  Crusader = 'explicit-crusader',
  Hunter = 'explicit-hunter',
  Redeemer = 'explicit-redeemer',
  Warlord = 'explicit-warlord',
  Delve = 'explicit-delve',
  Unveiled = 'explicit-veiled',
  Incursion = 'explicit-incursion',
  Infamous = 'explicit-infamous',
  Essence = 'explicit-essence',
  Brick = 'brick',
  MercenaryPrimary = 'mercenary-primary',
  MercenarySecondary = 'mercenary-secondary',
  MercenaryUtility = 'mercenary-utility',
  MercenarySupport = 'mercenary-support',
  FilterGroup = 'filter-group'
}

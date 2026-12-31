import { BaseType } from "@/assets/data";
import type { ItemInfluence, ItemCategory } from "@/parser";
import type { StatCalculated } from "@/parser/modifiers";
import type { ParsedItem } from "@/parser/ParsedItem";
import type { ModCount } from "@exile-appraiser/core/games/mod-count";
import type { RarityFilter } from "@exile-appraiser/core/games/rarity-choice";

export interface FilterPreset {
  id: string;
  filters: ItemFilters;
  stats: StatFilter[];
}

interface SearchFilter {
  name?: string;
  nameTrade?: string;
  baseType?: string;
  baseTypeTrade?: string;
  category?: ItemCategory;
}

export interface Suggestion {
  type: "exalted";
  text?: string;
  text2?: string;
  confidenceLevel?: "Low" | "Medium" | "High";
}

export interface ItemFilters {
  searchExact: SearchFilter;
  searchRelaxed?: SearchFilter & { disabled: boolean };
  discriminator?: {
    value?: string;
    trade: string;
  };
  // exile-appraiser: 2026-12-25 GitHub issue #210:可改選稀有度(`choices` = 選單的選項)
  rarity?: RarityFilter;
  socketNumber?: FilterNumeric;
  linkedSockets?: FilterNumeric;
  whiteSockets?: FilterNumeric;
  // exile-appraiser: 2026-12-28 `total` = 有插槽綁定(拔不起來)的增幅 → 查總增幅插槽,見 create-item-filters.ts
  augmentSockets?: FilterNumeric & { total?: true };
  itemEditorSelection?: { disabled: boolean; editing: boolean; value: string };
  corrupted?: {
    value: boolean;
    exact?: boolean;
  };
  // exile-appraiser: 2026-12-23 使用者要求:像汙染一樣選物品是否破裂、不指定哪條詞綴;null = 不限,`selectable` = 名稱列畫按鈕
  fractured?: {
    value: boolean | null;
    selectable?: boolean;
  };
  mirrored?: {
    disabled: boolean;
  };
  sanctified?: {
    disabled: boolean;
  };
  foil?: {
    disabled: boolean;
  };
  influences?: Array<{
    value: ItemInfluence;
    disabled: boolean;
  }>;
  quality?: FilterNumeric;
  gemLevel?: FilterNumeric;
  mapTier?: FilterNumeric;
  mapBlighted?: {
    value: NonNullable<ParsedItem["mapBlighted"]>;
  };
  itemLevel?: FilterNumeric;
  stackSize?: FilterNumeric;
  unidentified?: {
    value: true;
    disabled: boolean;
  };
  unidentifiedTier?: {
    value: number;
    disabled: boolean;
  };
  veiled?: {
    statRefs: string[];
    veiledCount: number;
    disabled: boolean;
  };
  awardedAscendancyPoints?: FilterNumeric;
  ultimatumHint?: {
    value: "Victorious" | "Cowardly" | "Deadly";
    disabled: boolean;
  };
  areaLevel?: FilterNumeric;
  heistWingsRevealed?: FilterNumeric;
  sentinelCharge?: FilterNumeric;
  trade: {
    offline: boolean;
    onlineInLeague: boolean;
    listingType: "any" | "online" | "securable" | "available" | "onlineleague";
    listed: string | undefined;
    currency: string | undefined;
    league: string;
    collapseListings: "api" | "app";
  };
  tempAugmentStorage?: StatFilter[];
  requires?: {
    level?: FilterNumeric;
    str?: FilterNumeric;
    dex?: FilterNumeric;
    int?: FilterNumeric;
  };
}

export interface FilterNumeric {
  value: number;
  max?: number | undefined;
  disabled: boolean;
}

export interface FilterDropdown {
  value: string;
  disabled: boolean;
  options: Array<{ label: string; value: string }>;
}

export interface StatFilterRoll {
  value: number;
  /** exile-appraiser: 三個以上數值的詞綴,條件列各 # 顯示自己的數值(查詢與輸入框仍是平均 `value`) */
  parts?: number[];
  min: number | "" | undefined; // NOTE: mutable in UI
  max: number | "" | undefined; // NOTE: mutable in UI
  default: { min: number; max: number };
  bounds?: { min: number; max: number };
  tradeInvert?: boolean;
  dp: boolean;
  isNegated: boolean;
  goodness?: number;
}

export interface StatFilter {
  tradeId: string[];
  statRef: string;
  text: string;
  tag: FilterTag;
  oils?: string[];
  sources: StatCalculated["sources"];
  roll?: StatFilterRoll;
  option?: {
    value: number; // NOTE: mutable in UI
  };
  hidden?: string;
  disabled: boolean; // NOTE: mutable in UI
  additionalInfo?: {
    elementalInfo?: {
      [key: string]: StatFilterRoll;
    };
    emptyModifierInfo?: Record<ItemHasEmptyModifier, number>;
  };
  editorAdded?: BaseType;
  // exile-appraiser: 2026-10-16 詞綴全部列出(mechanism-toggle.ts)。
  // revealed = 本來被藏起 / 丟掉、現在列出的原始詞綴列:preset 的自動勾選跳過、不計入「可見列數」;
  // fromAggregate = 被偽屬性合計吃掉的原始詞綴列:未勾選時不送進查詢(避免條件數暴增)。
  revealed?: boolean;
  fromAggregate?: boolean;
  // noMechanism = 這件物品不給機制選擇(傳奇 / 普通、換界石 / 碑牌 / 地圖類;create-presets 標)
  noMechanism?: boolean;
  // mechanismExclude = 使用者在機制選擇選了「一般」(預設「不限」= 不排除;2026-10-18)
  mechanismExclude?: boolean;
  // exile-appraiser: 2026-12-31 「詞綴數量」列(mod-count.ts);沒勾不送
  modCount?: ModCount;
  // exile-appraiser: 2026-11-28 沒有數字的反向寫法(「…相當不幸」「…帶來厄運」):交易站同一個 id、不幸 = 負值 → 查詢送 max -1
  negatedFlag?: boolean;
}

export const _INTERNAL_TRADE_IDS = [
  // #region DO NOT ADD OR REMOVE
  "item.base_percentile",
  "item.armour",
  "item.evasion_rating",
  "item.energy_shield",
  "item.block",
  "item.total_dps",
  "item.physical_dps",
  "item.elemental_dps",
  "item.crit",
  "item.aps",
  "item.has_empty_modifier",
  "item.spirit",
  // #endregion DO NOT ADD OR REMOVE
  // KEEP AS 12 number, maybe fix this to be better later
  "item.has_elemental_affix",
  "item.has_elemental_fire_affix",
  "item.has_elemental_cold_affix",
  "item.has_elemental_lightning_affix",
  // KEEP above in order and as 12-15
  "item.reload_time",
  "item.map_revives",
  "item.map_pack_size",
  "item.map_drop_chance",
  "item.map_item_rarity",
  "item.map_magic_monsters",
  "item.map_rare_monsters",
  "item.map_gold",
  "item.runic_ward",
  "item.duplicates",
] as const;

export type InternalTradeId = (typeof INTERNAL_TRADE_IDS)[number];
export const INTERNAL_TRADE_IDS = _INTERNAL_TRADE_IDS as readonly string[];

export enum ItemHasEmptyModifier {
  Any = 0,
  Prefix = 1,
  Suffix = 2,
}
export enum ItemIsElementalModifier {
  Any = 0,
  Fire = 1,
  Cold = 2,
  Lightning = 3,
}

export enum FilterTag {
  Pseudo = "pseudo",
  Explicit = "explicit",
  Implicit = "implicit",
  Crafted = "crafted",
  Enchant = "enchant",
  Scourge = "scourge",
  Fractured = "fractured",
  Corrupted = "corrupted",
  Synthesised = "synthesised",
  Eldritch = "eldritch",
  Variant = "variant",
  Property = "property",
  Shaper = "explicit-shaper",
  Elder = "explicit-elder",
  Crusader = "explicit-crusader",
  Hunter = "explicit-hunter",
  Redeemer = "explicit-redeemer",
  Warlord = "explicit-warlord",
  Delve = "explicit-delve",
  Unveiled = "explicit-veiled",
  Incursion = "explicit-incursion",
  Augment = "rune",
  AddedAugment = "added-rune",
  Desecrated = "desecrated",
  Skill = "skill",
  Mutated = "mutated",
}

import { ItemCategory, ParsedItem, ItemRarity } from "@/parser";
import {
  ItemFilters,
  StatFilter,
  INTERNAL_TRADE_IDS,
  InternalTradeId,
  ItemIsElementalModifier,
  FilterTag,
} from "../filters/interfaces";
import { setProperty as propSet } from "dot-prop";
import { DateTime } from "luxon";
// exile-appraiser: Host.proxy → ctx.http;getTradeEndpoint/RATE_LIMIT_RULES → tradeSession(ctx.realm)
import {
  TradeResponse,
  Account,
  adjustRateLimits,
  preventQueueCreation,
  tradeSession,
} from "./common";
import type { TradeContext } from "@exile-appraiser/core/games/adapter";
import { tradeApiBase } from "@exile-appraiser/core/realm";
import { includesHiddenZero, outsideRange } from "@exile-appraiser/core/games/zero-roll"; // exile-appraiser: 骰到 0 的詞綴
import { tradeListError } from "@exile-appraiser/core/http"; // exile-appraiser: GitHub issue #97
import { STAT_BY_REF, CLIENT_STRINGS as _$ } from "@/assets/data";
import { RateLimiter } from "./RateLimiter";
import { ModifierType } from "@/parser/modifiers";
import { Cache } from "./Cache";
import { parseAffixStrings } from "@/parser/Parser";
import { displayZhFor } from "./display-zh"; // exile-appraiser(第 19 步):懸停浮窗繁中
import {
  CoreCurrency,
  displayRounding,
  DivCurrency,
  usePoeninja,
} from "@/web/background/Prices";
import { getCurrencyDetailsId } from "../trends/getDetailsId";
import { areaLevelByAscendancyPoints } from "../filters/create-item-filters";
import { fracturedItemOption } from "../filters/fractured-toggle"; // exile-appraiser: 2026-12-23 整件物品是否破裂
import { mechanismNotIds } from "../filters/mechanism-toggle"; // exile-appraiser: 2026-10-16 機制選擇「一般」排除

export const CATEGORY_TO_TRADE_ID = new Map([
  [ItemCategory.Map, "map"],
  [ItemCategory.AbyssJewel, "jewel.abyss"],
  [ItemCategory.Amulet, "accessory.amulet"],
  [ItemCategory.Belt, "accessory.belt"],
  [ItemCategory.BodyArmour, "armour.chest"],
  [ItemCategory.Boots, "armour.boots"],
  [ItemCategory.Bow, "weapon.bow"],
  [ItemCategory.Claw, "weapon.claw"],
  [ItemCategory.Dagger, "weapon.dagger"],
  [ItemCategory.FishingRod, "weapon.rod"],
  [ItemCategory.Trap, "weapon.trap"], // exile-appraiser: 1.0.0.2 陷阱
  [ItemCategory.Flask, "flask"],
  [ItemCategory.Gloves, "armour.gloves"],
  [ItemCategory.Helmet, "armour.helmet"],
  [ItemCategory.Jewel, "jewel"],
  [ItemCategory.OneHandedAxe, "weapon.oneaxe"],
  [ItemCategory.OneHandedMace, "weapon.onemace"],
  [ItemCategory.OneHandedSword, "weapon.onesword"],
  [ItemCategory.Quiver, "armour.quiver"],
  [ItemCategory.Ring, "accessory.ring"],
  [ItemCategory.RuneDagger, "weapon.runedagger"],
  [ItemCategory.Sceptre, "weapon.sceptre"],
  [ItemCategory.Shield, "armour.shield"],
  [ItemCategory.Staff, "weapon.staff"],
  [ItemCategory.TwoHandedAxe, "weapon.twoaxe"],
  [ItemCategory.TwoHandedMace, "weapon.twomace"],
  [ItemCategory.TwoHandedSword, "weapon.twosword"],
  [ItemCategory.Wand, "weapon.wand"],
  [ItemCategory.Warstaff, "weapon.warstaff"],
  [ItemCategory.ClusterJewel, "jewel.cluster"],
  [ItemCategory.HeistBlueprint, "heistmission.blueprint"],
  [ItemCategory.HeistContract, "heistmission.contract"],
  [ItemCategory.HeistTool, "heistequipment.heisttool"],
  [ItemCategory.HeistBrooch, "heistequipment.heistreward"],
  [ItemCategory.HeistGear, "heistequipment.heistweapon"],
  [ItemCategory.HeistCloak, "heistequipment.heistutility"],
  [ItemCategory.Trinket, "accessory.trinket"],
  [ItemCategory.SanctumRelic, "sanctum.relic"],
  [ItemCategory.Tincture, "tincture"],
  [ItemCategory.Charm, "flask.charm"],
  [ItemCategory.Crossbow, "weapon.crossbow"],
  [ItemCategory.SkillGem, "gem.activegem"],
  [ItemCategory.SupportGem, "gem.supportgem"],
  [ItemCategory.MetaGem, "gem.metagem"],
  [ItemCategory.Focus, "armour.focus"],
  [ItemCategory.Spear, "weapon.spear"],
  [ItemCategory.Flail, "weapon.flail"],
  [ItemCategory.Buckler, "armour.buckler"],
  [ItemCategory.Tablet, "map.tablet"],
  [ItemCategory.MapFragment, "map.fragment"],
  [ItemCategory.Talisman, "weapon.talisman"],
  [ItemCategory.Waystone, "map.waystone"],
]);

const TOTAL_MODS_TEXT = {
  EMPTY_MODIFIERS: [
    "# Empty Modifiers",
    "# Empty Prefix Modifiers",
    "# Empty Suffix Modifiers",
  ],
  TOTAL_MODIFIERS: ["# Modifiers", "# Prefix Modifiers", "# Suffix Modifiers"],
};

// const INFLUENCE_PSEUDO_TEXT = {
//   [ItemInfluence.Shaper]: 'Has Shaper Influence',
//   [ItemInfluence.Crusader]: 'Has Crusader Influence',
//   [ItemInfluence.Hunter]: 'Has Hunter Influence',
//   [ItemInfluence.Elder]: 'Has Elder Influence',
//   [ItemInfluence.Redeemer]: 'Has Redeemer Influence',
//   [ItemInfluence.Warlord]: 'Has Warlord Influence'
// }

const CONVERT_CURRENCY: Record<string, string> = {
  "greater-orb-of-transmutation": "G. transmute",
  "perfect-orb-of-transmutation": "P. transmute",
  "greater-orb-of-augmentation": "G. aug",
  "perfect-orb-of-augmentation": "P. aug",
  "greater-chaos-orb": "G. chaos",
  "perfect-chaos-orb": "P. chaos",
  "greater-regal-orb": "G. regal",
  "perfect-regal-orb": "P. regal",
  "greater-exalted-orb": "G. exalted",
  "perfect-exalted-orb": "P. exalted",
};

enum TradePropType {
  Unused,
  MapTier,
  MapQuantityBonus,
  MapRarityBonus,
  MapPackSizeBonus,
  GemLevel,
  Quality,
  QualityItemBonus,
  QualitySupportBonus,
  WeaponPhysicalDamage,
  WeaponElementalDamage,
  WeaponChaosDamage,
  WeaponCriticalChance,
  WeaponSpeed,
  WeaponRange,
  ShieldBlock,
  ArmourReduction,
  ArmourEvasion,
  ArmourEnergyShield,
  NetTier,
  GemLevelProgress,
  BestiaryGenus,
  BestiaryGroup,
  BestiaryFamily,
  JewelRadius,
  Spirit,
  SanctumFloors,
  UltimatumRooms,
  Notable,
  HarvestGrowth,
  MonsterLevel,
  StoredExperience,
  StackSize,
  Durability,
  AreaLevel,
  HeistWings,
  HeistEscapeRoutes,
  HeistRewardRooms,
  HeistJobLockpicking,
  HeistJobBruteForce,
  HeistJobPerception,
  HeistJobDemolition,
  HeistJobCounterThaumaturgy,
  HeistJobTrapDisarmament,
  HeistJobAgility,
  HeistJobDeception,
  HeistJobEngineering,
  HeistContractObjective,
  RitualStoneWorldArea,
  IncursionTempleRoom,
  MavenCollectedMaps,
  UltimatumTrialItemRequirement,
  UltimatumTrialReward,
  UltimatumTrialDifficulty,
  ArmourWard,
  ArmourAdaptation,
  QualityGlobalStatsBonus,
  ClassRequirement,
  SentinelDroneUses,
  SentinelDuration,
  SentinelTagLimit,
  SentinelEmpowerment,
  LevelRequirement,
  StrengthRequirement,
  DexterityRequirement,
  IntelligenceRequirement,
  MapMapItemDropChanceBonus,
  MapItemsDropCorruptedChance,
  SanctumResolve,
  SanctumInspiration,
  SanctumGold,
  SanctumMinorBoons,
  SanctumMajorBoons,
  SanctumMinorCurses,
  SanctumMajorCurses,
  SanctumPacts,
  CompletionReward,
  MapConversion,
  ItemLevel,
  CorpseTag,
  MapConversionShaper,
  MapConversionElder,
  MapConversionConqueror,
  MapConversionUnique,
  MapConversionChargedCompass,
  MapConversionMavenInvite,
  MapConversionMemoryLine,
  ScarabUseLimit, // ScrabUseLimit?
  MapMapDropBonus,
  MapScarabDropBonus,
  MapCurrencyDropBonus,
  MapDivinationCardDropBonus,
  ShieldDeflect,
  TrapToolDamage,
  TrapToolSpeed,
  TrapToolDetonationType,
  WeaponRequirement,
  WeaponReloadTime,
  MapPortals,
  ZanaInfluence,
  MapGoldQuantityBonus,
  MapExperienceBonus,
  MapMagicMonstersQuantityBonus,
  MapRareMonstersQuantityBonus,
  ReservationCost,
  MapKeyWorldArea,
  RitualStoneUniqueMonsters,
  RitualStoneOtherMonsters,
}

enum TradeNumberColors {
  White = 0,
  Augmented = 1,
  Unmet = 2,
  Physical = 3,
  Fire = 4,
  Cold = 5,
  Lightning = 6,
  Chaos = 7,
  Unique = 8,
  Unreachable = 9,
  Currency = 10,
  Reward = 11,
  Divination = 12,
  SanctumBoon = 13,
  SanctumCurse = 14,
  SanctumPact = 15,
  GrantedSkill = 25,
  Enchant = 8729,
  Fractured = 8730,
  Desecrated = 8731,
  Sanctified = 8732,
  Mutated = 8733,
}

interface FilterBoolean {
  option?: "true" | "false";
}
interface FilterRange {
  min?: number;
  max?: number;
}

// exile-appraiser: export(符文塑形點選查交易站 `runeshape/trade-lookup.ts` 直接組 body,不經 ParsedItem)
export interface TradeRequest {
  query: {
    status: { option: "available" | "securable" | "online" | "any" };
    name?: string | { discriminator: string; option: string };
    type?: string | { discriminator: string; option: string };
    stats: Array<{
      type: "and" | "if" | "count" | "not";
      value?: FilterRange;
      filters: Array<{
        id: string;
        value?: {
          min?: number;
          max?: number;
          option?: number | string;
        };
        disabled?: boolean;
      }>;
      disabled?: boolean;
    }>;
    filters: {
      type_filters?: {
        filters: {
          rarity?: {
            option?: "nonunique" | "uniquefoil";
          };
          category?: {
            option?: string;
          };
          ilvl?: FilterRange;
          quality?: FilterRange;
        };
      };
      equipment_filters?: {
        filters: {
          // Attacks per Second
          aps?: FilterRange;
          // Armor Rating
          ar?: FilterRange;
          // Block
          block?: FilterRange;
          // Critical Strike Chance
          crit?: FilterRange;
          // Damage (not used)
          // damage?: FilterRange
          // Damage per Second
          dps?: FilterRange;
          // Elemental Damage per Second
          edps?: FilterRange;
          // Energy Shield
          es?: FilterRange;
          // Evasion Rating
          ev?: FilterRange;
          // Physical Damage per Second
          pdps?: FilterRange;
          // Augment Slots (still called rune on trade site)
          rune_sockets?: FilterRange;
          total_augment_sockets?: FilterRange;
          // Spirit
          spirit?: FilterRange;
          // reload time
          reload_time?: FilterRange;
        };
      };
      req_filters?: {
        filters: {
          dex?: FilterRange;
          int?: FilterRange;
          lvl?: FilterRange;
          str?: FilterRange;
        };
      };
      map_filters?: {
        filters: {
          map_tier?: FilterRange;
          map_revives?: FilterRange;
          map_packsize?: FilterRange;
          map_magic_monsters?: FilterRange;
          map_rare_monsters?: FilterRange;
          map_bonus?: FilterRange;
          map_iir?: FilterRange;
          ultimatum_hint?: {
            option?: "Victorious" | "Cowardly" | "Deadly";
          };
        };
      };
      misc_filters?: {
        filters: {
          alternate_art?: FilterBoolean;
          area_level?: FilterRange;
          corrupted?: FilterBoolean;
          gem_level?: FilterRange;
          gem_sockets?: FilterRange;
          identified?: FilterBoolean;
          mirrored?: FilterBoolean;
          sanctified?: FilterBoolean;
          sanctum_gold?: FilterRange;
          stack_size?: FilterRange;
          unidentified_tier?: FilterRange;
          veiled?: FilterBoolean;
          fractured_item?: FilterBoolean;
        };
      };
      trade_filters?: {
        filters: {
          collapse?: FilterBoolean;
          indexed?: { option?: string };
          price?: FilterRange | { option?: string };
        };
      };
    };
  };
  sort: {
    price: "asc";
  };
}

export interface SearchResult {
  id: string;
  result: string[];
  total: number;
  inexact?: boolean;
}

interface TradeModMetadata {
  name: string;
  tier: string;
  level: number;
  magnitudes: Array<{ hash: string; min: string; max: string }>;
}

export type TradeModHashes = [string, number[] | null];

interface TradeDataRichLine {
  name: string;
  values: Array<[string, TradeNumberColors]>;
  displayMode: number;
  type?: TradePropType;
  icon?: string;
}
interface FetchModInfo {
  name?: string;
  tier?: string;
  level?: number;
  magnitudes: Array<{ min: string; max: string }>;
}

interface FetchResultMod {
  description: string;
  hash: string;
  mods?: FetchModInfo[];
}

interface FetchResult {
  id: string;
  item: {
    w: 2;
    h: 3;
    icon: string;
    sockets: Array<{
      group: number;
      type: string;
      // sacred:orange, primal:blue,vivid:yellow, wild:purple
      item?:
        | "rune"
        | "soulcore"
        | "sacredtalisman"
        | "primaltalisman"
        | "vividtalisman"
        | "wildtalisman"
        | "jewel";
    }>;
    fractured?: true;
    name: string;
    typeLine: string;
    baseType: string;
    rarity: ItemRarity;
    frameType?: DisplayFrameType;
    ilvl?: number;
    identified: boolean;
    unidentifiedTier?: number;
    note?: string;
    sanctified?: true;
    duplicated?: true;
    stackSize?: number;
    corrupted?: true;
    doubleCorrupted?: true;
    gemSockets?: string[];
    properties?: TradeDataRichLine[];
    requirements?: TradeDataRichLine[];
    extended?: FetchResultExtended;
    grantedSkills?: TradeDataRichLine[];
    implicitMods?: FetchResultMod[] | string[];
    explicitMods?: FetchResultMod[] | string[];
    craftedMods?: FetchResultMod[] | string[];
    mutatedMods?: FetchResultMod[] | string[];
    enchantMods?: FetchResultMod[] | string[];
    runeMods?: FetchResultMod[] | string[];
    veiledMods?: FetchResultMod[] | string[];
    pseudoMods?: FetchResultMod[] | string[];
    desecratedMods?: FetchResultMod[] | string[];
    fracturedMods?: FetchResultMod[] | string[];
    socketedItems?: FetchResult["item"][];
  };
  listing: {
    indexed: string;
    fee?: number;
    price?: {
      amount: number;
      currency: string;
      type: "~price";
    };
    account: Account;
    in_demand?: boolean;
  };
  gone?: boolean;
}

export interface FetchResultExtended {
  dps?: number;
  pdps?: number;
  edps?: number;
  ar?: number;
  ev?: number;
  es?: number;
  ward?: number;
  dps_aug?: boolean;
  pdps_aug?: boolean;
  edps_aug?: boolean;
  ar_aug?: boolean;
  ev_aug?: boolean;
  es_aug?: boolean;
  ward_aug?: boolean;
  // only has implicit?
  mods?: Record<string, TradeModMetadata[]>;
  hashes?: Record<string, TradeModHashes[]>;
}

export interface DisplayItemLine {
  // text should include colon if required...
  text: string;
  tier?: string;
  value?: string | number;
  color: TradeNumberColors;
}
export enum DisplayFrameType {
  Normal = 0,
  Magic = 1,
  Rare = 2,
  Unique = 3,
  RunicMagic = 12,
  RunicRare = 13,
  RunicUnique = 14,
}

export interface DisplayItem {
  title: string[];
  rarity: ItemRarity;
  frameType?: DisplayFrameType;
  nameBlock?: DisplayItemLine[];
  itemProps?: DisplayItemLine[];
  grantSkill?: DisplayItemLine[];
  enchantMods?: DisplayItemLine[];
  runeMods?: DisplayItemLine[];
  implicitMods?: DisplayItemLine[];
  fracturedMods?: DisplayItemLine[];
  explicitMods?: DisplayItemLine[];
  mutatedMods?: DisplayItemLine[];
  desecratedMods?: DisplayItemLine[];
  pseudoMods?: DisplayItemLine[];
  veiledMods?: DisplayItemLine[];
  extended?: Array<{ text: string; value: number }>;
  itemTags?: DisplayItemLine[];
  sockets: Array<{ group: number; type: string; item?: string }>;
  icon?: {
    url: string;
    w: number;
    h: number;
  };
}

export interface PricingResult {
  id: string;
  itemLevel?: string;
  stackSize?: number;
  corrupted?: boolean;
  quality?: string;
  level?: string;
  gemSockets?: number;
  relativeDate: string;
  priceAmount: number;
  priceCurrency: string;
  priceCurrencyRank?: number;
  normalizedPrice?: string;
  normalizedPriceCurrency?: CoreCurrency;
  isMine: boolean;
  hasNote: boolean;
  isInstantBuyout: boolean;
  accountName: string;
  accountStatus: "offline" | "online" | "afk";
  ign: string;
  displayItem?: DisplayItem;
  inDemand?: boolean;
  gone?: boolean;
}

/**
 * exile-appraiser(2026-12-18,GitHub issue #153):一條詞綴有好幾個交易站 id(多半是局部 / 全域兩個 stat,
 * 例 `# to Armour (Local)` 與 `# to Armour`)時上游各開一個 count 群組;匿名查詢啟用中的 count 群組三組以上
 * 就回 400「Query is too complex」(實測:多 id 三組被拒、兩組可以;兩組多 id + 一組空詞綴 count 也被拒,
 * 換成 not 群組就可以 → 交易站算的是全部啟用中的 count 群組;沒勾的不算)。
 * 達到門檻、而且至少有兩組多 id 群組可併時,把啟用中的多 id 群組併成一組、min = 組數(同 PoE1 #48 的併組);
 * 其他 count 群組(空詞綴等)不動。代價:一件物品同時中同一條的兩個 id 時算兩條,條件比原本寬鬆(總比整個查不到好)。
 */
export const COUNT_GROUP_LIMIT = 3;
export function mergeMultiIdGroups(
  stats: TradeRequest["query"]["stats"],
  groups: TradeRequest["query"]["stats"],
) {
  const live = groups.filter((g) => !g.disabled);
  const counts = stats.filter((g) => g.type === "count" && !g.disabled).length;
  if (counts < COUNT_GROUP_LIMIT || live.length < 2) return;
  for (const g of live) stats.splice(stats.indexOf(g), 1);
  stats.push({
    type: "count",
    value: { min: live.length },
    disabled: false,
    filters: live.flatMap((g) => g.filters),
  });
}

export function createTradeRequest(
  filters: ItemFilters,
  stats: StatFilter[],
  item: ParsedItem,
) {
  if (filters.trade.listingType === "onlineleague") {
    console.error(
      "onlineleague is not supported for trade, you shouldn't ever see this",
    );
    filters.trade.listingType = "securable";
  }

  const body: TradeRequest = {
    query: {
      status: {
        option: filters.trade.listingType,
      },
      stats: [{ type: "and", filters: [] }],
      filters: {},
    },
    sort: {
      price: "asc",
    },
  };
  const { query } = body;

  if (filters.trade.currency) {
    propSet(
      query.filters,
      "trade_filters.filters.price.option",
      filters.trade.currency,
    );
  }

  if (filters.trade.collapseListings === "api") {
    propSet(
      query.filters,
      "trade_filters.filters.collapse.option",
      String(true),
    );
  }

  if (filters.trade.listed) {
    propSet(
      query.filters,
      "trade_filters.filters.indexed.option",
      filters.trade.listed,
    );
  }

  // Search by category not base type?
  const activeSearch =
    filters.searchRelaxed && !filters.searchRelaxed.disabled
      ? filters.searchRelaxed
      : filters.searchExact;

  if (activeSearch.nameTrade) {
    query.name = nameToQuery(activeSearch.nameTrade, filters);
  } else if (activeSearch.name) {
    query.name = nameToQuery(activeSearch.name, filters);
  }

  if (activeSearch.baseTypeTrade) {
    query.type = nameToQuery(activeSearch.baseTypeTrade, filters);
  } else if (activeSearch.baseType) {
    query.type = nameToQuery(activeSearch.baseType, filters);
  }

  // TYPE FILTERS
  if (activeSearch.category) {
    const id = CATEGORY_TO_TRADE_ID.get(activeSearch.category);
    if (id) {
      propSet(query.filters, "type_filters.filters.category.option", id);
    } else {
      throw new Error(`Invalid category: ${activeSearch.category}`);
    }
  }

  if (filters.foil && !filters.foil.disabled) {
    propSet(query.filters, "type_filters.filters.rarity.option", "uniquefoil");
  } else if (filters.rarity) {
    propSet(
      query.filters,
      "type_filters.filters.rarity.option",
      filters.rarity.value,
    );
  }

  if (filters.itemLevel && !filters.itemLevel.disabled) {
    propSet(
      query.filters,
      "type_filters.filters.ilvl.min",
      filters.itemLevel.value,
    );
    if (filters.itemLevel.max) {
      propSet(
        query.filters,
        "type_filters.filters.ilvl.max",
        filters.itemLevel.max,
      );
    }
  }

  if (
    filters.requires &&
    filters.requires.level &&
    !filters.requires.level.disabled
  ) {
    propSet(
      query.filters,
      "req_filters.filters.lvl.max",
      filters.requires.level.value,
    );
  }

  if (filters.quality && !filters.quality.disabled) {
    propSet(
      query.filters,
      "type_filters.filters.quality.min",
      filters.quality.value,
    );
  }

  // EQUIPMENT FILTERS

  if (filters.augmentSockets && !filters.augmentSockets.disabled) {
    propSet(
      query.filters,
      filters.augmentSockets.total
        ? "equipment_filters.filters.total_augment_sockets.min"
        : "equipment_filters.filters.rune_sockets.min",
      filters.augmentSockets.value,
    );
  }

  // REQ FILTERS

  // MAP (WAYSTONE) FILTERS

  if (filters.mapTier && !filters.mapTier.disabled) {
    propSet(
      query.filters,
      "map_filters.filters.map_tier.min",
      filters.mapTier.value,
    );
    propSet(
      query.filters,
      "map_filters.filters.map_tier.max",
      filters.mapTier.value,
    );
  }

  if (filters.ultimatumHint && !filters.ultimatumHint.disabled) {
    propSet(
      query.filters,
      "map_filters.filters.ultimatum_hint.option",
      filters.ultimatumHint.value,
    );
  }

  // MISC FILTERS
  if (filters.gemLevel && !filters.gemLevel.disabled) {
    propSet(
      query.filters,
      "misc_filters.filters.gem_level.min",
      filters.gemLevel.value,
    );
    if (filters.gemLevel.max) {
      propSet(
        query.filters,
        "misc_filters.filters.gem_level.max",
        filters.gemLevel.max,
      );
    }
  }

  if (filters.socketNumber && !filters.socketNumber.disabled) {
    propSet(
      query.filters,
      "misc_filters.filters.gem_sockets.min",
      filters.socketNumber.value,
    );
  }

  if (filters.areaLevel && !filters.areaLevel.disabled) {
    if (filters.awardedAscendancyPoints) {
      // set max, lower has higher value, so exclude worse(higher area level) items
      propSet(
        query.filters,
        "misc_filters.filters.area_level.max",
        filters.areaLevel.value,
      );
    } else {
      propSet(
        query.filters,
        "misc_filters.filters.area_level.min",
        filters.areaLevel.value,
      );
    }
  }

  if (
    filters.awardedAscendancyPoints &&
    !filters.awardedAscendancyPoints.disabled
  ) {
    propSet(
      query.filters,
      "misc_filters.filters.area_level.min",
      areaLevelByAscendancyPoints(
        item.info.refName,
        filters.awardedAscendancyPoints.value,
      ),
    );
  }

  // exile-appraiser(2026-12-24): 「庫存」條件要送出去(比照 PoE1;上游沒送,勾了沒作用)
  if (filters.stackSize && !filters.stackSize.disabled) {
    propSet(
      query.filters,
      "misc_filters.filters.stack_size.min",
      filters.stackSize.value,
    );
  }

  if (filters.unidentified && !filters.unidentified.disabled) {
    propSet(
      query.filters,
      "misc_filters.filters.identified.option",
      String(false),
    );
  }

  if (filters.unidentifiedTier && !filters.unidentifiedTier.disabled) {
    propSet(
      query.filters,
      "misc_filters.filters.unidentified_tier.min",
      filters.unidentifiedTier.value,
    );
  }

  // exile-appraiser: 2026-11-28 使用者裁定(比照 PoE1):按鈕顯示「已汙染」就只查已汙染(上游只在 exact 時送 true,其餘 = 不限)
  if (
    filters.corrupted &&
    (!filters.sanctified || (filters.sanctified && filters.sanctified.disabled))
  ) {
    propSet(
      query.filters,
      "misc_filters.filters.corrupted.option",
      String(filters.corrupted.value),
    );
  }

  const fracturedItem = fracturedItemOption(filters.fractured?.value, stats);
  if (fracturedItem != null) {
    propSet(
      query.filters,
      "misc_filters.filters.fractured_item.option",
      String(fracturedItem),
    );
  }

  if (filters.mirrored) {
    if (filters.mirrored.disabled) {
      propSet(
        query.filters,
        "misc_filters.filters.mirrored.option",
        String(false),
      );
    }
  } else if (
    item.rarity === ItemRarity.Normal ||
    item.rarity === ItemRarity.Magic ||
    item.rarity === ItemRarity.Rare
  ) {
    propSet(
      query.filters,
      "misc_filters.filters.mirrored.option",
      String(false),
    );
  }

  if (
    filters.sanctified ||
    (filters.corrupted?.value === true && !filters.corrupted?.exact)
  ) {
    if (filters.sanctified?.disabled) {
      propSet(
        query.filters,
        "misc_filters.filters.sanctified.option",
        String(false),
      );
    }
  } else if (
    item.rarity === ItemRarity.Normal ||
    item.rarity === ItemRarity.Magic ||
    item.rarity === ItemRarity.Rare
  ) {
    propSet(
      query.filters,
      "misc_filters.filters.sanctified.option",
      String(false),
    );
  }

  // TRADE FILTERS

  // BREAK ==============================================================================================================================================================================================================================================================================================================================================================================================================================================================================================================================================================

  // Meta internal stuff, crafting as empty and setting dps/pdps/edps
  for (const stat of stats) {
    if (stat.tradeId[0] === "item.has_empty_modifier") {
      const TARGET_ID = {
        EMPTY_MODIFIERS: STAT_BY_REF(
          TOTAL_MODS_TEXT.EMPTY_MODIFIERS[stat.option!.value],
        )!.trade.ids[ModifierType.Pseudo][0],
      };
      const emptyRoll = stat.roll!;
      query.stats.push({
        type: "count",
        value: { min: 1, max: 1 },
        disabled: stat.disabled,
        filters: [
          {
            id: TARGET_ID.EMPTY_MODIFIERS,
            value: { ...getMinMax(emptyRoll) },
            disabled: stat.disabled,
          },
        ],
      });
    } else if (
      // https://github.com/SnosMe/awakened-poe-trade/issues/758
      item.category === ItemCategory.Flask &&
      stat.statRef === "#% increased Charge Recovery" &&
      !stats.some((s) => s.statRef === "#% increased effect")
    ) {
      const reducedEffectId = STAT_BY_REF("#% increased effect")!.trade.ids[
        ModifierType.Explicit
      ][0];
      query.stats.push({
        type: "not",
        disabled: stat.disabled,
        filters: [{ id: reducedEffectId, disabled: stat.disabled }],
      });
    }

    if (stat.disabled) continue;

    function applyElementalDamageLogicalFilter() {
      if (stat.tradeId[0] !== "item.elemental_dps") {
        console.error("Elemental damage filter applied to non-elemental dps");
        return;
      }
      const mapIds = (ids: { [type: string]: string[] }) =>
        Object.values(ids)
          .flat()
          .map((id) => ({ id }));
      const fireIds = mapIds(STAT_BY_REF("Adds # to # Fire Damage")!.trade.ids);
      const coldIds = mapIds(STAT_BY_REF("Adds # to # Cold Damage")!.trade.ids);
      const lightningIds = mapIds(
        STAT_BY_REF("Adds # to # Lightning Damage")!.trade.ids,
      );

      const selectedType = stat.option!.value as ItemIsElementalModifier;
      const notGroup: Array<{ id: string }> = [];
      switch (selectedType) {
        case ItemIsElementalModifier.Any:
          break;
        case ItemIsElementalModifier.Fire:
          notGroup.push(...coldIds);
          notGroup.push(...lightningIds);
          break;
        case ItemIsElementalModifier.Cold:
          notGroup.push(...fireIds);
          notGroup.push(...lightningIds);
          break;
        case ItemIsElementalModifier.Lightning:
          notGroup.push(...fireIds);
          notGroup.push(...coldIds);
          break;
      }
      if (notGroup.length) {
        query.stats.push({
          type: "not",
          filters: notGroup,
        });
      }
    }

    const input = stat.roll!;
    switch (stat.tradeId[0] as InternalTradeId) {
      // case 'item.base_percentile':
      //   propSet(
      //     query.filters,
      //     'equipment_filters.filters.base_defence_percentile.min',
      //     typeof input.min === 'number' ? input.min : undefined
      //   )
      //   propSet(
      //     query.filters,
      //     'equipment_filters.filters.base_defence_percentile.max',
      //     typeof input.max === 'number' ? input.max : undefined
      //   )
      //   break
      case "item.armour":
        propSet(
          query.filters,
          "equipment_filters.filters.ar.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.ar.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;
      case "item.evasion_rating":
        propSet(
          query.filters,
          "equipment_filters.filters.ev.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.ev.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;
      case "item.energy_shield":
        propSet(
          query.filters,
          "equipment_filters.filters.es.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.es.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;
      case "item.runic_ward":
        propSet(
          query.filters,
          "equipment_filters.filters.ward.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.ward.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;
      case "item.block":
        propSet(
          query.filters,
          "equipment_filters.filters.block.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.block.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;
      case "item.total_dps":
        propSet(
          query.filters,
          "equipment_filters.filters.dps.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.dps.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;
      case "item.physical_dps":
        propSet(
          query.filters,
          "equipment_filters.filters.pdps.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.pdps.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;
      case "item.elemental_dps":
        propSet(
          query.filters,
          "equipment_filters.filters.edps.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.edps.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        applyElementalDamageLogicalFilter();
        break;
      case "item.crit":
        propSet(
          query.filters,
          "equipment_filters.filters.crit.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.crit.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;
      case "item.aps":
        propSet(
          query.filters,
          "equipment_filters.filters.aps.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.aps.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;
      case "item.spirit":
        propSet(
          query.filters,
          "equipment_filters.filters.spirit.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.spirit.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;
      case "item.reload_time":
        propSet(
          query.filters,
          "equipment_filters.filters.reload_time.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        propSet(
          query.filters,
          "equipment_filters.filters.reload_time.max",
          typeof input.max === "number" ? input.max : undefined,
        );
        break;

      // FIXME: should also 100% include *.max here
      case "item.map_revives":
        propSet(
          query.filters,
          "map_filters.filters.map_revives.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        break;
      case "item.map_pack_size":
        propSet(
          query.filters,
          "map_filters.filters.map_packsize.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        break;
      case "item.map_magic_monsters":
        propSet(
          query.filters,
          "map_filters.filters.map_magic_monsters.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        break;
      case "item.map_rare_monsters":
        propSet(
          query.filters,
          "map_filters.filters.map_rare_monsters.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        break;
      case "item.map_drop_chance":
        propSet(
          query.filters,
          "map_filters.filters.map_bonus.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        break;
      case "item.map_item_rarity":
        propSet(
          query.filters,
          "map_filters.filters.map_iir.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        break;
      case "item.map_gold":
        propSet(
          query.filters,
          "map_filters.filters.map_gold.min",
          typeof input.min === "number" ? input.min : undefined,
        );
        break;
      case "item.duplicates":
        {
          if (item.info.refName !== "Mageblood") {
            throw new Error("Duplicates filter applied to non-mageblood");
          }
          // make a NOT and put all legacies in there
          // then disable ones found on this item
          const bmFilter = buildMageBloodNotFilter(
            stat,
            stats.filter((s) => s.statRef.startsWith("Legacy of")),
            query.stats[0],
          );
          if (bmFilter) {
            query.stats.push(bmFilter);
          }
        }
        break;
    }
  }

  stats = stats.filter((stat) => !INTERNAL_TRADE_IDS.includes(stat.tradeId[0]));
  // exile-appraiser: 2026-10-16 被偽屬性合計吃掉、新列出的原始詞綴列(fromAggregate)未勾選時不送(避免條件數暴增)
  stats = stats.filter((stat) => !((stat.fromAggregate || stat.modCount) && stat.disabled));

  // if (filters.influences) {
  //   for (const influence of filters.influences) {
  //     stats.push({
  //       disabled: influence.disabled,
  //       statRef: undefined!,
  //       text: undefined!,
  //       tag: undefined!,
  //       sources: undefined!,
  //       tradeId: STAT_BY_REF(INFLUENCE_PSEUDO_TEXT[influence.value])!.trade.ids[
  //         ModifierType.Pseudo
  //       ]
  //     })
  //   }
  // }

  const qAnd = query.stats[0];
  const multiIdGroups: TradeRequest["query"]["stats"] = []; // exile-appraiser: #153 併組用
  const zeroNot: ReturnType<typeof outsideRange> = [];
  for (const stat of stats) {
    if (stat.statRef === "Only affects Passives in # Ring") {
      // The ring size is an *option* stat, so the filter carries `option`, not
      // a roll with bounds — reading roll.bounds.max threw and took the whole
      // search down ("Trade site request failed") as soon as the line parsed.
      // The list of sizes lives on the stat itself, so count them there.
      const sizes =
        stat.sources[0]?.stat.stat.matchers
          .map((m) => m.value ?? 0)
          .filter((v) => v > 0) ?? [];
      const metamorphosisCount =
        stat.roll?.bounds?.max ?? Math.max(0, ...sizes);
      const metamorphosisCurrent =
        (stat.roll?.min as number | undefined) ?? stat.option?.value;
      if (!metamorphosisCount || metamorphosisCurrent == null) {
        console.warn(
          "[trade] ring-size stat has neither bounds nor an option, skipping",
          stat.statRef,
        );
        continue;
      }
      const builtTradeFilter = Array.from(
        { length: metamorphosisCount },
        (_, index) => ({
          id: `${stat.tradeId[0]}|${index + 1}`,
          disabled: index + 1 !== metamorphosisCurrent,
        }),
      );
      query.stats.push({
        type: "count",
        value: { min: 1 },
        disabled: stat.disabled,
        filters: builtTradeFilter,
      });
      continue;
    }

    // exile-appraiser(2026-12-11):沒有交易站 id 的篩選列(見 create-stat-filters.ts hasTradeIds)不送
    if (!stat.tradeId.length) continue;
    // exile-appraiser: 骰到 0 的詞綴不顯示 → 範圍包含 0 時改成排除範圍外的(下面合成一個 not 群組)
    if (includesHiddenZero(stat)) {
      zeroNot.push(...outsideRange(stat.tradeId.map((id) => tradeIdToQuery(id, stat))));
    } else if (stat.tradeId.length === 1) {
      qAnd.filters.push(tradeIdToQuery(stat.tradeId[0], stat));
    } else {
      const group = {
        type: "count" as const,
        value: { min: 1 },
        disabled: stat.disabled,
        filters: stat.tradeId.map((id) => tradeIdToQuery(id, stat)),
      };
      multiIdGroups.push(group);
      query.stats.push(group);
    }
  }
  // exile-appraiser: 啟用中的 count 群組三組以上時併掉多 id 群組(GitHub issue #153,見 mergeMultiIdGroups)
  mergeMultiIdGroups(query.stats, multiIdGroups);
  if (zeroNot.length) query.stats.push({ type: "not", disabled: false, filters: zeroNot });

  // exile-appraiser: 2026-10-16 機制選擇(mechanism-toggle.ts):勾選中、模式一般、來源本身是破裂 / 工藝 / 褻瀆的列,
  // 該機制的 ids 合併成一個 not 群組(只排除來源本身的機制;符文 / 一般隨機不排除);已被勾選列直接送出的 id 不放。
  // 取代 v0.3.1 每列一組的工藝排除。
  const mechanismNot = mechanismNotIds(stats, item);
  if (mechanismNot.length) {
    query.stats.push({
      type: "not",
      disabled: false,
      filters: mechanismNot.map((id) => ({ id, disabled: false })),
    });
  }

  if (filters.veiled && !filters.veiled.disabled) {
    propSet(query.filters, "misc_filters.filters.veiled.option", String(true));
    const veiledCount = filters.veiled.veiledCount;

    // HACK: add pseudo stat for veiled count(dont want on my ui though)
    qAnd.filters.push(
      tradeIdToQuery("pseudo.pseudo_number_of_unrevealed_mods", {
        tradeId: ["pseudo.pseudo_number_of_unrevealed_mods"],
        statRef: "# Unrevealed Modifiers",
        text: "Unrevealed Modifiers",
        tag: FilterTag.Pseudo,
        sources: [],
        roll: {
          value: veiledCount,
          min: veiledCount,
          max: undefined,
          default: { min: veiledCount, max: veiledCount },
          dp: false,
          isNegated: false,
        },
        disabled: false,
      }),
    );
  }

  return body;
}

// exile-appraiser: 網路層改動(相對上游):請求經注入的 `ctx.http`(Electron 端走 main process 的代理、
// CLI 端是 Node fetch、測試是錄製檔),host 由 realm 決定,限流與快取每個 realm 各一套。
export function searchUrl(
  ctx: Pick<TradeContext, "realm">,
  leagueId: string,
): string {
  return `${tradeApiBase(ctx.realm, "poe2")}/search/${encodeURIComponent(leagueId)}`;
}

export function fetchUrl(
  ctx: Pick<TradeContext, "realm">,
  resultIds: string[],
  queryId: string,
): string {
  return `${tradeApiBase(ctx.realm, "poe2")}/fetch/${resultIds.join(",")}?query=${queryId}`;
}

export async function requestTradeResultList(
  ctx: TradeContext,
  body: TradeRequest,
  leagueId: string,
): Promise<SearchResult> {
  const { limits: RATE_LIMIT_RULES, cache } = tradeSession(ctx.realm);
  let data = cache.get<SearchResult>([ctx.realm, body, leagueId]);

  if (!data) {
    preventQueueCreation([
      { count: 1, limiters: RATE_LIMIT_RULES.SEARCH },
      { count: 1, limiters: RATE_LIMIT_RULES.FETCH },
    ]);

    await RateLimiter.waitMulti(RATE_LIMIT_RULES.SEARCH);

    const response = await ctx.http(
      searchUrl(ctx, leagueId),
      {
        method: "POST",
        headers: {
          "Accept": "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    adjustRateLimits(RATE_LIMIT_RULES.SEARCH, response.headers, ctx.latencySeconds);

    const _data = (await response.json()) as TradeResponse<SearchResult>;
    if (_data.error) {
      throw new Error(_data.error.message);
    } else {
      // exile-appraiser: GitHub issue #97 —— 沒有 error 也沒有 result 清單時說清楚
      const bad = tradeListError("search", response.status, _data);
      if (bad) throw bad;
      data = _data;
    }

    cache.set<SearchResult>(
      [ctx.realm, body, leagueId],
      data,
      Cache.deriveTtl(...RATE_LIMIT_RULES.SEARCH, ...RATE_LIMIT_RULES.FETCH),
    );
  }

  return data;
}

export async function requestResults(
  ctx: TradeContext,
  queryId: string,
  resultIds: string[],
): Promise<PricingResult[]> {
  const { limits: RATE_LIMIT_RULES, cache } = tradeSession(ctx.realm);
  const opts = { accountName: ctx.accountName };
  const { cachedCurrencyByQuery, xchgRateCurrency } = usePoeninja();
  // Solves cached results showing random incorrect values
  cache.purgeIfDifferentCurrency(xchgRateCurrency.value?.id);

  let data = cache.get<FetchResult[]>([ctx.realm, resultIds]);

  if (!data) {
    await RateLimiter.waitMulti(RATE_LIMIT_RULES.FETCH);

    const response = await ctx.http(fetchUrl(ctx, resultIds, queryId), {
      headers: { Accept: "application/json" },
    });
    adjustRateLimits(RATE_LIMIT_RULES.FETCH, response.headers, ctx.latencySeconds);

    const _data = (await response.json()) as TradeResponse<{
      result: Array<FetchResult | null>;
    }>;
    if (_data.error) {
      throw new Error(_data.error.message);
    } else {
      const bad = tradeListError("fetch", response.status, _data); // exile-appraiser: GitHub issue #97
      if (bad) throw bad;
      data = _data.result.filter((res) => res != null);
    }

    cache.set<FetchResult[]>(
      [ctx.realm, resultIds],
      data,
      Cache.deriveTtl(...RATE_LIMIT_RULES.SEARCH, ...RATE_LIMIT_RULES.FETCH),
    );
  }

  // exile-appraiser(第 19 步):國際服 + 介面語言繁中 → 浮窗詞綴 / 物品名換繁中(display-zh.ts;只換 text,tier 不動)
  // code review 第 B 批:不 await 資料(已載好才翻;第一次背景載入、這次英文)
  const toZh = displayZhFor(ctx.realm);

  return data.map<PricingResult>((result) => {
    let displayItem: DisplayItem | undefined;
    try {
      displayItem = parseFetchResult(result);
      if (displayItem && toZh) displayItem = toZh(displayItem, result.item); // exile-appraiser(第 19 步)
    } catch (e) {
      console.error(e);
    }

    let priceCurrencyRank: PricingResult["priceCurrencyRank"];
    if (
      result.listing.price?.currency &&
      result.listing.price.currency in CONVERT_CURRENCY
    ) {
      result.listing.price.currency =
        CONVERT_CURRENCY[result.listing.price.currency];
      if (result.listing.price.currency[0] === "G") {
        priceCurrencyRank = 2;
      } else if (result.listing.price.currency[0] === "P") {
        priceCurrencyRank = 3;
      }
    }

    const query = getCurrencyDetailsId(
      result.listing.price?.currency ?? "no price",
    );
    const normalizedCurrency = cachedCurrencyByQuery(
      query,
      result.listing.price?.amount ?? 0,
    );
    const normalizedPrice =
      normalizedCurrency !== undefined
        ? displayRounding(normalizedCurrency.min)
        : undefined;
    const normalizedPriceCurrency =
      normalizedCurrency?.currency !== "div"
        ? xchgRateCurrency.value
        : DivCurrency;

    return {
      id: result.id,
      itemLevel:
        result.item.properties?.find((prop) => prop.type === 78)
          ?.values[0][0] ?? String(result.item.ilvl),
      stackSize: result.item.stackSize,
      corrupted: result.item.corrupted,
      quality: result.item.properties?.find((prop) => prop.type === 6)
        ?.values[0][0],
      level: result.item.properties?.find((prop) => prop.type === 5)
        ?.values[0][0],
      gemSockets: result.item.gemSockets?.length
        ? result.item.gemSockets?.length
        : result.item.socketedItems
            ?.filter((s) => s.gemSockets)
            .map((s) => s.gemSockets!)
            // sort in descending order
            .toSorted((a, b) => a!.length - b!.length)[0]?.length,
      relativeDate:
        DateTime.fromISO(result.listing.indexed).toRelative({
          style: "short",
        }) ?? "",
      priceAmount: result.listing.price?.amount ?? 0,
      priceCurrency: result.listing.price?.currency ?? "no price",
      priceCurrencyRank,
      normalizedPrice,
      normalizedPriceCurrency,
      hasNote: result.item.note != null,
      isMine: result.listing.account.name === opts.accountName,
      isInstantBuyout: result.listing.fee != null,
      ign: result.listing.account.lastCharacterName,
      accountName: result.listing.account.name,
      accountStatus: result.listing.account.online
        ? result.listing.account.online.status === "afk"
          ? "afk"
          : "online"
        : "offline",
      displayItem,
      inDemand: result.listing.in_demand,
      gone: result.gone,
    };
  });
}

function getMinMax(roll: StatFilter["roll"]) {
  if (!roll) {
    return { min: undefined, max: undefined };
  }

  const sign = roll.tradeInvert ? -1 : 1;
  const a = typeof roll.min === "number" ? roll.min * sign : undefined;
  const b = typeof roll.max === "number" ? roll.max * sign : undefined;

  return !roll.tradeInvert ? { min: a, max: b } : { min: b, max: a };
}

function tradeIdToQuery(id: string, stat: StatFilter) {
  // NOTE: if there will be too many overrides in the future,
  //       consider moving them to stats.ndjson

  const roll = stat.roll;
  let tradeId = id;
  if (stat.option != null) {
    tradeId += `|${stat.option.value}`;
  }

  // NOTE: poe1 overrides, leaving until any for poe2 are added
  // fixes Corrupted Implicit "Bleeding cannot be inflicted on you"
  // if (id === "implicit.stat_1901158930") {
  //   if (stat.roll?.value === 100) {
  //     roll = undefined; // stat semantic type is flag
  //   }
  //   // fixes "Cannot be Poisoned" from Essence
  // } else if (id === "explicit.stat_3835551335") {
  //   if (stat.roll?.value === 100) {
  //     roll = undefined; // stat semantic type is flag
  //   }
  //   // fixes "Instant Recovery" on Flasks
  // } else if (id.endsWith("stat_1526933524")) {
  //   if (stat.roll?.value === 100) {
  //     roll = undefined; // stat semantic type is flag
  //   }
  //   // fixes Delve "Reservation Efficiency of Skills"
  // } else if (id.endsWith("stat_1269219558")) {
  //   roll = { ...roll!, tradeInvert: !roll!.tradeInvert };
  // }

  return {
    id: tradeId,
    // exile-appraiser: 2026-11-28 沒有數字的反向寫法(不幸 / 厄運)= 同一個 id 的負值(實查交易站 max -1 有物品、min 1 沒有)
    value: !roll && stat.negatedFlag ? { max: -1 } : {
      ...getMinMax(roll),
      // option: stat.option != null ? stat.option.value : undefined,
    },
    disabled: stat.disabled,
  };
}

function nameToQuery(name: string, filters: ItemFilters) {
  if (!filters.discriminator) {
    return name;
  } else {
    return {
      discriminator: filters.discriminator.trade,
      option: name,
    };
  }
}

/**
 * Parse out all the components from a fetch result into something easier to display on the ui
 * @param result fetch result json from the trade site
 * @returns item to display on ui
 */
function parseFetchResult(result: FetchResult): PricingResult["displayItem"] {
  /* Components on the trade site:
  Name block
  ------
  Item props
  ------
  Enchant mods
  ------
  Rune mods
  ------
  Implicit mods
  ------
  Explicit mods (+ fractured + desecrated)
  ------
  item tags
  */

  const title: string[] = [];
  if (result.item.name && result.item.name.length > 0) {
    title.push(result.item.name);
  }
  if (result.item.typeLine) {
    title.push(result.item.typeLine);
  }

  const itemTags = [];

  // Should be exclusive to all other tags(except corrupted)
  if (result.item.identified === false) {
    if (result.item.unidentifiedTier) {
      itemTags.push({
        text: `Unidentified (Tier ${result.item.unidentifiedTier})`,
        color: TradeNumberColors.Unmet,
      });
    } else {
      itemTags.push({
        text: "item.unidentified",
        color: TradeNumberColors.Unmet,
      });
    }
  }

  // remaining _should_ be exclusive
  if (result.item.doubleCorrupted) {
    itemTags.push({
      text: _$.DOUBLE_CORRUPTED,
      color: TradeNumberColors.Unmet,
    });
  } else if (result.item.corrupted) {
    itemTags.push({ text: _$.CORRUPTED, color: TradeNumberColors.Unmet });
  }
  if (result.item.duplicated) {
    itemTags.push({ text: _$.MIRRORED, color: TradeNumberColors.Augmented });
  }
  if (result.item.sanctified) {
    itemTags.push({ text: _$.SANCTIFIED, color: TradeNumberColors.Sanctified });
  }

  const displayItem: PricingResult["displayItem"] = {
    title,
    rarity: result.item.rarity,
    frameType: result.item.frameType,
    nameBlock: buildNameBlock(result.item.extended, result.item.properties),
    itemProps: buildItemProps(result.item.ilvl, result.item.requirements),
    grantSkill: buildGrantSkillBlock(result.item.grantedSkills),
    ...parseMods(result),
    veiledMods: result.item.veiledMods?.map((vm) => {
      const text = typeof vm === "string" ? vm : vm.description;
      return {
        text: text.startsWith("Prefix")
          ? "Unrevealed Prefix"
          : "Unrevealed Suffix",
        color: TradeNumberColors.Desecrated,
      };
    }),
    sockets: result.item.sockets,
    itemTags,
    icon: {
      url: result.item.icon,
      w: result.item.w,
      h: result.item.h,
    },
  };

  return displayItem;
}

function parseMods(result: FetchResult): {
  enchantMods?: DisplayItemLine[] | undefined;
  runeMods?: DisplayItemLine[] | undefined;
  implicitMods?: DisplayItemLine[] | undefined;
  explicitMods?: DisplayItemLine[] | undefined;
  craftedMods?: DisplayItemLine[] | undefined;
  desecratedMods?: DisplayItemLine[] | undefined;
  mutatedMods?: DisplayItemLine[] | undefined;
  fracturedMods?: DisplayItemLine[] | undefined;
  pseudoMods?: DisplayItemLine[] | undefined;
} {
  const modMetadata = result.item.extended?.mods;
  const modHashes = result.item.extended?.hashes;

  return {
    enchantMods: parseModBlock(
      result.item.enchantMods,
      TradeNumberColors.Enchant,
      modMetadata?.enchant,
      modHashes?.enchant,
    ),
    runeMods: parseModBlock(
      result.item.runeMods,
      TradeNumberColors.Enchant,
      modMetadata?.rune,
      modHashes?.rune,
    ),
    implicitMods: parseModBlock(
      result.item.implicitMods,
      undefined,
      modMetadata?.implicit,
      modHashes?.implicit,
    ),
    fracturedMods: parseModBlock(
      result.item.fracturedMods,
      TradeNumberColors.Fractured,
      modMetadata?.fractured,
      modHashes?.fractured,
    ),
    explicitMods: parseModBlock(
      result.item.explicitMods,
      undefined,
      modMetadata?.explicit,
      modHashes?.explicit,
    ),
    craftedMods: parseModBlock(
      result.item.craftedMods,
      undefined,
      modMetadata?.crafted,
      modHashes?.crafted,
    ),
    desecratedMods: parseModBlock(
      result.item.desecratedMods,
      TradeNumberColors.Desecrated,
      modMetadata?.desecrated,
      modHashes?.desecrated,
    ),
    mutatedMods: parseModBlock(
      result.item.mutatedMods,
      TradeNumberColors.Mutated,
      modMetadata?.mutated,
      modHashes?.mutated,
    ),
    pseudoMods: parseModBlock(
      result.item.pseudoMods,
      undefined,
      modMetadata?.pseudo,
      modHashes?.pseudo,
    ),
  };
}

function parseModBlock(
  translated: string[] | FetchResultMod[] | undefined,
  color: TradeNumberColors = TradeNumberColors.Augmented,
  mods?: TradeModMetadata[],
  hashes?: TradeModHashes[],
): DisplayItemLine[] | undefined {
  // separate function, allow doing complex parsing later if needed
  if (!translated) return undefined;
  if (!translated.length) return [];
  if (typeof translated[0] === "string") {
    return (translated as string[]).map((s, index) => {
      const tier = getTier(index, mods, hashes);
      return { text: parseAffixStrings(s), color, tier };
    });
  }
  return (translated as FetchResultMod[]).map((s) => {
    return {
      text: parseAffixStrings(s.description),
      color,
      tier: getTierV2(s.mods),
    };
  });
}

function getTier(
  displayIndex: number,
  mods?: TradeModMetadata[],
  hashes?: TradeModHashes[],
): string | undefined {
  if (!mods?.length) return;

  const hashEntry = hashes?.[displayIndex];
  if (!hashEntry) return;

  const modIndexes = hashEntry[1];
  if (!modIndexes) return;

  return modIndexes
    .map((modIndex) => mods[modIndex]?.tier)
    .filter((tier) => tier != null)
    .join(" + ");
}

function getTierV2(mods: FetchModInfo[] | undefined): string | undefined {
  if (!mods?.length) return;

  return mods.map((mod) => mod.tier).join(" + ");
}

function buildNameBlock(
  extended: FetchResult["item"]["extended"],
  props: FetchResult["item"]["properties"],
): DisplayItem["nameBlock"] {
  const block: Array<{
    text: string;
    value: string | number;
    color: TradeNumberColors;
  }> = [];
  if (!props || !extended) return block;

  // put everything from props in the block, but replace certain ones
  if (props) {
    let hasDamage = false;
    for (const prop of props) {
      const { name, values, type } = prop;
      let text: string | undefined;
      switch (type) {
        // TODO: swap to dps from extended
        case TradePropType.WeaponPhysicalDamage:
          block.push({
            text: "item.physical_dps",
            value: extended.pdps!,
            color: useColor(extended.pdps_aug),
          });
          hasDamage = true;
          continue;
        case TradePropType.WeaponElementalDamage:
          block.push({
            text: "item.elemental_dps",
            value: extended.edps!,
            color: useColor(extended.edps_aug),
          });
          hasDamage = true;
          continue;

        case TradePropType.ArmourReduction:
          block.push({
            text: "item.armour",
            value: extended.ar!,
            color: useColor(extended.ar_aug) || values[0][1],
          });
          continue;
        case TradePropType.ArmourEvasion:
          block.push({
            text: "item.evasion_rating",
            value: extended.ev!,
            color: useColor(extended.ev_aug) || values[0][1],
          });
          continue;
        case TradePropType.ArmourEnergyShield:
          block.push({
            text: "item.energy_shield",
            value: extended.es!,
            color: useColor(extended.es_aug) || values[0][1],
          });
          continue;

        case TradePropType.ArmourWard:
          block.push({
            text: "item.runic_ward",
            value: extended.ward!,
            color: useColor(extended.ward_aug) || values[0][1],
          });
          continue;

        case TradePropType.Quality:
          text = `${parseAffixStrings(name)}: {0}`;
          break;

        case TradePropType.WeaponSpeed:
          text = "item.aps";
          break;
        case TradePropType.WeaponCriticalChance:
          text = "item.crit";
          break;
        case TradePropType.WeaponReloadTime:
          text = "item.reload_time";
          break;
        case TradePropType.ShieldBlock:
          text = "item.block";
          break;
        case TradePropType.Spirit:
          text = "item.spirit";
          break;

        // map stuffs
        case TradePropType.MapTier:
          text = "item.map_tier";
          break;
        case TradePropType.MapPortals:
          text = "item.map_revives";
          break;
        case TradePropType.MapPackSizeBonus:
          text = "item.map_pack_size";
          break;
        case TradePropType.MapMagicMonstersQuantityBonus:
          text = "item.map_magic_monsters";
          break;
        case TradePropType.MapRareMonstersQuantityBonus:
          text = "item.map_rare_monsters";
          break;
        case TradePropType.MapMapItemDropChanceBonus:
          text = "item.map_drop_chance";
          break;
        case TradePropType.MapRarityBonus:
          text = "item.map_item_rarity";
          break;
        case TradePropType.MapGoldQuantityBonus:
          text = "item.map_gold";
          break;
        case TradePropType.MapQuantityBonus:
          // text = "item.map_item_quantity";
          break;
      }

      block.push({
        text: text ?? `${parseAffixStrings(name)} `,
        // if we have a value, there should only be one probably...
        value: values.length ? values[0][0] : "",
        color: values.length ? values[0][1] : TradeNumberColors.White,
      });
    }
    if (hasDamage) {
      const dpsIndex = block.findIndex((line) => line.text.includes("dps"));
      block.splice(dpsIndex, 0, {
        text: "item.total_dps",
        value: extended.dps!,
        color: useColor(extended.dps_aug),
      });
    }

    return block;
  }

  function useColor(use: boolean | undefined) {
    return use ? TradeNumberColors.Augmented : TradeNumberColors.White;
  }
}

function buildItemProps(
  ilvl: number | undefined,
  requirements: TradeDataRichLine[] | undefined,
): DisplayItem["itemProps"] {
  if (!ilvl && !requirements) return;

  const block: Array<{
    text: string;
    value: string | number;
    color: TradeNumberColors;
  }> = [];
  if (ilvl) {
    block.push({
      text: "item.item_level",
      value: ilvl,
      color: TradeNumberColors.White,
    });
  }
  if (requirements && requirements.length) {
    let value = requirements[0].values[0][0];

    if (requirements.length > 1) {
      value = parseAffixStrings(
        `${value}, ${requirements
          .slice(1)
          .map((r) => `${r.values[0][0]} ${r.name}`)
          .join(", ")}`,
      );
    }

    // do i actually care about this?
    block.push({
      // no colon for req
      text: `${parseAffixStrings(requirements[0].name)} `,
      value,
      color: TradeNumberColors.White,
    });
  }
  return block;
}

function buildGrantSkillBlock(
  skills: TradeDataRichLine[] | undefined,
): DisplayItemLine[] {
  if (!skills || skills.length === 0) return [];
  const block: DisplayItemLine[] = [];
  for (const skill of skills) {
    block.push({
      text: `${parseAffixStrings(skill.name)}: `,
      value: parseAffixStrings(skill.values[0][0]),
      color: skill.values[0][1],
    });
  }

  return block;
}

const EASY_LEGACY_DUPLICATE_TO_FILTER = new Map<
  number,
  {
    count: number;
    values: Array<{
      min?: number;
      max?: number;
      option?: number | string;
    }>;
  }
>([
  [3, { count: 1, values: [{ min: 4 }] }],
  [2, { count: 4, values: [{ min: 1 }, { min: 2 }, { min: 3 }] }],
  [1, { count: 7, values: [{ min: 1 }, { min: 2 }, { max: 2 }] }],
]);

function buildFilterWithValue(
  inFilter: StatFilter,
  inRoll:
    | {
        value: number;
        min: number | undefined;
        max: number | undefined;
      }
    | undefined,
) {
  if (!inRoll) {
    return tradeIdToQuery(inFilter.tradeId[0], inFilter);
  }
  const newFilter = {
    ...inFilter,
    roll: {
      ...inRoll,
      dp: false,
      isNegated: false,
      default: { min: inRoll.value, max: inRoll.value },
    },
  };
  return tradeIdToQuery(newFilter.tradeId[0], newFilter);
}

function buildMageBloodNotFilter(
  duplicateStat: StatFilter,
  legacyOfStats: StatFilter[],
  qAnd: {
    filters: Array<{
      id: string;
      value?: {
        min?: number;
        max?: number;
        option?: number | string;
      };
      disabled?: boolean;
    }>;
  },
) {
  const countFilter: {
    type: "and" | "if" | "count" | "not";
    value?: FilterRange;
    filters: Array<{
      id: string;
      value?: {
        min?: number;
        max?: number;
        option?: number | string;
      };
      disabled?: boolean;
    }>;
    disabled?: boolean;
  } = {
    type: "count",
    filters: [],
  };

  // {
  //   type: "not",
  //   filters: [],
  //   disabled: duplicateStat.disabled,
  // };
  // if (!legacyOfStats.length) {
  //   return filter;
  // }
  // const someLegacy = legacyOfStats[0];
  // const tradeId = someLegacy.tradeId[0].split("|")[0];
  // const myLegacies = new Set(legacyOfStats.map((s) => s.text));

  // filter.filters.push(
  //   ...someLegacy.sources[0].stat.stat.matchers.map((m) => ({
  //     id: `${tradeId}|${m.value}`,
  //     disabled: myLegacies.has(m.string),
  //   })),
  // );

  if (!legacyOfStats.length) {
    // No "Legacy of #" line was recognised (e.g. a localisation whose
    // advanced text does not match the dataset). Skip the duplicates
    // filter instead of crashing the whole search on legacyOfStats[0].
    console.warn(
      "[trade] Mageblood: no Legacy stats parsed, skipping duplicates filter",
    );
    return;
  }

  const knownCount = legacyOfStats.filter((s) => !s.disabled).length;
  const dupCount =
    (duplicateStat.roll!.min as number) ?? duplicateStat.roll!.value;
  if (dupCount + knownCount > 4) {
    throw new Error(
      "not valid Mageblood, reduce duplicates or unselect a Legacy",
    );
  }
  // let useMax: number | undefined;

  if (duplicateStat.disabled) {
    // dont do anything and return after adding to main filters,
    // no duplicate calcs since disabled
    qAnd.filters.push(
      ...legacyOfStats.map((s) => buildFilterWithValue(s, undefined)),
    );
    return;
  }

  // KNOWN 1-4, DUP 0
  if (dupCount === 0) {
    // dont do any min stuff
    qAnd.filters.push(
      ...legacyOfStats.map((s) => buildFilterWithValue(s, undefined)),
    );
    return;
  }

  // KNOWN 4 DUP 0, KNOWN 3 DUP 1, KNOWN 2 DUP 2, KNOWN 1 DUP 3
  if (knownCount + dupCount === 4) {
    // "easy cases"
    // KNOWN 1 DUP 3
    if (dupCount === 3) {
      qAnd.filters.push(
        ...legacyOfStats.map((s) =>
          buildFilterWithValue(s, { value: 4, min: 4, max: undefined }),
        ),
      );
      return;
    }
    // KNOWN 4 DUP 0
    if (dupCount === 0) {
      qAnd.filters.push(
        ...legacyOfStats.map((s) =>
          buildFilterWithValue(s, { value: 1, min: 1, max: undefined }),
        ),
      );
      return;
    }

    // slightly harder cases
    // KNOWN 2 DUP 2 or KNOWN 3 DUP 1
    if (dupCount === 2 || dupCount === 1) {
      qAnd.filters.push(
        ...legacyOfStats.map((s) => buildFilterWithValue(s, undefined)),
      );
      const dupFilter = EASY_LEGACY_DUPLICATE_TO_FILTER.get(dupCount)!;
      countFilter.value = {
        min: dupFilter.count,
      };

      countFilter.filters.push(
        ...legacyOfStats
          .map((s) => buildFilterWithValue(s, undefined))
          .flatMap((legFilter) => {
            return dupFilter.values.map((v) => ({
              ...legFilter,
              value: { ...v },
            }));
          }),
      );

      return countFilter;
    }
  }
  // yuk, "hard cases", will be on edge of complexity possibly
  // KNOWN 1 DUP 1, KNOWN 2 DUP 1, KNOWN 1 DUP 2

  // add existing
  qAnd.filters.push(
    ...legacyOfStats.map((s) => buildFilterWithValue(s, undefined)),
  );

  // precursor data
  const someLegacy = legacyOfStats[0];
  const tradeId = someLegacy.tradeId[0].split("|")[0];
  const legacyTradeIds = someLegacy.sources[0].stat.stat.matchers.map(
    (m) => `${tradeId}|${m.value}`,
  );

  countFilter.value = {
    min: 1,
  };
  if (dupCount === 1) {
    countFilter.filters.push(
      ...legacyTradeIds.map((id) => ({
        id,
        value: { min: 2 },
      })),
    );
    return countFilter;
  }
  if (dupCount === 2) {
    countFilter.filters.push(
      ...legacyTradeIds.map((id) => ({
        id,
        value: { min: 1 },
      })),
    );
  }

  return countFilter;
}

// Disable since this is export for tests
// eslint-disable-next-line @typescript-eslint/naming-convention
export const __testExports = {
  parseFetchResult,
};

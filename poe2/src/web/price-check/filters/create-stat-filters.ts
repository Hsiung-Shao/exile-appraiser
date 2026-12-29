import {
  ParsedItem,
  ItemRarity,
  ItemCategory,
  itemIsModifiable,
} from "@/parser";
import {
  ModifierType,
  StatCalculated,
  StatRoll,
  statSourcesTotal,
  translateStatWithRoll,
} from "@/parser/modifiers";
import { percentRoll, percentRollDelta, roundRoll } from "./util";
import {
  FilterTag,
  ItemHasEmptyModifier,
  StatFilter,
  StatFilterRoll,
} from "./interfaces";
import { filterPseudo } from "./pseudo";
import { applyRules as applyAtzoatlRules } from "./pseudo/atzoatl-rules";
import { applyRules as applyMirroredTabletRules } from "./pseudo/reflection-rules";
import { applyRules as applyMissingFracturedRules } from "./pseudo/missing-fractured-rules";
import { filterItemProp, filterBasePercentile } from "./pseudo/item-property";
import { decodeOils, applyAnointmentRules } from "./pseudo/anointments";
import { StatBetter, CLIENT_STRINGS, CATALYST_TYPES } from "@/assets/data";
import { explicitModifierCount } from "./common";
import { getMaxSockets } from "@/parser/Parser";

export interface FiltersCreationContext {
  readonly item: ParsedItem;
  readonly searchInRange: number;
  filters: StatFilter[];
  statsByType: StatCalculated[];
}

export function createExactStatFilters(
  item: ParsedItem,
  statsByType: StatCalculated[],
  opts: { searchStatRange: number; defaultAllSelected: boolean },
): StatFilter[] {
  performance.mark("create-exact-filters-start");
  let searchInRange = Math.min(2, opts.searchStatRange);
  if (item.category === ItemCategory.Tablet) {
    searchInRange = 0;
  }

  if (item.mapBlighted || item.category === ItemCategory.Invitation) return [];
  if (
    item.isUnidentified &&
    item.rarity === ItemRarity.Unique &&
    !item.isSynthesised
  ) {
    // want implicit here

    return statsByType
      .filter((mod) => mod.type === ModifierType.Implicit)
      .filter(hasTradeIds) // exile-appraiser: 見 hasTradeIds
      .map((mod) => calculatedStatToFilter(mod, searchInRange, item))
      .map((filter) => ({
        ...filter,
        disabled: false,
      }));
  }

  const keepByType = [
    ModifierType.Pseudo,
    ModifierType.Fractured,
    ModifierType.Desecrated,
    ModifierType.Crafted,
    ModifierType.Enchant,
    ModifierType.Necropolis,
    ModifierType.Sanctum,
    ModifierType.Skill,
  ];

  if (
    !item.influences.length &&
    !item.isFractured &&
    item.category !== ItemCategory.Tincture
  ) {
    keepByType.push(ModifierType.Implicit);
  }

  if (
    (item.rarity === ItemRarity.Magic ||
      (item.rarity === ItemRarity.Rare &&
        explicitModifierCount(item).total < 5)) &&
    item.category !== ItemCategory.ClusterJewel &&
    item.category !== ItemCategory.Map &&
    item.category !== ItemCategory.HeistContract &&
    item.category !== ItemCategory.HeistBlueprint &&
    item.category !== ItemCategory.Sentinel
  ) {
    keepByType.push(ModifierType.Explicit);
  }

  if (item.category === ItemCategory.Flask) {
    keepByType.push(ModifierType.Crafted);
  }

  const ctx: FiltersCreationContext = {
    item,
    searchInRange,
    filters: [],
    statsByType: statsByType.filter((calc) => keepByType.includes(calc.type)),
  };

  // want to get "uses remaining" pseudo for tablets
  if (item.category === ItemCategory.Tablet) {
    filterPseudo(ctx);
  }
  // filterBasePercentile(ctx);

  ctx.filters.push(
    // exile-appraiser: 見 hasTradeIds
    ...ctx.statsByType
      .filter(hasTradeIds)
      .map((mod) => calculatedStatToFilter(mod, ctx.searchInRange, item)),
  );

  if (item.info.refName === "Chronicle of Atzoatl") {
    applyAtzoatlRules(ctx.filters);
    return ctx.filters;
  }
  if (item.info.refName === "Mirrored Tablet") {
    applyMirroredTabletRules(ctx.filters);
    return ctx.filters;
  }

  for (const filter of ctx.filters) {
    // show all mods for exact
    filter.hidden = undefined;

    // skip these
    if (
      // Should select only fractured explicit
      // exile-appraiser: 2026-12-23 上游另略過碑牌的固定詞綴;使用者要求預設勾選(1.0 神廟碑牌不在「# uses remaining」對照裡,
      // 固定詞綴自己一列;交易站上它的數值 = 剩餘次數,實測與 pseudo 等效)
      ctx.item.isFractured &&
      filter.tag === FilterTag.Explicit
    ) {
      continue;
    }

    if (item.category === ItemCategory.Tablet) {
      filter.disabled = false;
    } else if (filter.tag === FilterTag.Explicit) {
      // exile-appraiser(WP-R):一般複製的褻瀆詞綴推定 Tier 視同遊戲給的 Tier(唯一時 info.tier 已填);
      // 多個候選(tierCandidates)時取最差的那個 —— 全部候選都 ≤ T2 才預設勾選
      filter.disabled = !filter.sources.some((source) => {
        const { tier, tierCandidates } = source.modifier.info;
        const effective =
          tier ?? (tierCandidates?.length ? Math.max(...tierCandidates) : undefined);
        return effective != null && effective <= 2;
      });
    } else if (filter.tag !== FilterTag.Property) {
      filter.disabled = false;
    }

    if (filter.statRef === "# uses remaining") {
      filter.roll!.min = filter.roll!.value;
      filter.roll!.default.min = filter.roll!.value;
      filter.roll!.default.max = filter.roll!.value;
    }
  }

  // fractured but no mods are actually fractured
  // game bug associated with this is fixed, nearly no cost to keeping this though
  if (
    ctx.item.isFractured &&
    !ctx.filters.some((f) => f.tag === FilterTag.Fractured)
  ) {
    const explicitStats = statsByType
      .filter((calc) => calc.type === ModifierType.Explicit)
      .map((mod) => calculatedStatToFilter(mod, ctx.searchInRange, item));
    applyMissingFracturedRules(ctx.filters, explicitStats);
  }

  const hasEmptyModifier = showHasEmptyModifier(ctx);
  if (hasEmptyModifier !== false) {
    const roll = hasEmptyModifier.counts[hasEmptyModifier.empty];
    ctx.filters.push({
      tradeId: ["item.has_empty_modifier"],
      text: "# Empty Modifier",
      statRef: "# Empty Modifier",
      disabled: false,
      tag: FilterTag.Pseudo,
      sources: [],
      option: {
        value: hasEmptyModifier.empty,
      },
      additionalInfo: {
        emptyModifierInfo: hasEmptyModifier.counts,
      },
      roll: {
        value: roll,
        min: roll,
        max: undefined,
        default: { min: roll, max: roll },
        dp: false,
        isNegated: false,
      },
    });
  }

  if (item.category === ItemCategory.ClusterJewel) {
    applyClusterJewelRules(ctx.filters);
  } else if (item.category === ItemCategory.Flask) {
    applyFlaskRules(ctx.filters);
  } else if (
    item.category === ItemCategory.MemoryLine ||
    item.category === ItemCategory.SanctumRelic ||
    item.category === ItemCategory.Charm ||
    item.category === ItemCategory.Relic
  ) {
    enableAllFilters(ctx.filters);
  }

  if (opts.defaultAllSelected) {
    enableAllFilters(ctx.filters);
  }

  return ctx.filters;
}

export function initUiModFilters(
  item: ParsedItem,
  opts: {
    searchStatRange: number;
    defaultAllSelected: boolean;
  },
): StatFilter[] {
  performance.mark("create-ui-filters-start");
  const ctx: FiltersCreationContext = {
    item,
    filters: [],
    searchInRange:
      item.rarity === ItemRarity.Normal ? 100 : opts.searchStatRange,
    statsByType: item.statsByType.map((calc) => {
      if (
        (calc.type === ModifierType.Fractured ||
          calc.type === ModifierType.Desecrated ||
          calc.type === ModifierType.Crafted) &&
        calc.stat.trade.ids[ModifierType.Explicit]
      ) {
        return { ...calc, type: ModifierType.Explicit };
      } else {
        return calc;
      }
    }),
  };

  if (item.info.refName !== "Split Personality") {
    filterItemProp(ctx);
    // TODO: see if there are other options here, don't want to include trade site uniques with random augments
    if (item.rarity !== ItemRarity.Unique || !getMaxSockets(item)) {
      // exile-appraiser: 2026-10-16 被偽屬性合計吃掉的詞綴不再丟掉,另列自己的列(fromAggregate)
      const beforePseudo = ctx.statsByType;
      filterPseudo(ctx);
      pushAggregatedRows(
        ctx,
        beforePseudo.filter((m) => !ctx.statsByType.includes(m)),
      );
    }
    if (item.info.refName === "Emperor's Vigilance") {
      filterBasePercentile(ctx);
    }
  }

  if (itemIsModifiable(item)) {
    ctx.statsByType = ctx.statsByType.filter(
      (mod) =>
        mod.type !== ModifierType.Fractured &&
        mod.type !== ModifierType.Desecrated &&
        mod.type !== ModifierType.Crafted,
    );
    // since sources are merged, need to filter out the explicit ones here and
    const statsWithAllSources = item.statsByType.filter(
      (mod) =>
        mod.type === ModifierType.Fractured ||
        mod.type === ModifierType.Desecrated ||
        mod.type === ModifierType.Crafted,
    );
    const statsFilteredSources = statsWithAllSources.map((mod) => {
      const filteredSources = mod.sources.filter((source) => {
        return source.modifier.info.type === mod.type;
      });
      return {
        ...mod,
        sources: filteredSources,
      };
    });
    // since filtered now, below calcStatToFilter should only include the correct rolls for special ones
    ctx.statsByType.push(...statsFilteredSources);
  }

  if (item.isVeiled) {
    ctx.statsByType = ctx.statsByType.filter(
      (mod) => mod.type !== ModifierType.Veiled,
    );
  }

  ctx.filters.push(
    // exile-appraiser: 見 hasTradeIds
    ...ctx.statsByType
      .filter(hasTradeIds)
      .map((mod) => calculatedStatToFilter(mod, ctx.searchInRange, item)),
  );

  if (item.isVeiled) {
    ctx.filters.forEach((filter) => {
      filter.disabled = true;
    });
  }

  finalFilterTweaks(ctx);

  if (opts.defaultAllSelected) {
    enableAllFilters(ctx.filters.filter((f) => !isUniqueWeaponProp(f, item)));
  }

  return ctx.filters;
}

// exile-appraiser: 2026-10-16 詞綴全部列出(計畫 rustling-shimmying-charm A):被偽屬性合計吃掉的原始詞綴
// 照常產生自己的列,可見、預設不勾、標 fromAggregate(未勾選時不送查詢)。可再製作的物品,
// 破裂 / 褻瀆 / 工藝(沒有 explicit id 的)稍後會由 item.statsByType 推回自己的列,這裡略過避免重複。
function pushAggregatedRows(
  ctx: FiltersCreationContext,
  eaten: StatCalculated[],
) {
  const modifiable = itemIsModifiable(ctx.item);
  for (const calc of eaten) {
    if (
      modifiable &&
      (calc.type === ModifierType.Fractured ||
        calc.type === ModifierType.Desecrated ||
        calc.type === ModifierType.Crafted)
    )
      continue;
    const idType =
      calc.type === ModifierType.AddedAugment
        ? ModifierType.Augment
        : calc.type;
    if (!calc.stat.trade.ids[idType]?.length) continue;
    const filter = calculatedStatToFilter(calc, ctx.searchInRange, ctx.item);
    filter.disabled = true;
    filter.revealed = true;
    filter.fromAggregate = true;
    ctx.filters.push(filter);
  }
}

export function shortRollToFilter(
  roll: StatRoll,
  percent: number,
  item: ParsedItem,
): StatFilterRoll {
  // NOTE: assuming no dp since currently only for ele rolls
  const dp = false;
  const filterBounds = {
    min: percentRoll(roll.min, -0, Math.floor, dp),
    max: percentRoll(roll.max, +0, Math.ceil, dp),
  };
  const filterDefault = {
    min: percentRoll(roll.value, -percent, Math.floor, dp),
    max: percentRoll(roll.value, +percent, Math.ceil, dp),
  };

  filterDefault.min = Math.max(filterDefault.min, filterBounds.min);
  filterDefault.max = Math.min(filterDefault.max, filterBounds.max);

  const filterRoll = {
    value: roundRoll(roll.value, dp),
    min: undefined,
    max: undefined,
    default: filterDefault,
    bounds:
      item.rarity === ItemRarity.Unique && roll.min !== roll.max
        ? filterBounds
        : undefined,
    dp,
    // NOTE: currently only for ele rolls so we know it's not negated
    isNegated: false,
    tradeInvert: false,
  };
  // NOTE: currently only for ele rolls so we know better is 1
  filterFillMinMax(filterRoll, 1);
  return filterRoll;
}

/**
 * exile-appraiser(2026-12-11,PoE2 1.0.0.1):交易站拿掉 id 的詞綴,資料留下空的 id 清單(賽季規則 P4)
 * = 解析認得(不變成未解析)、但不產生篩選列(空 tradeId 組出的查詢是空的 count 群組)。
 * 只擋「該類型的清單存在但是空的」;清單不存在照上游。
 */
function hasTradeIds(mod: StatCalculated): boolean {
  const idType =
    mod.type === ModifierType.AddedAugment ? ModifierType.Augment : mod.type;
  // exile-appraiser(2026-12-12):ids 是 null(只解析的固定技能列:盾牌舉盾、陷阱賦予技能)→ 不產生篩選列(GitHub issue #103)
  if (!mod.stat.trade.ids) return false;
  return mod.stat.trade.ids[idType]?.length !== 0;
}

export function calculatedStatToFilter(
  calc: StatCalculated,
  percent: number,
  item: ParsedItem,
  disabled: boolean = true,
): StatFilter {
  const { stat, sources, type } = calc;
  let filter: StatFilter;

  const roll = statSourcesTotal(
    calc.sources,
    item.info.refName === "Mirrored Tablet" ? "max" : "sum",
  );
  const translation = translateStatWithRoll(calc, roll);

  if (stat.trade.option) {
    filter = {
      tradeId:
        stat.trade.ids[
          type === ModifierType.AddedAugment ? ModifierType.Augment : type
        ],
      statRef: stat.ref,
      text:
        roll?.option === roll?.value
          ? sources[0].stat.translation.string
          : translation.string,
      tag:
        type === ModifierType.Enchant ? FilterTag.Enchant : FilterTag.Variant,
      oils: decodeOils(calc),
      sources,
      option: {
        value: sources[0].contributes!.option!,
      },
      disabled: false,
    };
  }

  filter ??= {
    tradeId:
      stat.trade.ids[
        type === ModifierType.AddedAugment ? ModifierType.Augment : type
      ],
    statRef: stat.ref,
    text: translation.string,
    tag: type as unknown as FilterTag,
    oils: decodeOils(calc),
    sources,
    roll: undefined,
    disabled,
  };
  // exile-appraiser: 2026-11-28 沒有數字的反向寫法:沒有 roll,translateStatWithRoll 會挑到正向那句(使用者回報「不幸」顯示成「幸運」);
  // 解析時對到的那句在 sources 的 translation 裡 → 照它顯示,查詢只查負值
  // 同一條詞綴另有正向寫法才算(「裝備沒有能力值需求」資料只有標 negate 的一句,交易站卻是正值;審查 2026-11-28)。
  // shortcut: 同一個 stat 兩個以上來源時 statSourcesTotal 會給 roll,這裡不生效;遇到實際樣本再處理
  const negated = !roll && sources.length > 0 &&
    sources.every((s) => s.stat.translation.negate && s.stat.translation.value == null &&
      stat.matchers.some((m) => !m.negate && m.value == null && m.string !== s.stat.translation.string));
  if (negated && !filter.option) {
    filter.text = sources[0].stat.translation.string;
    filter.negatedFlag = true;
  }
  // exile-appraiser: 2026-12-23 名稱寫死的寫法沒有對應編號(獵首「偷取迷霧之體時…」同名兩個編號,GitHub issue #179):
  // translateStatWithRoll 會挑到帶 # 的那句 → 照物品上的寫法顯示
  if (!roll && !filter.option && filter.text.includes("#") && sources.length > 0 &&
    !sources[0].stat.translation.string.includes("#")) {
    filter.text = sources[0].stat.translation.string;
  }

  if (type === ModifierType.Implicit) {
    if (sources.some((s) => s.modifier.info.generation === "eldritch")) {
      filter.tag = FilterTag.Eldritch;
    } else if (item.isSynthesised) {
      filter.tag = FilterTag.Synthesised;
    } else if (
      item.info.unique?.base.startsWith("Runemastered") &&
      item.info.unique?.fixedStats
    ) {
      const fixedStats = item.info.unique.fixedStats;
      if (!fixedStats.includes(filter.statRef)) {
        filter.tag = FilterTag.Variant;
      }
    }
  } else if (type === ModifierType.Explicit) {
    if (
      item.rarity === ItemRarity.Unique &&
      sources.some((s) => s.modifier.info.generation === "mutated")
    ) {
      filter.tag = FilterTag.Mutated;
    }

    if (item.info.unique?.fixedStats) {
      const fixedStats = item.info.unique.fixedStats;
      if (!fixedStats.includes(filter.statRef)) {
        filter.tag = FilterTag.Variant;
      }
    } else if (
      sources.some((s) =>
        CLIENT_STRINGS.DELVE_MODS.includes(s.modifier.info.name!),
      )
    ) {
      filter.tag = FilterTag.Delve;
    } else if (
      sources.some((s) =>
        CLIENT_STRINGS.VEILED_MODS.includes(s.modifier.info.name!),
      )
    ) {
      // can't drop from ground, so don't show
      // filter.tag = FilterTag.Unveiled
    } else if (
      sources.some((s) =>
        CLIENT_STRINGS.INCURSION_MODS.includes(s.modifier.info.name!),
      )
    ) {
      filter.tag = FilterTag.Incursion;
    }
  } else if (type === ModifierType.Enchant) {
    if (sources.some((s) => s.modifier.info.generation === "corrupted")) {
      filter.tag = FilterTag.Corrupted;
    }
  }

  if (roll && (!filter.option || roll.option !== roll.value)) {
    // exile-appraiser: 聖物上敵人的傷害 / 速度越低越好(見 RELIC_LOWER_IS_BETTER)
    const better =
      item.category === ItemCategory.Relic &&
      RELIC_LOWER_IS_BETTER.has(stat.ref)
        ? StatBetter.NegativeRoll
        : calc.stat.better;
    // Determine goodness first
    let goodness: number | undefined;
    if (better !== StatBetter.NotComparable) {
      if (roll.min === roll.max) {
        goodness = 1;
      } else {
        goodness = (roll.value - roll.min) / (roll.max - roll.min);
        if (better === StatBetter.NegativeRoll) {
          goodness = 1 - goodness;
        }
      }
    }

    if (
      (item.rarity === ItemRarity.Magic &&
        (item.isUnmodifiable || !itemIsModifiable(item))) ||
      stat.ref === "Has # Charm Slot"
    ) {
      percent = 0;
    } else if (
      item.rarity === ItemRarity.Unique ||
      (item.rarity === ItemRarity.Magic &&
        (item.category === ItemCategory.Jewel ||
          item.category === ItemCategory.Tablet)) ||
      calc.sources.some(
        ({ modifier }) =>
          modifier.info.tier === 1 &&
          modifier.info.type === ModifierType.Fractured,
      )
    ) {
      const perfectRoll =
        (better === StatBetter.PositiveRoll &&
          roll.value >= roll.max) ||
        (better === StatBetter.NegativeRoll &&
          roll.value <= roll.min);
      if (perfectRoll) {
        percent = 0;
      }
    }

    const dp =
      calc.stat.dp ||
      calc.sources.some(
        // exile-appraiser: 不是每個來源都有數值(同 parser/modifiers.ts translateStatWithRoll)
        (s) => s.stat.stat.ref === calc.stat.ref && s.stat.roll?.dp,
      );

    const filterBounds = {
      min: percentRoll(roll.min, -0, Math.floor, dp),
      max: percentRoll(roll.max, +0, Math.ceil, dp),
    };

    const filterDefault =
      better === StatBetter.NotComparable
        ? { min: roll.value, max: roll.value }
        : item.rarity === ItemRarity.Unique
          ? {
              min: percentRollDelta(
                roll.value,
                roll.max - roll.min,
                -percent,
                Math.floor,
                dp,
              ),
              max: percentRollDelta(
                roll.value,
                roll.max - roll.min,
                +percent,
                Math.ceil,
                dp,
              ),
            }
          : {
              min: percentRoll(roll.value, -percent, Math.floor, dp),
              max: percentRoll(roll.value, +percent, Math.ceil, dp),
            };

    filterDefault.min = Math.max(filterDefault.min, filterBounds.min);
    filterDefault.max = Math.min(filterDefault.max, filterBounds.max);

    filter.roll = {
      value: roundRoll(roll.value, dp),
      min: undefined,
      max: undefined,
      default: filterDefault,
      bounds:
        item.rarity === ItemRarity.Unique &&
        roll.min !== roll.max &&
        better !== StatBetter.NotComparable
          ? filterBounds
          : undefined,
      dp,
      isNegated: false,
      tradeInvert: calc.stat.trade.inverted,
      goodness,
    };

    // exile-appraiser: 單一來源、數值沒被「增加 X%」放大過才有「各 # 的數值」;句子的 # 數要對得上(別種寫法只有一個 #)
    const own = sources.length === 1 ? sources[0].stat.roll : undefined;
    const parts = own?.value === roll.value ? own.parts : undefined;
    if (parts && filter.text.split("#").length - 1 === parts.length) {
      filter.roll.parts = parts.map((v) => (translation.negate ? -v : v));
    }

    let usedBetter = better;
    if (
      stat.trade.ids.pseudo?.length === 1 &&
      stat.trade.ids.pseudo[0] === "item.reload_time"
    ) {
      usedBetter = StatBetter.NegativeRoll;
    }

    filterFillMinMax(filter.roll, usedBetter);

    if (translation.negate) {
      filterAdjustmentForNegate(filter.roll);
    }
  }

  hideNotVariableStat(filter, item);

  return filter;
}

// exile-appraiser: 絲克瑪試煉聖物上「減少敵人造成的傷害 / 速度」是好詞綴,交易站存負數 → 預設要送 max(原本送 min,列出減得比較少的)。
// 不改資料的 better:怪物傷害、怪物速度兩條與換界石共用同一列,換界石的預設條件維持不變(GitHub issue #223)
const RELIC_LOWER_IS_BETTER = new Set([
  "#% increased Monster Damage",
  "Bosses deal #% increased Damage",
  "Rare Monsters deal #% increased Damage",
  "Traps deal #% increased Damage",
  "Zarokh, the Temporal deals #% more Damage",
  "Monsters have #% increased Attack, Cast and Movement Speed",
]);

function hideNotVariableStat(filter: StatFilter, item: ParsedItem) {
  if (item.rarity !== ItemRarity.Unique) return;
  if (filter.tag === FilterTag.Implicit && item.category === ItemCategory.Jewel)
    return;
  if (
    (filter.tag !== FilterTag.Implicit &&
      filter.tag !== FilterTag.Explicit &&
      filter.tag !== FilterTag.Pseudo) ||
    (filter.tag === FilterTag.Pseudo &&
      filter.sources.some((s) => s.modifier.info.type === ModifierType.Enchant))
  )
    return;

  if (filter.statRef === "# uses remaining") return;

  if (!filter.roll) {
    filter.hidden = "filters.hide_const_roll";
  } else if (!filter.roll.bounds && item.rarity === ItemRarity.Unique) {
    filter.roll.min = undefined;
    filter.roll.max = undefined;
    filter.hidden = "filters.hide_const_roll";
  }
}

function filterFillMinMax(
  roll: NonNullable<StatFilter["roll"]>,
  better: StatBetter,
) {
  switch (better) {
    case StatBetter.PositiveRoll:
      roll.min = roll.default.min;
      break;
    case StatBetter.NegativeRoll:
      roll.max = roll.default.max;
      break;
    case StatBetter.NotComparable:
      roll.min = roll.default.min;
      roll.max = roll.default.max;
      break;
  }
}

function filterAdjustmentForNegate(roll: NonNullable<StatFilter["roll"]>) {
  roll.tradeInvert = !roll.tradeInvert;
  roll.isNegated = true;
  const swap = JSON.parse(JSON.stringify(roll)) as typeof roll;

  if (swap.bounds && roll.bounds) {
    roll.bounds.min = -1 * swap.bounds.max;
    roll.bounds.max = -1 * swap.bounds.min;
  }

  roll.default.min = -1 * swap.default.max;
  roll.default.max = -1 * swap.default.min;

  roll.value = -1 * swap.value;
  roll.min = typeof swap.max === "number" ? -1 * swap.max : undefined;
  roll.max = typeof swap.min === "number" ? -1 * swap.min : undefined;
}

/** exile-appraiser: 2026-12-29 傳奇的武器數值列(DPS / 攻速 / 暴擊…)只有使用者自己勾,不參與自動勾選 */
const isUniqueWeaponProp = (filter: StatFilter, item: ParsedItem) =>
  item.rarity === ItemRarity.Unique && filter.tag === FilterTag.Property;

export function finalFilterTweaks(ctx: FiltersCreationContext) {
  const { item } = ctx;

  if (
    item.category === ItemCategory.ClusterJewel &&
    item.rarity !== ItemRarity.Unique
  ) {
    applyClusterJewelRules(ctx.filters);
  } else if (item.category === ItemCategory.Flask) {
    applyFlaskRules(ctx.filters);
  }

  if (
    item.rarity === ItemRarity.Unique &&
    item.info.refName !== "Morior Invictus" &&
    item.info.refName !== "Darkness Enthroned"
  ) {
    hideAllAugments(ctx.filters);
  }

  const hasEmptyModifier = showHasEmptyModifier(ctx);
  if (hasEmptyModifier !== false) {
    const roll = hasEmptyModifier.counts[hasEmptyModifier.empty];
    ctx.filters.push({
      tradeId: ["item.has_empty_modifier"],
      text: "# Empty Modifier",
      statRef: "# Empty Modifier",
      disabled: true,
      hidden: "filters.hide_empty_mod",
      tag: FilterTag.Pseudo,
      sources: [],
      option: {
        value: hasEmptyModifier.empty,
      },
      additionalInfo: {
        emptyModifierInfo: hasEmptyModifier.counts,
      },
      roll: {
        value: roll,
        min: roll,
        max: undefined,
        default: { min: roll, max: roll },
        dp: false,
        isNegated: false,
      },
    });
  }

  if (
    item.category === ItemCategory.Amulet ||
    item.category === ItemCategory.Ring
  ) {
    applyAnointmentRules(ctx.filters, ctx.item);
  }

  const possibleCatalyst = item.qualityType
    ? (item.category === ItemCategory.Jewel
        ? CATALYST_TYPES.Refined
        : item.category === ItemCategory.Ring ||
            item.category === ItemCategory.Amulet
          ? CATALYST_TYPES.Normal
          : undefined
      )?.find((c) => c.tags[1] === item.qualityType)
    : undefined;

  for (const filter of ctx.filters) {
    if (
      filter.tag === FilterTag.Fractured ||
      filter.tag === FilterTag.Desecrated ||
      filter.tag === FilterTag.Crafted
    ) {
      const mod = ctx.item.statsByType.find(
        (mod) => mod.stat.ref === filter.statRef,
      )!;
      if (mod.stat.trade.ids[ModifierType.Explicit]) {
        // hide only if fractured or desecrated mod has corresponding explicit variant
        filter.hidden = "filters.hide_for_crafting";
      }
    } else if (filter.tag === FilterTag.Skill && filter.roll) {
      // TODO: enable ilvl for these guys if over 80 i think
      filter.disabled = filter.roll.value < 19;
      if (filter.disabled) {
        filter.hidden = "filters.hide_not_max_level";
      }
    }
    if (ctx.item.category === ItemCategory.Map) {
      if (
        filter.tag !== FilterTag.Property &&
        filter.tag !== FilterTag.Desecrated
      ) {
        filter.disabled = true;
        filter.hidden = "filters.hide_for_map";
      }
    }
    if (ctx.item.category === ItemCategory.Tablet) {
      // never hide uses remaining on tablets, even unique ones
      if (filter.statRef === "# uses remaining") {
        filter.hidden = undefined;
      }
    }
    if (filter.sources.some((s) => s.stat.fromAddedAugment)) {
      filter.editorAdded = filter.sources.find(
        (s) => s.stat.fromAddedAugment,
      )?.stat.fromAddedAugment;
    }
    if (
      filter.sources.some((s) => s.modifier.info.addedIncr) &&
      possibleCatalyst
    ) {
      filter.editorAdded = possibleCatalyst;
    }
  }

  // exile-appraiser: 2026-12-25 上游低等魔法物品的隱藏列「Rarity: Magic」已由稀有度選單取代(GitHub issue #210)

  if (
    item.rarity === ItemRarity.Unique ||
    item.category === ItemCategory.Relic
  ) {
    // exile-appraiser: 2026-10-16 新列出的原始詞綴列(revealed)不計入
    const countVisible = ctx.filters.reduce(
      (cnt, filter) =>
        filter.hidden || filter.revealed || isUniqueWeaponProp(filter, item)
          ? cnt
          : cnt + 1,
      0,
    );
    if (countVisible <= 3) {
      enableAllFilters(
        ctx.filters.filter((f) => !isUniqueWeaponProp(f, item)),
      );
    }
  }
}

function applyClusterJewelRules(filters: StatFilter[]) {
  for (const filter of filters) {
    if (filter.statRef === "# Added Passive Skills are Jewel Sockets") {
      filter.hidden = "filters.hide_const_roll";
      filter.disabled = true;
    }

    // https://www.poewiki.net/wiki/Cluster_Jewel#Optimal_passive_skill_amounts
    if (filter.statRef === "Adds # Passive Skills") {
      filter.disabled = false;

      // 4 is [_, 5]
      if (filter.roll!.value === 4) {
        filter.roll!.max = 5;
        // 5 is [5, 5]
      } else if (filter.roll!.value === 5) {
        filter.roll!.min = filter.roll!.default.min;
        // 3, 6, 10, 11, 12 are [n, _]
      } else if (
        filter.roll!.value === 3 ||
        filter.roll!.value === 6 ||
        filter.roll!.value === 10 ||
        filter.roll!.value === 11 ||
        filter.roll!.value === 12
      ) {
        filter.roll!.min = filter.roll!.default.min;
        filter.roll!.max = undefined;
      }
      // else 2, 8, 9 are [_ , n]
    }
  }
}

function applyFlaskRules(filters: StatFilter[]) {
  const usedEnkindling = filters.find(
    (filter) => filter.statRef === "Gains no Charges during Flask Effect",
  );
  for (const filter of filters) {
    if (filter.tag === FilterTag.Enchant && !usedEnkindling) {
      filter.hidden = "hide_harvest_and_instilling";
      filter.disabled = true;
    }
  }
}

function hideAllAugments(filters: StatFilter[]) {
  for (const filter of filters) {
    if (
      filter.tag === FilterTag.Augment ||
      filter.tag === FilterTag.AddedAugment
    ) {
      // disable all
      filter.disabled = true;

      // don't hide some specific ones
      if (
        filter.statRef ===
        "Destroys all Augment Sockets on the item to create a Jewel Socket"
      ) {
        continue;
      }

      // exile-appraiser: 2026-10-16 詞綴全部列出:符文 / 增幅詞綴不再藏起(原本 hide_const_roll),
      // 改為可見、預設不勾(revealed:preset 自動勾選跳過、不計入可見列數)
      filter.revealed = true;
    }
  }
}

function showHasEmptyModifier(ctx: FiltersCreationContext):
  | {
      empty: ItemHasEmptyModifier;
      counts: Record<ItemHasEmptyModifier, number>;
    }
  | false {
  const { item } = ctx;

  if (!itemIsModifiable(item) || item.category === ItemCategory.Map) {
    return false;
  }

  if (item.rarity !== ItemRarity.Rare && item.rarity !== ItemRarity.Magic) {
    return false;
  }

  const { prefixes, suffixes, total } = explicitModifierCount(item);
  const maxAmount = itemMaxModifiersBySlot(item, ctx.filters);

  if (total !== maxAmount[ItemHasEmptyModifier.Any] && total !== 0) {
    const empty =
      suffixes === maxAmount[ItemHasEmptyModifier.Suffix]
        ? ItemHasEmptyModifier.Prefix
        : prefixes === maxAmount[ItemHasEmptyModifier.Prefix]
          ? ItemHasEmptyModifier.Suffix
          : ItemHasEmptyModifier.Any;

    const counts = {
      [ItemHasEmptyModifier.Any]: maxAmount[ItemHasEmptyModifier.Any] - total,
      [ItemHasEmptyModifier.Prefix]:
        maxAmount[ItemHasEmptyModifier.Prefix] - prefixes,
      [ItemHasEmptyModifier.Suffix]:
        maxAmount[ItemHasEmptyModifier.Suffix] - suffixes,
    };

    return {
      empty,
      counts,
    };
  }

  return false;
}

function enableAllFilters(filters: StatFilter[]) {
  for (const filter of filters) {
    // exile-appraiser: 2026-10-16 新列出的原始詞綴列(revealed)預設不勾
    if (!filter.hidden && !filter.revealed) {
      filter.disabled = false;
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function enableGoodRolledFilters(filters: StatFilter[], abovePct: number) {
  for (const filter of filters) {
    if (filter.hidden || filter.revealed) continue; // exile-appraiser: 2026-10-16 revealed 預設不勾
    if (!filter.roll || filter.roll.goodness == null) {
      filter.disabled = false;
      continue;
    }

    if (filter.roll.goodness >= abovePct) {
      filter.disabled = false;
    }
  }
}

function itemBaseMaxModifiersOfType(
  category: ItemCategory | undefined,
  rarity: ItemRarity | undefined,
) {
  let base;
  switch (rarity) {
    case ItemRarity.Normal:
      base = 0;
      break;
    case ItemRarity.Magic:
      base = 1;
      break;

    default:
      switch (category) {
        case ItemCategory.Jewel:
        case ItemCategory.Tablet:
        case ItemCategory.Relic:
        case ItemCategory.SanctumRelic:
          base = 2;
          break;
        default:
          base = 3;
          break;
      }
      break;
  }
  return base;
}
function itemMaxModifiersBySlot(
  item: ParsedItem,
  statsAndRolls: Array<{ statRef: string; roll?: StatFilterRoll }>,
) {
  const base = itemBaseMaxModifiersOfType(item.category, item.rarity);

  const maxAmount = [2 * base, base, base];
  for (const { statRef, roll } of statsAndRolls) {
    if (statRef === "# Prefix Modifier allowed") {
      maxAmount[ItemHasEmptyModifier.Prefix] += roll?.value ?? 0;
    } else if (statRef === "# Suffix Modifier allowed") {
      maxAmount[ItemHasEmptyModifier.Suffix] += roll?.value ?? 0;
    }
  }

  if (maxAmount[ItemHasEmptyModifier.Prefix] < 0) {
    maxAmount[ItemHasEmptyModifier.Prefix] = 0;
  }
  if (maxAmount[ItemHasEmptyModifier.Suffix] < 0) {
    maxAmount[ItemHasEmptyModifier.Suffix] = 0;
  }

  maxAmount[ItemHasEmptyModifier.Any] =
    maxAmount[ItemHasEmptyModifier.Prefix] +
    maxAmount[ItemHasEmptyModifier.Suffix];

  return maxAmount;
}

// Disable since this is export for tests
// eslint-disable-next-line @typescript-eslint/naming-convention
export const __testExports = {
  itemMaxModifiersBySlot,
};

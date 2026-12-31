import { createFilters } from "./create-item-filters";
import {
  createExactStatFilters,
  initUiModFilters,
} from "./create-stat-filters";
import { sumStatsByModType } from "@/parser/modifiers";
import { ItemCategory, ItemRarity, ParsedItem } from "@/parser";
import type { FilterPreset } from "./interfaces";
import { hasCraftingValue, likelyFinishedItem } from "./common";
import { createUniquePresets, PRESET_UNIQUES } from "./create-unique-filters";
// exile-appraiser: 破裂詞綴預設可見(自寫 fractured-toggle.ts)
import { revealFracturedRows } from "./fractured-toggle";
// exile-appraiser: 2026-10-16 機制選擇只對魔法 / 稀有物品(自寫 mechanism-toggle.ts)
import { markMechanismEligibility } from "./mechanism-toggle";
// exile-appraiser: 2026-12-31 「詞綴數量」條件(自寫 mod-count.ts)
import { modCountFilter } from "./mod-count";

const ROMAN_NUMERALS = ["I", "II", "III", "IV", "V"];

// exile-appraiser: 2026-10-16 包一層:所有 preset 的列依物品標 noMechanism(機制選擇只對魔法 / 稀有)
export function createPresets(
  ...args: Parameters<typeof createPresetsUpstream>
): ReturnType<typeof createPresetsUpstream> {
  const result = createPresetsUpstream(...args);
  for (const p of result.presets) {
    markMechanismEligibility(p.stats, args[0]);
    const count = modCountFilter(args[0]);
    if (count) p.stats.push(count);
  }
  return result;
}

function createPresetsUpstream(
  item: ParsedItem,
  opts: {
    league: string;
    currency: string | undefined;
    listingType:
      | "securable"
      | "any"
      | "online"
      | "available"
      | "onlineleague"
      | undefined;
    collapseListings: "app" | "api";
    activateStockFilter: boolean;
    searchStatRange: number;
    useEn: boolean;
    defaultAllSelected: boolean;
  },
): { presets: FilterPreset[]; active: string } {
  // logbooks aren't real anymore
  if (item.info.refName === "logbook here") {
    return {
      active: ROMAN_NUMERALS[0],
      presets: item.logbookAreaMods!.map<FilterPreset>((area, idx) => ({
        id: ROMAN_NUMERALS[idx],
        filters: createFilters(item, { ...opts, exact: true }),
        stats: createExactStatFilters(item, sumStatsByModType(area), opts),
      })),
    };
  }

  if (
    item.isUnidentified ||
    item.rarity === ItemRarity.Normal ||
    (!item.info.craftable && item.rarity !== ItemRarity.Unique) ||
    ((item.category === ItemCategory.Flask ||
      item.category === ItemCategory.Relic ||
      item.category === ItemCategory.Tincture ||
      item.category === ItemCategory.MemoryLine ||
      item.category === ItemCategory.Invitation ||
      item.category === ItemCategory.HeistContract ||
      item.category === ItemCategory.HeistBlueprint ||
      item.category === ItemCategory.Sentinel ||
      item.category === ItemCategory.Tablet ||
      item.category === ItemCategory.AssassinCoin || // exile-appraiser: 1.0 硬幣
      item.category === ItemCategory.Wombgift) &&
      item.rarity !== ItemRarity.Unique) ||
    (item.category === ItemCategory.Currency && item.trials?.numberOfTrials)
  ) {
    return {
      active: "filters.preset_exact",
      presets: [
        {
          id: "filters.preset_exact",
          filters: createFilters(item, { ...opts, exact: true }),
          stats: createExactStatFilters(item, item.statsByType, opts),
        },
      ],
    };
  }

  if (PRESET_UNIQUES.has(item.info.refName)) {
    return createUniquePresets(item, opts);
  }

  // TODO: pseudo change here
  const pseudoPreset: FilterPreset = {
    id: "filters.preset_pseudo",
    filters: createFilters(item, { ...opts, exact: false }),
    stats: initUiModFilters(item, opts),
  };
  // exile-appraiser: 破裂詞綴每條留一列在可見清單,以一般詞綴呈現(孿生當代表列時改送 explicit id)
  revealFracturedRows(pseudoPreset.stats, item);

  // Apply augments if we should
  // if (
  //   (item.rarity === ItemRarity.Magic || item.rarity === ItemRarity.Rare) &&
  //   pseudoPreset.filters.itemEditorSelection &&
  //   !pseudoPreset.filters.itemEditorSelection.disabled &&
  //   opts.autoFillEmptyAugmentSockets
  // ) {
  //   handleApplyItemEdits(
  //     pseudoPreset.stats,
  //     item,
  //     pseudoPreset.filters.tempAugmentStorage ?? [],
  //     opts.autoFillEmptyAugmentSockets ?? "None",
  //   );
  // }

  if (likelyFinishedItem(item) || !hasCraftingValue(item)) {
    return { active: pseudoPreset.id, presets: [pseudoPreset] };
  }

  const baseItemPreset: FilterPreset = {
    id: "filters.preset_base_item",
    filters: createFilters(item, { ...opts, exact: true }),
    stats: createExactStatFilters(item, item.statsByType, opts),
  };

  return {
    active: pseudoPreset.id,
    presets: [pseudoPreset, baseItemPreset],
  };
}

// exile-appraiser: 自寫(非上游移植)。查價條件「詞綴數量」,邏輯與說明在 core/src/games/mod-count.ts。PoE1 同名檔同規則。
import {
  MOD_COUNT_REFS,
  countAffixes,
  countRoll,
  type ModCountKind,
} from "@exile-appraiser/core/games/mod-count";
import { STAT_BY_REF } from "@/assets/data";
import { ItemRarity, type ParsedItem } from "@/parser";
import { ModifierType } from "@/parser/modifiers";
import { FilterTag, type StatFilter } from "./interfaces";

const RANDOM_TYPES = new Set<string>([
  ModifierType.Explicit,
  ModifierType.Fractured,
  ModifierType.Crafted,
  ModifierType.Desecrated,
  ModifierType.Veiled,
]);

/** 只給已鑑定的魔法 / 稀有物品;數不出條數或交易站沒有這條時不給 */
export function modCountFilter(item: ParsedItem): StatFilter | null {
  if (item.isUnidentified) return null;
  if (item.rarity !== ItemRarity.Magic && item.rarity !== ItemRarity.Rare)
    return null;
  const counts = countAffixes(item.newMods, (i) => RANDOM_TYPES.has(i.type));
  if (!counts) return null;
  const idsOf = (kind: ModCountKind) =>
    STAT_BY_REF(MOD_COUNT_REFS[kind])?.trade.ids[ModifierType.Pseudo] ?? [];
  const ids = { all: idsOf("all"), prefix: idsOf("prefix"), suffix: idsOf("suffix") };
  if (!ids.all.length || !ids.prefix.length || !ids.suffix.length) return null;
  return {
    tradeId: [...ids.all],
    statRef: MOD_COUNT_REFS.all,
    text: MOD_COUNT_REFS.all,
    tag: FilterTag.Pseudo,
    sources: [],
    disabled: true,
    roll: countRoll(counts.all),
    modCount: { kind: "all", counts, ids },
  };
}

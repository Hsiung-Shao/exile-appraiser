import {
  AugmentLineData,
  BaseType,
  ITEM_BY_REF,
  STAT_BY_MATCH_STR,
} from "@/assets/data";
import { ARMOUR, ItemCategory, MARTIAL_WEAPON } from "./meta";
import {
  ModifierType,
  StatCalculated,
  translateStatWithRoll,
} from "./modifiers";
import { replaceHashWithValues } from "./Parser";
import { EditorItem, ParsedItem } from "./ParsedItem";
// exile-appraiser: AppConfig("price-check").savedAugments → hostOptions().savedAugments(見 ./host-options.ts)
import { hostOptions } from "./host-options";

export function selectAugmentEffectByItemCategory(
  category: ItemCategory,
  rune: BaseType["augment"],
): AugmentLineData[] | undefined {
  if (!rune) return;

  return rune.filter((rune) => rune.categories.includes(category));
}

export function buildEditorItems(
  augments: BaseType[],
  category: ItemCategory,
  existing?: true,
): EditorItem[] {
  return augments
    .map((augment) => {
      const effect = selectAugmentEffectByItemCategory(
        category,
        augment.augment,
      );
      if (!effect || !effect.length) return undefined;
      return buildEditorItem(augment, effect, existing);
    })
    .filter((augment) => augment !== undefined);
}

/**
 * exile-appraiser: 2026-12-24。同一個部位的效果共用一份數值,依效果順序取用;沒有 # 的句子也佔一格
 * (「擊中時會造成流血」1、「附加4至8物理傷害」4 8)。
 */
export function augmentEffectValues(
  effects: Array<{ string: string; values: number[] }>,
): number[][] {
  let values: number[] = [];
  return effects.map((e, i) => {
    // 用完了 = 另一組效果剛好數值相同
    if (!values.length || String(e.values) !== String(effects[i - 1]?.values))
      values = [...e.values];
    return values.splice(0, e.string.split("#").length - 1 || 1);
  });
}

/**
 * exile-appraiser: 2026-12-24 取代上游 zipHashAndValues(句子沒有 # 時數值會錯位、不同組數值輸出除錯字串)。
 * 句子照物品上印的那種寫法(負值 =「減少…」),放進插槽後解析得回來。
 */
export function augmentText(stats: AugmentLineData[]): string {
  const values = augmentEffectValues(stats);
  return stats
    .map((s, i) => {
      const own = values[i];
      const found = STAT_BY_MATCH_STR(s.string);
      if (!found || own.length !== 1 || !s.string.includes("#"))
        return replaceHashWithValues(s.string, own);
      const [value] = own;
      const { string, negate } = translateStatWithRoll(
        {
          stat: found.stat,
          type: ModifierType.Augment,
          sources: [{ stat: { stat: found.stat, translation: found.matcher } }],
        } as unknown as StatCalculated,
        { value, min: value, max: value },
      );
      return replaceHashWithValues(string, [negate ? -value : value]);
    })
    .join("\n");
}

function buildEditorItem(
  augment: BaseType,
  stats: AugmentLineData[],
  existing?: true,
): EditorItem {
  return {
    existing,
    name: augment.name,
    refName: augment.refName,
    icon: augment.icon,
    displayString: augmentText(stats),
    stats,
    baseItem: augment,
  };
}

export function getSavedAugments(item: ParsedItem): Array<BaseType | null> {
  if (!item.augmentSockets) return [];
  const lookup = hostOptions().savedAugments;

  let refNames: Array<string | null> = [];
  if (item.category && lookup[item.category]?.length) {
    refNames = lookup[item.category]!;
  } else if (
    item.category &&
    MARTIAL_WEAPON.has(item.category) &&
    lookup.martialWeapon?.length
  ) {
    refNames = lookup.martialWeapon;
  } else if (
    (item.category === ItemCategory.Wand ||
      item.category === ItemCategory.Staff) &&
    lookup.casterWeapon?.length
  ) {
    refNames = lookup.casterWeapon;
  } else if (
    item.category &&
    ARMOUR.has(item.category) &&
    lookup.armour?.length
  ) {
    refNames = lookup.armour;
  } else if (lookup.all?.length) {
    refNames = lookup.all;
  }

  const bases = refNames.map((refName) => {
    if (!refName) return null;
    return ITEM_BY_REF("ITEM", refName)?.at(0) ?? null;
  });

  return bases;
}

// exile-appraiser: 自寫(非上游移植)。2026-10-16 查價面板統一「機制」選擇(計畫 rustling-shimmying-charm B),
// 取代 v0.3.1 的「一般 / 工藝」二選一(crafted-toggle.ts)。元件 FilterModifierMechanism.vue。
// - 每條隨機詞綴列依 stat 在交易站有的分類給選項:一般(explicit)+ 破裂 / 工藝 / 褻瀆 / 增幅(rune)中有 id 的;
//   只有一般時不顯示。pseudo / property 列、來源含固定(implicit)/ 附魔(enchant)等非隨機詞綴的列不給選項。
//   id 一律取自 stat 資料 `trade.ids[ModifierType.X]`(語言無關鍵),不寫死字串。
// - 目前模式由 tradeId 對應(送哪一組 id 就是哪個機制;符文列預設送 rune id = 增幅)。
// - 選非一般 = tradeId 換成該機制 ids、勾選、其他送同一組 ids 的列(機制孿生)取消勾選;
//   選一般 = 換回 explicit(勾選不動)。
// - 查詢(trade/pathofexile-trade.ts `mechanismNotIds`):勾選中、模式一般、來源本身是破裂 / 工藝 / 褻瀆的列,
//   該機制的 ids 合併成一個 not 群組(一般隨機 / 符文來源不排除)。
// - 2026-10-18「不限」(使用者回報:機制開關關著也帶 not,破裂 / 褻瀆在哪條詞綴因物品而異):來源本身是破裂 / 工藝 /
//   褻瀆的列多一個「不限」(送 explicit、不排除)並為預設;「一般」改為使用者選了才排除(`mechanismExclude`)。
// - 只對魔法 / 稀有物品(主對話 2026-10-16 裁定):傳奇 / 普通、換界石 / 碑牌 / 地圖類不給選項。
//   有物品時(元件、查詢)由 item 判斷;create-presets 另在不適用物品的列標 `noMechanism`(PoE1 查詢端沒有 item)。
// PoE1 同名檔同規則(只有破裂 / 工藝)。
import { ItemCategory, ItemRarity, type ParsedItem } from "@/parser";
import { ModifierType } from "@/parser/modifiers";
import { FilterTag, type StatFilter } from "./interfaces";

export type MechanismMode =
  | "any"
  | "normal"
  | "fractured"
  | "crafted"
  | "desecrated"
  | "rune";

/** 一般以外的機制,依顯示順序 */
const MECHANISMS: ReadonlyArray<
  [Exclude<MechanismMode, "any" | "normal">, ModifierType]
> = [
  ["fractured", ModifierType.Fractured],
  ["crafted", ModifierType.Crafted],
  ["desecrated", ModifierType.Desecrated],
  ["rune", ModifierType.Augment],
];

/** 來源類型是這些的列才是「隨機詞綴」(符文 / 增幅照契約也給) */
const RANDOM_SOURCE_TYPES = new Set<string>([
  ModifierType.Explicit,
  ModifierType.Fractured,
  ModifierType.Crafted,
  ModifierType.Desecrated,
  ModifierType.Augment,
  ModifierType.AddedAugment,
]);

/** 不給機制選項的物品類別(換界石 / 碑牌 / 地圖類) */
const EXCLUDED_CATEGORIES = new Set<ItemCategory | undefined>([
  ItemCategory.Map,
  ItemCategory.Waystone,
  ItemCategory.Tablet,
  ItemCategory.MapFragment,
  ItemCategory.AssassinCoin, // 1.0 普洛斯彼羅之幣
]);

/** 這件物品的詞綴能不能選機制:魔法 / 稀有、且不是換界石 / 碑牌 / 地圖類 */
export function itemAllowsMechanism(item: ParsedItem): boolean {
  return (
    (item.rarity === ItemRarity.Magic || item.rarity === ItemRarity.Rare) &&
    !EXCLUDED_CATEGORIES.has(item.category)
  );
}

/** create-presets 收尾:不適用物品的列標 noMechanism(查詢端沒有 item 時也能判斷) */
export function markMechanismEligibility(
  stats: readonly StatFilter[],
  item: ParsedItem,
): void {
  if (itemAllowsMechanism(item)) return;
  for (const f of stats) f.noMechanism = true;
}

/** 「一般」排除只看這幾種來源機制(rune / 增幅永不排除:符文與隨機詞綴可同 stat 並存) */
const EXCLUDABLE: ReadonlyArray<[MechanismMode, ModifierType]> = [
  ["fractured", ModifierType.Fractured],
  ["crafted", ModifierType.Crafted],
  ["desecrated", ModifierType.Desecrated],
];

/** 來源全部是單一可排除機制(破裂 / 工藝 / 褻瀆)時回那個機制 */
function excludableSource(filter: StatFilter): MechanismMode | undefined {
  return EXCLUDABLE.find(([, type]) =>
    filter.sources.every((s) => s.modifier.info.type === type),
  )?.[0];
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** 這條 filter 各機制的 trade ids(含一般);不適用時回 null */
export function mechanismIds(
  filter: StatFilter,
  item?: ParsedItem,
): Map<MechanismMode, string[]> | null {
  if (filter.noMechanism || (item != null && !itemAllowsMechanism(item)))
    return null;
  if (
    filter.tag === FilterTag.Pseudo ||
    filter.tag === FilterTag.Property ||
    !filter.sources.length
  )
    return null;
  if (
    !filter.sources.every((s) =>
      RANDOM_SOURCE_TYPES.has(s.modifier.info.type),
    )
  )
    return null;
  const ids = filter.sources[0].stat.stat.trade.ids;
  const base = ids[ModifierType.Explicit];
  if (!base?.length) return null;
  const out = new Map<MechanismMode, string[]>([["normal", base]]);
  for (const [mode, type] of MECHANISMS) {
    const mIds = ids[type];
    if (mIds?.length) out.set(mode, mIds);
  }
  if (out.size < 2) return null;
  // 「不限」只在「一般」會排除東西時才有差別(來源本身是破裂 / 工藝 / 褻瀆且該機制有 id),放最前面
  const src = excludableSource(filter);
  if (src && out.has(src)) return new Map<MechanismMode, string[]>([["any", base], ...out]);
  if (![...out.values()].some((v) => sameIds(filter.tradeId, v))) return null;
  return out;
}

/** 分段按鈕的選項(依顯示順序);只有一般或不適用時回 [] */
export function mechanismOptions(
  filter: StatFilter,
  item?: ParsedItem,
): MechanismMode[] {
  const ids = mechanismIds(filter, item);
  return ids ? [...ids.keys()] : [];
}

/** 目前選中的機制(由 tradeId 對應;不適用時為一般) */
export function mechanismMode(filter: StatFilter): MechanismMode {
  const ids = mechanismIds(filter);
  if (!ids) return "normal";
  for (const [mode, v] of ids) {
    if (!sameIds(filter.tradeId, v)) continue;
    // 不限 / 一般送同一組 explicit ids,由使用者有沒有選「一般」區分
    if (mode === "any") return filter.mechanismExclude ? "normal" : "any";
    return mode;
  }
  return "normal";
}

/**
 * 這列「原本」的機制(2026-10-16「機制」開關:關著時只有被改過的列顯示按鈕):
 * 列的 tag 本身是某個機制(符文列 = 增幅)就是它;有「不限」的列(併成 explicit 的工藝 / 破裂 / 褻瀆列)為不限;其他為一般。
 */
export function mechanismDefault(filter: StatFilter): MechanismMode {
  const tag =
    filter.tag === FilterTag.AddedAugment ? FilterTag.Augment : filter.tag;
  const opts = mechanismOptions(filter);
  if ((opts as string[]).includes(tag)) return tag as MechanismMode;
  return opts[0] === "any" ? "any" : "normal";
}

/**
 * 機制按鈕要不要畫:「機制」開關開著、模式被改過,或來源本身是破裂的列
 * (2026-11-28 使用者要求比照 PoE1:破裂底找不到「查破裂」的切換)。
 */
export function mechanismVisible(filter: StatFilter, show: boolean): boolean {
  if (filter.hidden != null) return false;
  return (
    show ||
    mechanismMode(filter) !== mechanismDefault(filter) ||
    excludableSource(filter) === "fractured"
  );
}

/**
 * 選一個機制。破裂 / 工藝 / 褻瀆 / 增幅:tradeId 換成該機制 ids、勾選、其他送同一組 ids 的列取消勾選;
 * 一般 / 不限:換回 explicit(勾選狀態不動),一般另標 `mechanismExclude`。不適用或沒有這個選項時什麼都不做。
 */
export function selectMechanism(
  filters: readonly StatFilter[],
  filter: StatFilter,
  mode: MechanismMode,
): void {
  const ids = mechanismIds(filter)?.get(mode);
  if (!ids) return;
  filter.tradeId = [...ids];
  filter.mechanismExclude = mode === "normal" || undefined;
  if (mode === "normal" || mode === "any") return;
  filter.disabled = false;
  for (const other of filters) {
    if (other === filter) continue;
    if (sameIds(other.tradeId, ids)) other.disabled = true;
  }
}

/**
 * 「一般」排除(使用者 2026-10-16 裁定:只排除該列「來源本身」的機制;2026-10-18 起預設「不限」= 不排除,
 * 使用者選「一般」才排除):勾選中、模式一般、
 * 來源全部是單一機制 X(破裂 / 工藝 / 褻瀆)的列,not 只放該列 X 的 ids;一般隨機來源與符文列不排除
 * (not 群組是「整件物品含該 stat id 即排除」,排除隨機 / 符文會誤殺同 stat 並存的正常掛單)。
 * 多列合併、去重;已被勾選列直接送出的 id 不放。回 [] = 不加 not 群組。
 */
export function mechanismNotIds(
  stats: readonly StatFilter[],
  item?: ParsedItem,
): string[] {
  const sent = new Set(
    stats.filter((s) => !s.disabled).flatMap((s) => s.tradeId),
  );
  const out = new Set<string>();
  for (const stat of stats) {
    if (stat.disabled) continue;
    const ids = mechanismIds(stat, item);
    if (!ids || mechanismMode(stat) !== "normal") continue;
    const src = excludableSource(stat);
    const own = src && ids.get(src);
    if (!own) continue;
    for (const id of own) if (!sent.has(id)) out.add(id);
  }
  return [...out];
}

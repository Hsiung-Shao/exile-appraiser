import fnv1a from "@sindresorhus/fnv1a";
import type {
  BaseType,
  DropEntry,
  AugmentDataByAugment,
  AugmentDataByTradeId,
  Stat,
  StatMatcher,
  TranslationDict,
  AugmentGroup,
  CatalystGroup,
} from "./interfaces";
import { loadClientStrings } from "../client-string-loader";
import { useTradeData } from "@/web/background/TradeData";
import { GEM, ItemCategory } from "@/parser/meta";
import { ItemRarity } from "@/parser/ParsedItem";
// exile-appraiser: 資料不再靠 `fetch(import.meta.env.BASE_URL + 'data/…')`,改由呼叫端注入 DataSource
import { source } from "./source";
import type { DataSource } from "@exile-appraiser/core/games/adapter"; // exile-appraiser(code review 第 B 批)
import type { BaseProfiles, DesecrationTiers } from "@/desecration/types"; // exile-appraiser(WP-R)
import type { RuneshapeRecipesFile } from "@/runeshape/match-core"; // exile-appraiser(WP-R2)
export { configureDataSource } from "./source";

export * from "./interfaces";

export let ITEM_DROP: DropEntry[];
export let CLIENT_STRINGS: TranslationDict;
export let CLIENT_STRINGS_REF: TranslationDict;
export let AUGMENT_DATA_BY_AUGMENT: AugmentDataByAugment;
export let AUGMENT_DATA_BY_TRADE_ID: AugmentDataByTradeId;

export const HIGH_VALUE_AUGMENTS_HARDCODED = new Set<string>([]);
export let GROUPED_AUGMENTS: AugmentGroup<BaseType> = {
  Rune: {
    Lesser: [],
    Normal: [],
    Greater: [],
    Perfect: [],
    Other: [],
  },
  Legacy: [],
  SoulCore: {
    Normal: [],
    Special: [],
  },
  Idol: [],
  Other: [],
};
export let CATALYST_TYPES: CatalystGroup<BaseType[]> = {
  Normal: [],
  Refined: [],
};

export let CATALYST_TO_TAG: Record<string, string[]> = {};
export let TAG_TO_CATALYST: Record<string, string> = {};

export let ITEM_BY_TRANSLATED: (
  ns: BaseType["namespace"],
  name: string,
) => BaseType[] | undefined = () => undefined;
export let ITEM_BY_REF: (
  ns: BaseType["namespace"],
  name: string,
) => BaseType[] | undefined = () => undefined;
export let ITEMS_ITERATOR: (
  includes: string,
  andIncludes?: string[],
) => Generator<BaseType> = function* () {};

export let GEM_NS_NAMES: () => Generator<string> = function* () {};
export let UNIQUE_NS_NAMES: () => Generator<string> = function* () {};
export let ITEM_NS_NAMES: () => Generator<string> = function* () {};

export let TRADE_TAG_TO_REF = new Map<string, string>();

// exile-appraiser(WP-R):褻瀆詞綴 Tier 資料(`data/poe2/desecration/`,語言無關;init() 載一次,loadForLang 不重載)
export let DESECRATION_TIERS: DesecrationTiers | undefined;
export let BASE_PROFILES: BaseProfiles | undefined;
// exile-appraiser(WP-R2):符文塑形配方結果(`data/poe2/runeshape/recipes.json`,GGPK expedition2recipes;語言無關,init() 載一次)
export let RUNESHAPE_RECIPES: RuneshapeRecipesFile | undefined;

// exile-appraiser: 去掉名稱標記(括號內沒有 #)與前面的一個空白;與 scripts/make-index-files.mjs stripNameMarkersPoe2 逐字相同
export const stripNameMarkers = (s: string): string =>
  s.replace(/ ?[(（][^)）#]*[)）]/g, "");
/** exile-appraiser: 去掉換行前後與頭尾的空白(資料沿用上游,同一句有的多一個空白;遊戲各版印法也不同,GitHub issue #222);與 scripts/make-index-files.mjs 的同名函式逐字相同 */
export const tidyLines = (s: string): string =>
  s.replace(/[ \t\r]*\n[ \t\r]*/g, "\n").trim();
/** `s` 以 \0 開頭 = 去掉標記後的句子,只比帶標記的進階寫法(索引的 \0 鍵,同 PoE1)。 */
function matcherHas(m: StatMatcher, s: string): boolean {
  if (s[0] !== "\0")
    return m.string === s || m.advanced === s || tidyLines(m.advanced ?? m.string) === s;
  return (
    m.advanced !== undefined &&
    m.advanced !== s.slice(1) &&
    stripNameMarkers(m.advanced) === s.slice(1)
  );
}

// exile-appraiser(2026-12-19,賽季規則 P25):GGPK 全部主動技能的名稱表(`data/poe2/granted-skills.json`;語言無關,init() 載一次)。
// 鍵 = 任一語言的現行或舊名;同名的不同技能會有好幾筆。
export interface GrantedSkill {
  en: string;
  zh: string[];
  ids: string[];
  alias?: string[];
}
export let GRANTED_SKILLS_BY_NAME = new Map<string, GrantedSkill[]>();
// exile-appraiser(2026-12-24,賽季規則 P31):交易站還沒列出、物品資料沒有的傳奇名(`data/poe2/unique-names.json`;語言無關,init() 載一次)。
// 鍵 = 英文或繁中名;值 = 英文名,同一個譯名對到兩個英文名 = null(判不準,不認)。
export let UNLISTED_UNIQUES = new Map<string, string | null>();
// exile-appraiser(2026-12-24):官方通貨交易所買賣得到的物品英文名(`data/poe2/exchange-ids.json`;語言無關,init() 載一次)。
// 這些物品不能標即刻購買 → 符文塑形不拿它們去查市集(`runeshape/trade-lookup.ts`);undefined = 沒讀到檔。
export let CURRENCY_EXCHANGE_ITEMS: ReadonlySet<string> | undefined;

export let STAT_BY_MATCH_STR: (
  name: string,
) => { matcher: StatMatcher; stat: Stat } | undefined = () => undefined;
/**
 * exile-appraiser(code review 第 B 批):目前記憶體裡 items / stats 的語系與來源(`loadForLang` 全部載完才設;
 * 載入中為 undefined)。查價浮窗繁中(`display-zh.ts`)據此重用已載入的那一個語系,只另讀缺的檔。
 */
export let LOADED_DATA: { lang: string; source: DataSource } | undefined;
export let STAT_BY_REF: (name: string) => Stat | undefined = () => undefined;
export let STATS_ITERATOR: (
  includes: string,
  andIncludes?: string[],
) => Generator<Stat> = function* () {};

export let TRADE_ITEM_BY_REF: (
  itemQuery: {
    baseType?: string;
    name?: string;
    rarity?: ItemRarity;
    category?: ItemCategory;
  },
  forceCraftable?: boolean,
) => BaseType[] | undefined = () => undefined;

export let TRADE_STAT_BY_STAT_ID: (tradeId: string) => boolean = () => false;
export let TRADE_STAT_BY_MATCH_STR: (
  name: string,
) => { [type: string]: string[] } | undefined = () => undefined;

function dataBinarySearch(
  data: Uint32Array,
  value: number,
  rowOffset: number,
  rowSize: number,
) {
  let left = 0;
  let right = data.length / rowSize - 1;
  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    const midValue = data[mid * rowSize + rowOffset];
    if (midValue < value) {
      left = mid + 1;
    } else if (midValue > value) {
      right = mid - 1;
    } else {
      return mid;
    }
  }
  return -1;
}

function ndjsonFindLines<T>(ndjson: string) {
  // it's preferable that passed `searchString` has good entropy
  return function* (
    searchString: string,
    andIncludes: string[] = [],
  ): Generator<T> {
    let start = 0;
    while (start !== ndjson.length) {
      const matchPos = ndjson.indexOf(searchString, start);
      if (matchPos === -1) break;
      // works for first line too (-1 + 1 = 0)
      start = ndjson.lastIndexOf("\n", matchPos) + 1;
      const end = ndjson.indexOf("\n", matchPos);
      const jsonLine = ndjson.slice(start, end);
      if (andIncludes.every((str) => jsonLine.includes(str))) {
        yield JSON.parse(jsonLine) as T;
      }
      start = end + 1;
    }
  };
}

function itemNamesFromLines(items: Generator<BaseType>) {
  let cached = "";
  return function* (): Generator<string> {
    if (!cached.length) {
      for (const item of items) {
        cached += item.name + "\n";
      }
    }

    let start = 0;
    while (start !== cached.length) {
      const end = cached.indexOf("\n", start);
      yield cached.slice(start, end);
      start = end + 1;
    }
  };
}

async function loadItems(language: string) {
  // exile-appraiser: fetch → DataSource
  const ndjson = await source().text(`${language}/items.ndjson`);

  const INDEX_WIDTH = 2;
  const indexNames = new Uint32Array(
    await source().binary(`${language}/items-name.index.bin`), // exile-appraiser
  );
  const indexRefNames = new Uint32Array(
    await source().binary(`${language}/items-ref.index.bin`), // exile-appraiser
  );

  function commonFind(index: Uint32Array, prop: "name" | "refName") {
    return function (
      ns: BaseType["namespace"],
      name: string,
    ): BaseType[] | undefined {
      const hash = Number(fnv1a(`${ns}::${name}`, { size: 32 }));
      let pos = dataBinarySearch(index, hash, 0, INDEX_WIDTH);
      if (pos === -1) return undefined;
      // exile-appraiser: 同一個名稱可能有好幾筆索引(繁中同名不同物品:絕望 = Despair / Desperation),
      // 二分搜尋只落到其中一筆 → 往前找到第一筆,收齊同 hash 的每一筆(2026-11-27 同類掃描)
      while (pos > 0 && index[(pos - 1) * INDEX_WIDTH] === hash) pos -= 1;
      const out: BaseType[] = [];
      const seen = new Set<number>();
      for (; pos * INDEX_WIDTH < index.length && index[pos * INDEX_WIDTH] === hash; pos += 1) {
        let start = index[pos * INDEX_WIDTH + 1];
        while (start !== ndjson.length && !seen.has(start)) {
          seen.add(start);
          const end = ndjson.indexOf("\n", start);
          const record = JSON.parse(ndjson.slice(start, end)) as BaseType;
          if (record.namespace === ns && record[prop] === name) {
            out.push(record);
            if (!record.disc && !record.unique) break;
          } else {
            break;
          }
          start = end + 1;
        }
      }
      return out.length ? out : undefined;
    };
  }

  ITEM_BY_TRANSLATED = commonFind(indexNames, "name");
  ITEM_BY_REF = commonFind(indexRefNames, "refName");
  ITEMS_ITERATOR = ndjsonFindLines<BaseType>(ndjson);
  GEM_NS_NAMES = itemNamesFromLines(ITEMS_ITERATOR('": "GEM"'));
  UNIQUE_NS_NAMES = itemNamesFromLines(ITEMS_ITERATOR('": "UNIQUE"'));
  ITEM_NS_NAMES = itemNamesFromLines(ITEMS_ITERATOR('": "ITEM"'));

  TRADE_TAG_TO_REF = new Map<string, string>();
  for (const item of ITEMS_ITERATOR('"tradeTag":')) {
    TRADE_TAG_TO_REF.set(item.tradeTag!, item.refName);
  }
}

async function loadStats(language: string) {
  // exile-appraiser: fetch → DataSource
  const ndjson = await source().text(`${language}/stats.ndjson`);

  const INDEX_WIDTH = 2;
  const indexRef = new Uint32Array(
    await source().binary(`${language}/stats-ref.index.bin`), // exile-appraiser
  );
  const indexMatcher = new Uint32Array(
    await source().binary(`${language}/stats-matcher.index.bin`), // exile-appraiser
  );

  STAT_BY_REF = function (ref: string) {
    let start = dataBinarySearch(
      indexRef,
      Number(fnv1a(ref, { size: 32 })),
      0,
      INDEX_WIDTH,
    );
    if (start === -1) return undefined;
    start = indexRef[start * INDEX_WIDTH + 1];
    const end = ndjson.indexOf("\n", start);
    return JSON.parse(ndjson.slice(start, end));
  };

  STAT_BY_MATCH_STR = function (matchStr: string) {
    let start = dataBinarySearch(
      indexMatcher,
      Number(fnv1a(matchStr, { size: 32 })),
      0,
      INDEX_WIDTH,
    );
    if (start === -1) return undefined;
    start = indexMatcher[start * INDEX_WIDTH + 1];
    const end = ndjson.indexOf("\n", start);
    const stat = JSON.parse(ndjson.slice(start, end)) as Stat;

    const matcher = stat.matchers.find(
      (m) => matcherHas(m, matchStr), // exile-appraiser: 認得索引的 \0 鍵
    );
    if (!matcher) {
      // console.log('fnv1a32 collision')
      return undefined;
    }
    return { stat, matcher };
  };

  STATS_ITERATOR = ndjsonFindLines<Stat>(ndjson);
}

// assertion, to avoid regressions in stats.ndjson
const DELAYED_STAT_VALIDATION = new Set<string>();
export function stat(text: string) {
  DELAYED_STAT_VALIDATION.add(text);
  return text;
}

export async function init(lang: string) {
  CLIENT_STRINGS_REF = await loadClientStrings("en");
  ITEM_DROP = JSON.parse(await source().text("item-drop.json")); // exile-appraiser: fetch → DataSource

  await loadForLang(lang);
  await loadDesecration(); // exile-appraiser(WP-R)
  await loadRuneshapeRecipes(); // exile-appraiser(WP-R2)
  await loadGrantedSkills(); // exile-appraiser(規則 P25)
  await loadUnlistedUniques(); // exile-appraiser(規則 P31)
  await loadCurrencyExchangeItems(); // exile-appraiser(2026-12-24)

  let failed = false;
  const missing = [];

  for (const text of DELAYED_STAT_VALIDATION) {
    if (STAT_BY_REF(text) == null) {
      // throw new Error(`Cannot find stat: ${text}`);
      missing.push(text);
      failed = true;
    }
  }
  if (failed) {
    // throw new Error(
    //   `Cannot find stat${missing.length > 1 ? "s" : ""}: ${missing.join("\n")}`,
    // );
    console.log(
      "Cannot find stat" + (missing.length > 1 ? "s" : "") + missing.join("\n"),
    );
  }
  DELAYED_STAT_VALIDATION.clear();
}

/**
 * exile-appraiser(WP-R):褻瀆 Tier 資料表。缺檔不擋啟動(只是不推定),但一定要大聲記錄 ——
 * 否則症狀會是「一般複製的褻瀆詞綴永遠沒有 Tier」而看不出是資料缺了。
 */
async function loadDesecration() {
  try {
    const [tiers, profiles] = await Promise.all([
      source().text("desecration/tiers.json"),
      source().text("desecration/base_profiles.json"),
    ]);
    DESECRATION_TIERS = JSON.parse(tiers) as DesecrationTiers;
    BASE_PROFILES = JSON.parse(profiles) as BaseProfiles;
  } catch (e) {
    DESECRATION_TIERS = undefined;
    BASE_PROFILES = undefined;
    console.error("[desecration] 褻瀆 Tier 資料載入失敗,一般複製的褻瀆詞綴不會推定 Tier:", e);
  }
}

/**
 * exile-appraiser(WP-R2):符文塑形配方結果(泛稱列:`維里西姆堆`、`[傳奇]胸甲`、`5x 隨機通貨`)。
 * 缺檔不擋啟動(只是這些列變成「?」),但要記錄。
 */
async function loadRuneshapeRecipes() {
  try {
    const file = JSON.parse(await source().text("runeshape/recipes.json")) as RuneshapeRecipesFile;
    if (file.schema !== 1 || !Array.isArray(file.recipes)) throw new Error(`不支援的 schema:${String(file.schema)}`);
    RUNESHAPE_RECIPES = file;
  } catch (e) {
    RUNESHAPE_RECIPES = undefined;
    console.error("[runeshape] 配方結果資料載入失敗,面板上的泛稱列(維里西姆堆、傳奇某部位…)會對不上:", e);
  }
}

/** exile-appraiser(規則 P25):缺檔不擋啟動(只剩 stats.ndjson 逐條列出的賦予技能認得),但要記錄。 */
async function loadGrantedSkills() {
  const byName = new Map<string, GrantedSkill[]>();
  try {
    const file = JSON.parse(await source().text("granted-skills.json")) as { schema: number; skills: GrantedSkill[] };
    if (file.schema !== 1 || !Array.isArray(file.skills)) throw new Error(`不支援的 schema:${String(file.schema)}`);
    for (const skill of file.skills) {
      for (const name of new Set([skill.en, ...skill.zh, ...(skill.alias ?? [])])) {
        const list = byName.get(name);
        if (list) list.push(skill);
        else byName.set(name, [skill]);
      }
    }
  } catch (e) {
    console.error("[skills] 技能名稱表載入失敗,交易站還沒列出的賦予技能會變成未解析:", e);
  }
  GRANTED_SKILLS_BY_NAME = byName;
}

/** exile-appraiser(規則 P31):缺檔不擋啟動(只剩物品資料裡的傳奇認得),但要記錄。 */
async function loadUnlistedUniques() {
  const byName = new Map<string, string | null>();
  try {
    const file = JSON.parse(await source().text("unique-names.json")) as { schema: number; names: Array<{ en: string; zh?: string }> };
    if (file.schema !== 1 || !Array.isArray(file.names)) throw new Error(`不支援的 schema:${String(file.schema)}`);
    for (const { en, zh } of file.names) {
      byName.set(en, en);
      if (zh) byName.set(zh, byName.has(zh) ? null : en);
    }
  } catch (e) {
    console.error("[uniques] 傳奇名稱表載入失敗,交易站還沒列出的傳奇會無法解析:", e);
  }
  UNLISTED_UNIQUES = byName;
}

/** exile-appraiser(2026-12-24):缺檔不擋啟動(符文自動查市集少了「交易所物品不查」的判斷),但要記錄。 */
async function loadCurrencyExchangeItems() {
  try {
    const file = JSON.parse(await source().text("exchange-ids.json")) as { schema: number; ids: Record<string, string[]> };
    if (file.schema !== 1) throw new Error(`不支援的 schema:${String(file.schema)}`);
    CURRENCY_EXCHANGE_ITEMS = new Set(Object.keys(file.ids));
  } catch (e) {
    CURRENCY_EXCHANGE_ITEMS = undefined;
    console.error("[exchange] 通貨交易所物品清單載入失敗,符文自動查市集會多查交易所物品(查不到掛單):", e);
  }
}

export async function loadForLang(lang: string) {
  // exile-appraiser(第 27 步):loadForLang = 載入「客戶端語言」那一套(PRIMARY_DATA);
  // 查價時另一語言的文字由 activateLangData() 換到另一套,之後回到客戶端語言的文字再換回(兩套都快取)。
  PRIMARY_DATA = undefined;
  const fresh = await activateLangData(lang);
  PRIMARY_DATA = LANG_SETS.get(lang);
  if (fresh) await loadTradeData(); // 交易站資料與語系無關:套用快取時不重載
}

// ---- exile-appraiser(第 27 步):查價依物品文字自動判斷語言 —— 每個語系一套資料繫結 ----
//
// 上游一個 process 只放一個語系(上面這些 `export let` 是 parser / filters 透過 ESM live binding 讀的全域)。
// 國際服查價時,剪貼簿文字的語言可能與客戶端語言設定不同(例:設定繁中、遊戲改英文):
// 改成每個語系的繫結各存一套(`LangDataSet`),要用哪一套就整套賦值回去;語系只有 `en` / `cmn-Hant`,
// 所以最多兩套。快取綁定載入它的 DataSource(換 DataSource = 重新載入時丟掉舊的)。
// 語言無關的(ITEM_DROP、CLIENT_STRINGS_REF、褻瀆 / 符文塑形資料、TRADE_* 交易站資料)不在套內。
// `LOADED_DATA` = 目前繫結的那一套;`PRIMARY_DATA` = 客戶端語言那一套(OCR / 符文塑形等背景功能用它,
// 不跟著查價的物品語言換)。

export interface LangDataSet {
  lang: string;
  source: DataSource;
  CLIENT_STRINGS: TranslationDict;
  ITEM_BY_TRANSLATED: typeof ITEM_BY_TRANSLATED;
  ITEM_BY_REF: typeof ITEM_BY_REF;
  ITEMS_ITERATOR: typeof ITEMS_ITERATOR;
  GEM_NS_NAMES: typeof GEM_NS_NAMES;
  UNIQUE_NS_NAMES: typeof UNIQUE_NS_NAMES;
  ITEM_NS_NAMES: typeof ITEM_NS_NAMES;
  TRADE_TAG_TO_REF: typeof TRADE_TAG_TO_REF;
  STAT_BY_MATCH_STR: typeof STAT_BY_MATCH_STR;
  STAT_BY_REF: typeof STAT_BY_REF;
  STATS_ITERATOR: typeof STATS_ITERATOR;
  AUGMENT_DATA_BY_AUGMENT: AugmentDataByAugment;
  AUGMENT_DATA_BY_TRADE_ID: AugmentDataByTradeId;
  GROUPED_AUGMENTS: typeof GROUPED_AUGMENTS;
  CATALYST_TYPES: typeof CATALYST_TYPES;
  CATALYST_TO_TAG: typeof CATALYST_TO_TAG;
  TAG_TO_CATALYST: typeof TAG_TO_CATALYST;
}

const LANG_SETS = new Map<string, LangDataSet>();
/** 客戶端語言(`loadForLang` 載入的那一套;載入中 = undefined)。 */
export let PRIMARY_DATA: LangDataSet | undefined;

function captureLangSet(lang: string, ds: DataSource): LangDataSet {
  return {
    lang,
    source: ds,
    CLIENT_STRINGS,
    ITEM_BY_TRANSLATED,
    ITEM_BY_REF,
    ITEMS_ITERATOR,
    GEM_NS_NAMES,
    UNIQUE_NS_NAMES,
    ITEM_NS_NAMES,
    TRADE_TAG_TO_REF,
    STAT_BY_MATCH_STR,
    STAT_BY_REF,
    STATS_ITERATOR,
    AUGMENT_DATA_BY_AUGMENT,
    AUGMENT_DATA_BY_TRADE_ID,
    GROUPED_AUGMENTS,
    CATALYST_TYPES,
    CATALYST_TO_TAG,
    TAG_TO_CATALYST,
  };
}

function applyLangSet(set: LangDataSet): void {
  CLIENT_STRINGS = set.CLIENT_STRINGS;
  ITEM_BY_TRANSLATED = set.ITEM_BY_TRANSLATED;
  ITEM_BY_REF = set.ITEM_BY_REF;
  ITEMS_ITERATOR = set.ITEMS_ITERATOR;
  GEM_NS_NAMES = set.GEM_NS_NAMES;
  UNIQUE_NS_NAMES = set.UNIQUE_NS_NAMES;
  ITEM_NS_NAMES = set.ITEM_NS_NAMES;
  TRADE_TAG_TO_REF = set.TRADE_TAG_TO_REF;
  STAT_BY_MATCH_STR = set.STAT_BY_MATCH_STR;
  STAT_BY_REF = set.STAT_BY_REF;
  STATS_ITERATOR = set.STATS_ITERATOR;
  AUGMENT_DATA_BY_AUGMENT = set.AUGMENT_DATA_BY_AUGMENT;
  AUGMENT_DATA_BY_TRADE_ID = set.AUGMENT_DATA_BY_TRADE_ID;
  GROUPED_AUGMENTS = set.GROUPED_AUGMENTS;
  CATALYST_TYPES = set.CATALYST_TYPES;
  CATALYST_TO_TAG = set.CATALYST_TO_TAG;
  TAG_TO_CATALYST = set.TAG_TO_CATALYST;
  LOADED_DATA = { lang: set.lang, source: set.source };
}

/**
 * 讓 parser / filters 讀到 `lang` 這一套資料:已快取(同一個 DataSource)→ 整套換回,不讀檔(回 false);
 * 否則照上游 loadForLang 的流程載入並存起來(回 true)。載入失敗 → 換回原本那一套再拋錯(不留半套)。
 * 呼叫端負責序列化(同時只能有一個載入在跑;adapter 的佇列)。
 */
export async function activateLangData(lang: string): Promise<boolean> {
  const ds = source();
  for (const [key, set] of LANG_SETS) if (set.source !== ds) LANG_SETS.delete(key);
  const cached = LANG_SETS.get(lang);
  if (cached) {
    if (LOADED_DATA?.lang !== lang || LOADED_DATA.source !== ds) applyLangSet(cached);
    return false;
  }
  const prev = LOADED_DATA ? LANG_SETS.get(LOADED_DATA.lang) : undefined;
  LOADED_DATA = undefined; // exile-appraiser(code review 第 B 批):載入中不讓別人重用半套資料
  try {
    // ↓ 上游 loadForLang 的本體(loadTradeData 留在 loadForLang)
    CLIENT_STRINGS = await loadClientStrings(lang);
    await loadItems(lang);
    await loadStats(lang);
    LOADED_DATA = { lang, source: ds };
    loadUltraLateItems();
  } catch (e) {
    if (prev) applyLangSet(prev);
    else LOADED_DATA = undefined;
    throw e;
  }
  LANG_SETS.set(lang, captureLangSet(lang, ds));
  return true;
}

/** 某語系的 `client_strings`(語言判斷用;已載入的那幾套直接用記憶體裡的)。 */
export async function clientStringsFor(lang: string): Promise<TranslationDict> {
  const set = LANG_SETS.get(lang);
  if (set && set.source === source()) return set.CLIENT_STRINGS;
  return await loadClientStrings(lang);
}

export function loadUltraLateItems() {
  // Augments
  const a = Array.from(ITEMS_ITERATOR('"craftable": {"category": "SoulCore"}'));
  const b = a.filter((r) => r.augment && r.augment.some((s) => s.tradeId));
  const augmentList = b.map((r) => ({
    ...r,
    augment: r.augment!.filter((s) => s.tradeId),
  }));

  AUGMENT_DATA_BY_AUGMENT = augmentsToLookup(augmentList);

  AUGMENT_DATA_BY_TRADE_ID = augmentsToLookupTradeId(augmentList);

  GROUPED_AUGMENTS = groupAugments(augmentList);

  // Catalysts
  const normalCatalysts = Array.from(ITEMS_ITERATOR('"tags": ["catalyst"'));
  const refinedCatalysts = Array.from(
    ITEMS_ITERATOR('"tags": ["jewel_catalyst"'),
  );

  CATALYST_TYPES = {
    Normal: normalCatalysts,
    Refined: refinedCatalysts,
  };

  CATALYST_TO_TAG = {
    life_catalyst: [CLIENT_STRINGS.LIFE_TAG],
    mana_catalyst: [CLIENT_STRINGS.MANA_TAG],
    defences_catalyst: [
      CLIENT_STRINGS.ARMOUR_TAG,
      CLIENT_STRINGS.EVASION_TAG,
      CLIENT_STRINGS.ENERGY_SHIELD_TAG,
    ],
    physical_catalyst: [CLIENT_STRINGS.PHYSICAL_TAG],
    fire_catalyst: [CLIENT_STRINGS.FIRE_TAG],
    cold_catalyst: [CLIENT_STRINGS.COLD_TAG],
    lightning_catalyst: [CLIENT_STRINGS.LIGHTNING_TAG],
    chaos_catalyst: [CLIENT_STRINGS.CHAOS_TAG],
    attack_catalyst: [CLIENT_STRINGS.ATTACK_TAG],
    caster_catalyst: [CLIENT_STRINGS.CASTER_TAG],
    speed_catalyst: [CLIENT_STRINGS.SPEED_TAG],
    attribute_catalyst: [CLIENT_STRINGS.ATTRIBUTE_TAG],
    minion_catalyst: [CLIENT_STRINGS.MINION_TAG],
  };
  TAG_TO_CATALYST = {
    [CLIENT_STRINGS.LIFE_TAG]: "life_catalyst",
    [CLIENT_STRINGS.MANA_TAG]: "mana_catalyst",
    [CLIENT_STRINGS.ARMOUR_TAG]: "defences_catalyst",
    [CLIENT_STRINGS.EVASION_TAG]: "defences_catalyst",
    [CLIENT_STRINGS.ENERGY_SHIELD_TAG]: "defences_catalyst",
    [CLIENT_STRINGS.PHYSICAL_TAG]: "physical_catalyst",
    [CLIENT_STRINGS.FIRE_TAG]: "fire_catalyst",
    [CLIENT_STRINGS.COLD_TAG]: "cold_catalyst",
    [CLIENT_STRINGS.LIGHTNING_TAG]: "lightning_catalyst",
    [CLIENT_STRINGS.CHAOS_TAG]: "chaos_catalyst",
    [CLIENT_STRINGS.ATTACK_TAG]: "attack_catalyst",
    [CLIENT_STRINGS.CASTER_TAG]: "caster_catalyst",
    [CLIENT_STRINGS.SPEED_TAG]: "speed_catalyst",
    [CLIENT_STRINGS.ATTRIBUTE_TAG]: "attribute_catalyst",
    [CLIENT_STRINGS.MINION_TAG]: "minion_catalyst",
  };
}

function augmentsToLookup(augmentList: BaseType[]): AugmentDataByAugment {
  const augmentDataByAugment: AugmentDataByAugment = {};

  for (const augment of augmentList) {
    if (!augment.augment) continue;
    for (const augmentStat of augment.augment) {
      const { categories, string: text, values, tradeId } = augmentStat;
      if (!tradeId) continue;
      if (!augmentDataByAugment[augment.refName]) {
        augmentDataByAugment[augment.refName] = [];
      }
      augmentDataByAugment[augment.refName]!.push({
        augment: augment.name,
        refName: augment.refName,
        baseStat: text,
        values,
        id: tradeId[0],
        categories,
        icon: augment.icon,
      });
    }
  }

  return augmentDataByAugment;
}

function augmentsToLookupTradeId(
  augmentList: BaseType[],
): AugmentDataByTradeId {
  const augmentDataByAugment: AugmentDataByTradeId = {};

  for (const augment of augmentList) {
    if (!augment.augment) continue;
    for (const augmentStat of augment.augment) {
      const { categories, string: text, values, tradeId } = augmentStat;
      if (!tradeId) continue;
      if (!augmentDataByAugment[tradeId[0]]) {
        augmentDataByAugment[tradeId[0]] = [];
      }
      augmentDataByAugment[tradeId[0]]!.push({
        refName: augment.refName,
        augment: augment.name,
        baseStat: text,
        values,
        id: tradeId[0],
        categories,
        icon: augment.icon,
      });
    }
  }

  return augmentDataByAugment;
}

function groupAugments(augmentList: BaseType[]): AugmentGroup<BaseType> {
  const grouped: AugmentGroup<BaseType> = {
    Rune: {
      Lesser: [],
      Normal: [],
      Greater: [],
      Perfect: [],
      Other: [],
    },
    Legacy: [],
    SoulCore: {
      Normal: [],
      Special: [],
    },
    Idol: [],
    Other: [],
  };

  const normalRunes = new Set(
    augmentList
      .map((a) => a.refName)
      .filter((ref) => {
        if (!ref.includes("Rune")) return false;
        if (
          ref.startsWith("Greater") ||
          ref.startsWith("Perfect") ||
          ref.startsWith("Lesser")
        ) {
          return false;
        }
        const split = ref.split(" ");
        return split.length === 2 && split[1] === "Rune";
      }),
  );

  for (const augment of augmentList) {
    const ref = augment.refName;
    if (ref.includes("Rune")) {
      const split = ref.split(" ");
      const notFirst = split.slice(1).join(" ");
      if (normalRunes.has(notFirst) || normalRunes.has(ref)) {
        if (ref.startsWith("Greater")) {
          grouped.Rune.Greater.push(augment);
        } else if (ref.startsWith("Perfect")) {
          grouped.Rune.Perfect.push(augment);
        } else if (ref.startsWith("Lesser")) {
          grouped.Rune.Lesser.push(augment);
        } else {
          grouped.Rune.Normal.push(augment);
        }
      } else {
        grouped.Rune.Other.push(augment);
      }
    } else if (ref.startsWith("Legacy")) {
      grouped.Legacy.push(augment);
    } else if (ref.includes("Soul Core")) {
      if (ref.startsWith("Soul Core")) {
        grouped.SoulCore.Normal.push(augment);
      } else {
        grouped.SoulCore.Special.push(augment);
      }
    } else if (ref.includes("Thesis")) {
      grouped.SoulCore.Special.push(augment);
    } else if (ref.includes("Idol")) {
      grouped.Idol.push(augment);
    } else {
      grouped.Other.push(augment);
    }
  }

  return grouped;
}

async function loadTradeData() {
  const trade = useTradeData();
  await trade.load(true);
  if (trade.error.value) {
    console.error("Failed to load trade data:", trade.error.value);
    return;
  }

  TRADE_ITEM_BY_REF = function (
    itemQuery: {
      baseType?: string;
      name?: string;
      rarity?: ItemRarity;
      category?: ItemCategory;
    },
    forceCraftable?: boolean,
  ): BaseType[] | undefined {
    trade.expressInterest();

    const items = trade.tradeItemData.value;

    let base: BaseType | undefined;
    const { baseType, name, rarity, category } = itemQuery;

    if (category && GEM.has(category)) {
      if (name && items.has(name)) {
        base = {
          name: name,
          refName: name,
          namespace: "GEM",
          icon: "%NOT_FOUND%",
          tags: [],
          gem: {},
        };
      }
    } else if (rarity === ItemRarity.Unique) {
      if (name && items.has(`${name} ${baseType}`)) {
        base = {
          name: name,
          refName: name,
          namespace: "UNIQUE",
          icon: "%NOT_FOUND%",
          tags: [],
          unique: {
            base: baseType!,
          },
        };
      }
    } else if (!baseType) {
      if (name && items.has(name)) {
        // TODO: currency works without tradeTag, just ninja only, see if that is fine
        const craftable = category
          ? { category }
          : forceCraftable
            ? { category: name as ItemCategory }
            : undefined;

        base = {
          name: name,
          refName: name,
          namespace: "ITEM",
          icon: "%NOT_FOUND%",
          tags: [],
          craftable,
        };
      }
    } else {
      if (items.has(baseType)) {
        base = {
          name: baseType,
          refName: baseType,
          namespace: "ITEM",
          icon: "%NOT_FOUND%",
          tags: [],
          craftable: { category: ItemCategory.Unknown },
        };
      }
    }

    return base ? [base] : undefined;
  };

  TRADE_STAT_BY_STAT_ID = function (tradeId: string) {
    trade.expressInterest();

    return trade.tradeStatDataSet.value.has(tradeId);
  };

  TRADE_STAT_BY_MATCH_STR = function (name: string) {
    trade.expressInterest();

    const statData = trade.tradeStatData.value;

    const stat = statData.get(name);
    if (!stat) return;

    // never going to write to these, just need to satisfy type
    return stat as {
      [x: string]: string[];
    };
  };
}

// Disable since this is export for tests
// eslint-disable-next-line @typescript-eslint/naming-convention
export const __testExports = {
  augmentsToLookup,
};

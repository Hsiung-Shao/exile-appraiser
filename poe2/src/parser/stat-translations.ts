import {
  CLIENT_STRINGS as _$,
  CLIENT_STRINGS_REF as _$REF,
  GRANTED_SKILLS_BY_NAME,
  STAT_BY_REF,
  STAT_BY_MATCH_STR,
  StatBetter,
  tidyLines,
  TRADE_STAT_BY_MATCH_STR,
} from "@/assets/data";
import type { StatMatcher, Stat, BaseType } from "@/assets/data";
import { ModifierType } from "./modifiers";
import { ItemCategory } from "./meta";
import { STAT_VALUE_RE } from "./stat-value-re"; // exile-appraiser(WP-S):regex 字面搬到零依賴模組

// This file is a little messy and scary,
// but that's how stats translations are parsed :-D

const LOCALIZED_PAREN_LEFT = /^\s*(?:\(|（)/;
const LOCALIZED_PAREN_RIGHT = /(?:\)|）)\s*$/;

export interface ParsedStat {
  readonly stat: Stat;
  readonly translation: StatMatcher;
  roll?: {
    unscalable: boolean;
    legacy?: true;
    dp: boolean;
    value: number;
    min: number;
    max: number;
    option?: number;
    /** exile-appraiser: 三個以上數值的詞綴,各 # 自己的數值(只給顯示用;查詢比的是平均 `value`) */
    parts?: number[];
  };
  /** exile-appraiser: 符文詞綴「附加#至#」的下限(roll 只有平均;認插槽裡是哪顆符文時兩端都要對) */
  augmentFrom?: number;
  fromAddedAugment?: BaseType;
}

interface StatString {
  string: string;
  unscalable: boolean;
}

export function* linesToStatStrings(
  lines: string[],
): Generator<StatString, string[], boolean> {
  const notParsedLines: string[] = [];

  let reminderString = false;

  outer: for (let start = 0; start < lines.length; start += 1) {
    if (lines[start].match(LOCALIZED_PAREN_LEFT)) {
      reminderString = true;
    }
    if (reminderString && lines[start].match(LOCALIZED_PAREN_RIGHT)) {
      reminderString = false;
      continue;
    }
    if (reminderString) {
      continue;
    }

    for (let end = start; end < lines.length; end += 1) {
      let str = lines.slice(start, end + 1).join("\n");

      const unscalable = str.endsWith(_$.UNSCALABLE_VALUE);
      if (unscalable) {
        str = str.slice(0, -_$.UNSCALABLE_VALUE.length);
      }

      const isParsed: boolean = yield { string: str, unscalable };
      if (isParsed) {
        start += end - start;
        continue outer;
      }
    }
    notParsedLines.push(lines[start]);
  }
  return notParsedLines.filter((line) => line.length);
}

const PLACEHOLDER_MAP = [
  // 0 # -> max 0 #
  [[]],
  // 1 # -> max 1 #
  [[0], []],
  // 2 # -> max 2 #
  [[0, 1], [0], [1], []],
  // 3 # -> max 2 #
  [[0, 1, 2], [1, 2], [0, 2], [0, 1], [2], [1], [0], []],
  // 4 # -> max 2 #
  [
    [0, 1, 2, 3],
    [1, 2, 3],
    [0, 2, 3],
    [0, 1, 3],
    [0, 1, 2],
    [2, 3],
    [1, 3],
    [1, 2],
    [0, 3],
    [0, 2],
    [0, 1],
    [3],
    [2],
    [1],
    [0],
    [],
  ],
];

/**
 * exile-appraiser(WP-S):數值(含進階格式的 `(lo-hi)`)的 regex,抽成 export 給
 * `desecration/ocr-match.ts` 重用;字面與旗標與原本內嵌的完全相同(`String.replace` 對 /g regex 每次從頭,行為不變)。
 * exile-appraiser(WP-S 兩段式):字面搬到零依賴的 `./stat-value-re`(main process 的面板定位也要 import),這裡 re-export。
 */
export { STAT_VALUE_RE };

function* _statPlaceholderGenerator(stat: string) {
  const matches: Array<{
    roll: number;
    rollStr: string;
    decimal: boolean;
    bounds?: { min: number; max: number };
  }> = [];
  const withPlaceholders = stat
    .replace(/\(\)/gm, "") // when GGG didn't provide advanced desc, like in "Passives in Radius of Wicked Ward() can be Allocated"
    .replace(
      STAT_VALUE_RE, // exile-appraiser(WP-S):原本的 regex 字面,抽成 export
      (_, roll: string, min?: string, max?: string) => {
        if (min != null && max == null) {
          // example: Sextant "# uses remaining", legacy rolls
          max = min;
        }

        const captured: (typeof matches)[number] = {
          roll: Number(roll),
          rollStr: roll,
          decimal:
            roll.includes(".") ||
            min?.includes(".") ||
            max?.includes(".") ||
            false,
          bounds: { min: Number(min), max: Number(max) },
        };
        matches.push(captured);

        if (
          Number.isNaN(captured.bounds!.min) ||
          Number.isNaN(captured.bounds!.max)
        ) {
          captured.bounds = undefined;
          return min != null ? `#(${min}-${max})` : "#";
        } else {
          return "#";
        }
      },
    );

  type Combination = {
    stat: string;
    values: Array<
      Pick<(typeof matches)[number], "roll" | "bounds" | "decimal">
    >;
  };

  /**
   * Every way of keeping some rolls literal and turning the rest into `#`.
   *
   * The sign is ambiguous: it can belong to the value or to the description,
   * and the data is not consistent about it, so each reading gets its own pass.
   *
   *  - "plain"    the sign belongs to the value (the common case).
   *  - "sign-in-template"  the description keeps it as a literal ("Skills have
   *    +# to Limit", 技能上限+#, 每10最大符文保護-#偏斜值). Re-emit it and hand
   *    over the magnitude; a "-" variant carries `negate` in the data, which
   *    puts the sign back on the roll.
   *  - "unsigned-literal"  the description spells the roll out but without its
   *    sign ("+100% of Armour also applies to Lightning Damage" is stored as
   *    "100% of Armour also applies to Lightning Damage").
   *
   * Without the last two passes those lines can never match and silently end
   * up in unknownModifiers.
   */
  type SignMode = "plain" | "sign-in-template" | "unsigned-literal";

  function* combinations(mode: SignMode): Generator<Combination> {
    if (matches.length >= PLACEHOLDER_MAP.length) return;

    for (const replacements of PLACEHOLDER_MAP[matches.length]) {
      let idx = -1;
      const replaced = withPlaceholders.replace(/#/gm, () => {
        idx += 1;
        const { rollStr } = matches[idx];
        if (replacements.includes(idx)) {
          return mode === "unsigned-literal"
            ? rollStr.replace(/^[+-]/, "")
            : rollStr;
        }
        const sign =
          mode === "sign-in-template" ? /^[+-]/.exec(rollStr)?.[0] : null;
        return sign ? `${sign}#` : "#";
      });

      const values = matches.filter((_, idx) => !replacements.includes(idx));
      yield {
        stat: replaced,
        values:
          mode === "sign-in-template"
            ? values.map((m) => ({
                roll: Math.abs(m.roll),
                decimal: m.decimal,
                bounds: m.bounds && {
                  min: Math.abs(m.bounds.min),
                  max: Math.abs(m.bounds.max),
                },
              }))
            : values,
      };
    }
  }

  yield* combinations("plain");

  // fallback to exact stat text, without any placeholders
  // N # -> max 0 #
  yield { stat, values: [] };

  if (matches.some((m) => /^[+-]/.test(m.rollStr))) {
    yield* combinations("sign-in-template");
    yield* combinations("unsigned-literal");
  }

  // Last resort: drop *textual* ranges from advanced descriptions. The
  // Traditional Chinese client prints Mageblood's legacies as
  // "水銀(紫晶-黃玉)之遺" and a jewel's ring size as
  // "只會影響中至大範圍內的天賦（極小-巨大範圍）" — the range names what the mod
  // could have rolled, while the dataset only knows the plain option text.
  // Both half- and full-width brackets appear; digits are excluded so numeric
  // rolls handled above are never touched.
  const withoutTextRanges = stat.replace(
    /[(（][^()（）\d]+-[^()（）\d]+[)）]/g,
    "",
  );
  if (withoutTextRanges !== stat) {
    yield { stat: withoutTextRanges, values: [] };
  }
}

/**
 * exile-appraiser(GitHub issue #151 #178 #215 #216):碑牌實機印的繁中與 GGPK 描述檔、台服交易站都不同,差別只有兩種:
 * 數字兩側多空白(「增加 9(8-12)% 地圖內…」)、「地圖中」與「地圖內」互換。都換成另一種再比,不必逐條補 matcher。
 * 只在其他方法都認不出來時才用,換完仍要逐字對得上。
 */
function* looseChineseForms(s: string): Generator<string> {
  const tight = s
    .replace(/(?<=[\u3400-\u9fff]) +(?=[+-]?\d)/g, "")
    .replace(/(?<=[\d)%]) +(?=[\u3400-\u9fff])/g, "");
  if (tight !== s) yield tight;
  const swapped = tight.replace(/地圖([中內])/g, (_, c) =>
    c === "中" ? "地圖內" : "地圖中",
  );
  if (swapped !== tight) yield swapped;
  // 遊戲把「減少#%X」印成「X減少#%」(GitHub issue #225 祭祀碑牌):數值搬回句首再比
  for (const s of new Set([tight, swapped])) {
    const tail = /^([^\n]+?)((?:增加|減少)[+-]?[\d.]+(?:\([^()]*\))?%)$/.exec(s);
    if (tail) yield tail[2] + tail[1];
    // 「增加15%機率」=「增加有15%機率」(#231 深淵碑牌)、「的守護」=「的保護」(#229 發光蟲群)
    const word = s
      .replace(/(增加|減少)(?=[+-]?\d[^\n%]*%機率)/g, "$1有")
      .replace(/的守護/g, "的保護");
    if (word !== s) yield word;
    // 「5%機率從…」=「有5%機率從…」(#267 神廟碑牌)
    if (/^[+-]?[\d.]+(?:\([^()]*\))?%機率/.test(s)) yield "有" + s;
  }
}

export function tryParseTranslation(
  stat: StatString,
  modType: ModifierType,
  itemCategory: ItemCategory | undefined,
): ParsedStat | undefined {
  const found = parseTranslation(stat, modType, itemCategory);
  if (found) return found;
  // exile-appraiser: 物品文字換行前後或頭尾多了空白 → 去掉再比(GitHub issue #222)
  const tidy = tidyLines(stat.string);
  if (tidy !== stat.string) {
    const spaced = parseTranslation({ ...stat, string: tidy }, modType, itemCategory);
    if (spaced) return spaced;
  }
  for (const string of looseChineseForms(tidy)) {
    const loose = parseTranslation({ ...stat, string }, modType, itemCategory);
    if (loose) return loose;
  }
}

function parseTranslation(
  stat: StatString,
  modType: ModifierType,
  itemCategory: ItemCategory | undefined,
): ParsedStat | undefined {
  let backupParsedStat: ParsedStat | undefined;
  let backupParsedCombination;

  for (const combination of _statPlaceholderGenerator(stat.string)) {
    const found = findAndResolveTranslation({
      matchStr: combination.stat,
      modType: modType,
      itemCategory: itemCategory,
      roll:
        combination.values.length === 1
          ? combination.values[0].roll
          : undefined,
    });
    const realType =
      modType === ModifierType.AddedAugment ? ModifierType.Augment : modType;
    if (
      !found ||
      ((!found.stat.trade.ids || !(realType in found.stat.trade.ids)) &&
        !found.stat.ref.startsWith(_$REF.GRANTS_SKILL))
    ) {
      if (backupParsedStat) {
        continue;
      }

      backupParsedStat = trySecondaryParseTranslation(combination.stat);
      if (backupParsedStat) {
        backupParsedCombination = combination;
      }
      continue;
    }

    // Modifiers must be upgraded to the new values with a Divine Orb
    const roll = parseRoll(found, combination, stat);

    return {
      stat: found.stat,
      translation: found.matcher,
      roll,
      ...(modType === ModifierType.Augment &&
        combination.values.length === 2 && {
          augmentFrom: combination.values[0].roll,
        }),
    };
  }
  // exile-appraiser: 1.0 進階複製在帶入的名稱後加不帶資訊的「(...)」(GitHub issue #124,同 PoE1 3.30)→ 逐字比不到時去掉再比一次
  // 2026-12-21(GitHub issue #172):也有印成空括號「()」的(「範圍緊急援助()內的天賦…」),一樣不帶資訊
  if (/\((?:\.\.\.)?\)/.test(stat.string)) {
    const plain = stat.string.replace(/ ?\((?:\.\.\.)?\)/g, "");
    // 先查帶標記的進階寫法(索引的 \0 鍵;隨機基石「Vaal Pact(...)」不會落到獨立基石),再當成一般句
    for (const string of [`\0${plain}`, plain]) {
      const found = parseTranslation(
        { ...stat, string },
        modType,
        itemCategory,
      );
      if (found) return found;
    }
  }
  if (backupParsedStat) {
    backupParsedStat.roll = parseRoll(
      { stat: backupParsedStat.stat, matcher: backupParsedStat.translation },
      backupParsedCombination!,
      stat,
    );
    return backupParsedStat;
  }
  return grantedSkillStat(stat, modType);
}

const GRANTED_LEVEL = /^(?:等級|Level) (\d+)(?:\((\d+)-(\d+)\))? (.+)$/;

/**
 * exile-appraiser(2026-12-19,GitHub issue #161 #163 #164):「賦予技能: 等級 N <技能名>」逐字比不到時,依句型 + GGPK 技能名稱表認。
 * 交易站 id = `skill.<GGPK 技能 Id>`;stats.ndjson 已有那個技能(譯名過期等)→ 用它的 id,否則用表裡同名技能的全部 Id。
 * 沒有等級的(陷阱、招架)交易站沒有 id → 只解析。技能名不在表裡 = 仍是未解析(不吞掉,才有人回報)。
 * 只收獨立的賦予技能段(ModifierType.Skill);傳奇詞綴裡的「賦予技能: X」交易站是 explicit id,推不出來。
 */
function grantedSkillStat(
  stat: StatString,
  modType: ModifierType,
): ParsedStat | undefined {
  if (modType !== ModifierType.Skill || !stat.string.startsWith(_$.GRANTS_SKILL))
    return;
  const rest = stat.string.slice(_$.GRANTS_SKILL.length);
  const m = GRANTED_LEVEL.exec(rest);
  const name = (m ? m[4] : rest).trim();
  const skills =
    GRANTED_SKILLS_BY_NAME.get(name) ??
    GRANTED_SKILLS_BY_NAME.get(name.replace(/ ?[(（][^()（）]*[)）]$/, ""));
  if (!skills) return;

  const refOf = (en: string) => `${_$REF.GRANTS_SKILL}${m ? "Level # " : ""}${en}`;
  const known = skills
    .map((s) => ({ ref: refOf(s.en), row: STAT_BY_REF(refOf(s.en)) }))
    .find(({ ref, row }) => row?.ref === ref)?.row;
  const translation: StatMatcher = {
    string: m
      ? `${stat.string.slice(0, _$.GRANTS_SKILL.length + rest.indexOf(m[1]))}# ${name}`
      : stat.string,
  };
  const level = m && Number(m[1]);
  return {
    stat: {
      ref: known?.ref ?? refOf(skills[0].en),
      better: StatBetter.PositiveRoll,
      matchers: [translation],
      trade: {
        ids:
          known?.trade.ids ??
          (m
            ? { [ModifierType.Skill]: skills.flatMap((s) => s.ids.map((id) => `skill.${id}`)) }
            : null),
      },
    } as Stat,
    translation,
    roll:
      level == null
        ? undefined
        : {
            unscalable: stat.unscalable,
            dp: false,
            value: level,
            min: m![2] ? Number(m![2]) : level,
            max: m![3] ? Number(m![3]) : level,
          },
  };
}

function parseRoll(
  found: { matcher: StatMatcher; stat: Stat },
  combination: {
    stat: string;
    values: Array<
      Pick<
        {
          roll: number;
          rollStr: string;
          decimal: boolean;
          bounds?: { min: number; max: number };
        },
        "roll" | "bounds" | "decimal"
      >
    >;
  },
  stat: StatString,
): ParsedStat["roll"] {
  let legacyStatRolls = false;

  if (found.matcher.negate) {
    for (const stat of combination.values) {
      stat.roll *= -1;
      if (stat.bounds) {
        stat.bounds.min *= -1;
        stat.bounds.max *= -1;
      }
    }
  }

  if (found.stat.ref === "# uses remaining") {
    const uses = combination.values[0];
    uses.bounds = {
      min: 1,
      max: uses.bounds?.max ?? uses.roll,
    };
  }

  for (const stat of combination.values) {
    if (!stat.bounds) continue;

    if (stat.bounds.min > stat.bounds.max) {
      // some stats granted by legacy Modifiers (not legacy rolls)
      // can have same stat translations as granted by new Modifiers
      // but swapped translation strings for positive and negative rolls
      stat.bounds = {
        max: stat.bounds.min,
        min: stat.bounds.max,
      };
      // don't consider them as a legacy rolls
    }

    if (stat.roll > stat.bounds.max) {
      stat.bounds.max = stat.roll;
      legacyStatRolls = true;
    }
    if (stat.roll < stat.bounds.min) {
      stat.bounds.min = stat.roll;
      legacyStatRolls = true;
    }
  }

  if (!combination.values.length && found.matcher.value) {
    combination.values = [
      {
        roll: found.matcher.value,
        decimal: false,
        bounds: {
          min: found.matcher.value,
          max: found.matcher.value,
        },
      },
    ];
  }

  if (!combination.values.length) {
    return undefined;
  }

  const roll: {
    unscalable: boolean;
    legacy: true | undefined;
    dp: boolean;
    value: number;
    min: number;
    max: number;
    option?: number;
    parts?: number[];
  } = {
    unscalable: stat.unscalable,
    legacy: legacyStatRolls || undefined,
    dp: found.stat.dp || combination.values.some((stat) => stat.decimal),
    value: getRollOrMinmaxAvg(combination.values.map((stat) => stat.roll)),
    min: getRollOrMinmaxAvg(
      combination.values.map((stat) => stat.bounds?.min ?? stat.roll),
    ),
    max: getRollOrMinmaxAvg(
      combination.values.map((stat) => stat.bounds?.max ?? stat.roll),
    ),
    option: found.matcher.value,
    ...(combination.values.length > 2 && {
      parts: combination.values.map((stat) => stat.roll),
    }),
  };
  return roll;
}

export function getRollOrMinmaxAvg(values: number[]): number {
  // exile-appraiser(2026-12-26,GitHub issue #214):上游三個數值只取第一個;交易站比的是全部的平均
  // (匿名實測:元素之章 min 47 max 48 回的 10 件平均都在區間內;奧爾羅斯決心 50 / 200 / 10 在 85–88)
  if (values.length < 2) return values[0];
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function trySecondaryParseTranslation(stat: string): ParsedStat | undefined {
  const tradeStat = TRADE_STAT_BY_MATCH_STR(stat);
  if (!tradeStat) return;

  // use naive stat
  const statLine: Stat = {
    ref: stat,
    better: StatBetter.PositiveRoll,
    matchers: [
      {
        string: stat,
      },
    ],
    trade: {
      ids: tradeStat,
    },
  };

  return { stat: statLine, translation: statLine.matchers[0] };
}

interface FindResolveParams {
  matchStr: string;
  modType: ModifierType;
  itemCategory: ItemCategory | undefined;
  roll: number | undefined;
}

function findAndResolveTranslation(
  params: FindResolveParams,
): { matcher: StatMatcher; stat: Stat } | undefined {
  const { matchStr } = params;
  const statOrGroup = STAT_BY_MATCH_STR(matchStr);

  return statOrGroup;
}

// eslint-disable-next-line @typescript-eslint/naming-convention
export const __testExports = {
  tryParseTranslation,
};

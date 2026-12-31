/**
 * exile-appraiser(WP-R2 §2):符文塑形面板「列格式解析」與「面板定位」的**零依賴**純函式。
 *
 * main(`main/src/ocr/runeshape-scan.ts` 的自動定位 / 快取失效,esbuild 打包)與 renderer(`match.ts` 名稱比對)共用同一份規則;
 * 本檔只准以相對路徑 import 零依賴模組(`../desecration/ocr-text`),不用 `@/` 別名。
 *
 * 列格式(2026-09-30 兩張繁中截圖確認,見 docs/runeshape.md):文字靠右對齊、左邊是符文圖示、列高一致。
 *   - `1x 遠古控制符文`、`3x 富豪石`:前綴數量 `Nx`(OCR 常把 `1x` 讀成 `lx` / `Ix` / `1 ×`)
 *   - `技能等級 20：傳導符文`:技能寶石 + 寶石等級(OCR 偶爾漏掉「級」:`技能等 20:`)
 *   - `技能：排斥`、`輔助：震盪符文`:技能 / 輔助寶石
 *   - `1x 奇術熔劑（等級18）`:名稱後綴等級(全形 / 半形括號、可能有空白)
 *   - `維里西姆堆`:沒有前綴
 * 全形冒號 / 括號由 `normalizeOcrText` 轉半形;OCR 的字間空白一律刪掉。
 *
 * 2026-10-02 第 22 步:英文客戶端(`lang: "en"`;四張英文截圖確認,前綴字串取自 GGPK clientstrings2,見 docs/runeshape.md「英文客戶端」):
 *   - `1x Thrud's Might`、`3x Exalted Orb`:OCR 常讀成 `IX` / `lx` / `3*`;`Nx` 後面要有空白再接字母(避免 `Ixchel's…` 被拆成數量)
 *   - `Skill Level 20: Name`(`RemnantRecipeLevelXSkillGemAutoDescription`)、`Skill: Name`、`Support: Name`(OCR 常把 `Skill` 讀成 `Sklll`)
 *   - `1x Uncut Spirit Gem (Level 19)`:名稱後綴等級
 *   - `Undiscovered`(`RemnantRecipeUndiscovered`;手寫字體,OCR 讀成 `UUiscovered` / `UUiscovereÅ` → 容錯比對 `isUndiscoveredName`)
 *   名稱以 `normalizeOcrTextEn` 正規化(小寫、刪空白與 `'`),items.ndjson 的英文名走同一個函式。省略 `lang` = 繁中(逐位元不變)。
 */
import {
  CJK,
  codePoints,
  hasLangText,
  levenshteinCp,
  normalizeOcrText,
  normalizeOcrTextEn,
  type OcrTextLang,
  type OcrTextLine,
} from "../desecration/ocr-text";

export type RuneRowKind = "gem" | "skill" | "support" | "item";

export interface ParsedRuneRow {
  /** `gem` = `技能等級N:`、`skill` = `技能:`、`support` = `輔助:`、`item` = 其他(含 `Nx`) */
  kind: RuneRowKind;
  /** 名稱(正規化後,去掉前綴 / 數量 / 等級後綴 / 頭尾雜訊) */
  name: string;
  /** 名稱 + `(等級N)`(= items.ndjson 帶等級名稱正規化後的樣子);沒有等級後綴 = name */
  fullName: string;
  /** `Nx` 的 N;沒有 = 1 */
  quantity: number;
  /** 名稱後綴 `(等級N)` 的 N */
  level?: number;
  /** `技能等級N:` 的 N */
  gemLevel?: number;
  /** 有可辨識的前綴(`Nx` / `技能等級N:` / `技能:` / `輔助:`) */
  prefixed: boolean;
}

const CJK_CLASS = "㐀-鿿";
/** 開頭的雜訊(OCR 把圖示邊框讀成「…」「I」之類) */
const LEAD_JUNK = new RegExp(`^[^${CJK_CLASS}0-9lI|]+`);
/** 結尾的雜訊:非 CJK 且不是 `)`(右緣別的工具畫的數字、`,`、`1`),以及 OCR 把框線讀成的「丨」 */
const TAIL_JUNK = new RegExp(`(?:[^${CJK_CLASS})]|丨)+$`);
const TAIL_JUNK_KEEP_DIGITS = new RegExp(`(?:[^${CJK_CLASS})0-9]|丨)+$`);
/** `Nx`:1–3 位數(l / I / | 當 1),後面必須緊接 CJK(避免英文 `Ix…` 被當數量);x 另收繁中 OCR 讀成的注音「ㄨ」(#98 實測)與「乂」「丶」(使用者記錄) */
const QTY_RE = new RegExp(`^([0-9lI|]{1,3})[xX×ㄨ乂丶](?=[${CJK_CLASS}])`);
/** `技能等級N:`(容許 OCR 漏掉「等」或「級」);冒號半形後可能被讀成分號 */
const GEM_RE = /^技能等?級?(\d{1,2})[:;]/;
const SKILL_RE = /^技能[:;]/;
const SUPPORT_RE = /^輔助[:;]/;
/** 名稱後綴 `(等級N)`(右括號可能被 OCR 吃掉) */
const LEVEL_SUFFIX_RE = /\(等級(\d{1,2})\)?$/;

const toInt = (s: string) => Number(s.replace(/[lI|]/g, "1"));

// ---------------- 英文(第 22 步) ----------------

/** 開頭的雜訊:非英數(圖示邊框讀成的 `•`、`-`、`:` …) */
const EN_LEAD_JUNK = /^[^A-Za-z0-9|]+/;
/** `Nx `:1–3 位數(l / I / | / ! 當 1;x 讀成 X / × / *),後面要有空白再接字母 */
const EN_QTY_RE = /^([0-9lI|!]{1,3})\s*[xX×*]\s+(?=[A-Za-z])/;
/** `Skill Level N:`(`Skill` 的 i / l 常被讀成 1 / l / | / I;冒號可能被讀成分號) */
const EN_GEM_RE = /^sk[il1|!]{3}\s*[l1|I]eve[l1|I]\s*(\d{1,2})\s*[:;]\s*/i;
const EN_SKILL_RE = /^sk[il1|!]{3}\s*[:;]\s*/i;
const EN_SUPPORT_RE = /^supp[o0]rt\s*[:;]\s*/i;
/** 名稱後綴 `(level N)`(`normalizeOcrTextEn` 之後;右括號可能被吃掉) */
const EN_LEVEL_SUFFIX_RE = /\(level(\d{1,2})\)?$/;
/** 結尾雜訊(正規化後):不是字母 / `)`(右緣別的工具畫的數字、框線讀成的 `|`)/ 保留數字的版本 */
const EN_TAIL_JUNK = /[^a-z)]+$/;
const EN_TAIL_JUNK_KEEP_DIGITS = /[^a-z0-9)]+$/;
const toIntEn = (s: string) => Number(s.replace(/[lI|!]/g, "1"));

function parseRuneRowEn(text: string): ParsedRuneRow {
  let raw = text.replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).trim().replace(EN_LEAD_JUNK, "");
  let kind: RuneRowKind = "item";
  let quantity = 1;
  let gemLevel: number | undefined;
  let prefixed = false;
  let m: RegExpExecArray | null;
  if ((m = EN_QTY_RE.exec(raw)) && toIntEn(m[1]) > 0) {
    quantity = toIntEn(m[1]);
    raw = raw.slice(m[0].length);
    prefixed = true;
  } else if ((m = EN_GEM_RE.exec(raw))) {
    kind = "gem";
    gemLevel = Number(m[1]);
    raw = raw.slice(m[0].length);
    prefixed = true;
  } else if ((m = EN_SKILL_RE.exec(raw))) {
    kind = "skill";
    raw = raw.slice(m[0].length);
    prefixed = true;
  } else if ((m = EN_SUPPORT_RE.exec(raw))) {
    kind = "support";
    raw = raw.slice(m[0].length);
    prefixed = true;
  }
  const s = normalizeOcrTextEn(raw);
  const s1 = s.replace(EN_TAIL_JUNK_KEEP_DIGITS, "");
  let level: number | undefined;
  let name: string;
  const lv = EN_LEVEL_SUFFIX_RE.exec(s1);
  if (lv) {
    level = Number(lv[1]);
    name = s1.slice(0, lv.index).replace(EN_TAIL_JUNK, "");
  } else {
    name = s.replace(EN_TAIL_JUNK, "");
  }
  const row: ParsedRuneRow = { kind, name, fullName: level != null ? `${name}(level${level})` : name, quantity, prefixed };
  if (level != null) row.level = level;
  if (gemLevel != null) row.gemLevel = gemLevel;
  return row;
}

export function parseRuneRow(text: string, lang: OcrTextLang = "zh"): ParsedRuneRow {
  if (lang === "en") return parseRuneRowEn(text);
  let s = normalizeOcrText(text).replace(LEAD_JUNK, "");
  let kind: RuneRowKind = "item";
  let quantity = 1;
  let gemLevel: number | undefined;
  let prefixed = false;
  let m: RegExpExecArray | null;
  if ((m = QTY_RE.exec(s)) && toInt(m[1]) > 0) {
    quantity = toInt(m[1]);
    s = s.slice(m[0].length);
    prefixed = true;
  } else if ((m = GEM_RE.exec(s))) {
    kind = "gem";
    gemLevel = Number(m[1]);
    s = s.slice(m[0].length);
    prefixed = true;
  } else if ((m = SKILL_RE.exec(s))) {
    kind = "skill";
    s = s.slice(m[0].length);
    prefixed = true;
  } else if ((m = SUPPORT_RE.exec(s))) {
    kind = "support";
    s = s.slice(m[0].length);
    prefixed = true;
  }
  // 先只剝掉非數字的尾巴再找等級後綴(右括號被 OCR 吃掉時,數字就在最後);沒有等級後綴才連數字一起剝
  const s1 = s.replace(TAIL_JUNK_KEEP_DIGITS, "");
  let level: number | undefined;
  let name: string;
  const lv = LEVEL_SUFFIX_RE.exec(s1);
  if (lv) {
    level = Number(lv[1]);
    name = s1.slice(0, lv.index).replace(TAIL_JUNK, "");
  } else {
    name = s.replace(TAIL_JUNK, "");
  }
  const row: ParsedRuneRow = { kind, name, fullName: level != null ? `${name}(等級${level})` : name, quantity, prefixed };
  if (level != null) row.level = level;
  if (gemLevel != null) row.gemLevel = gemLevel;
  return row;
}

/**
 * 面板上尚未解鎖的配方,整列只寫「未發現」(2026-10-01 使用者繁中截圖)。
 * 比對的是 `parseRuneRow` 剝掉前綴 / 頭尾雜訊後的名稱(`?未發現`、`未發現,` 都算)。
 */
export const UNDISCOVERED_ROW_NAMES: readonly string[] = ["未發現"];
/**
 * 英文(第 22 步):GGPK clientstrings `RemnantRecipeUndiscovered` = `Undiscovered`(繁中「未發現」同一個鍵)。
 * 面板上用手寫字體,WinRT 實測讀成 `UUiscovered` / `UUiscovereÅ`(英文截圖 runeshape-gems-en-06)→ 不要求精確:
 * 只留字母後與 `undiscovered` 的相似度 ≥ `EN_UNDISCOVERED_MIN_SIM`(0.7 = 12 字錯 3 字;`uuiscovere` 0.75)且至少 6 個字母。
 * 誤判的代價只是「那一列不畫徽章」,名稱裡沒有長得像 `…iscovered` 的物品。
 */
export const UNDISCOVERED_ROW_NAMES_EN: readonly string[] = ["undiscovered"];
export const EN_UNDISCOVERED_MIN_SIM = 0.7;

/** 只有前綴的英文列(`Skill:`、`Sklll`、`Support:`、`Skill Level 20:`;後面的名稱被 OCR 切成另一行) */
const EN_BARE_PREFIX_RE = /^\s*(?:sk[il1|!]{3}(?:\s*[l1|I]eve[l1|I]\s*\d{1,2})?|supp[o0]rt)\s*[:;]?\s*$/i;

/**
 * 英文(第 22 步):WinRT 偶爾把 `Skill: Powered by Verisium` 切成兩行(`Skill:` / `Sklll` + `Powered by Verisium` / `• : Powered by Verisium`;
 * 英文截圖 runeshape-gems-en-06 的 ×1 整張與定位框 ×3 都有)。左邊那行只有前綴、右邊那行在同一列(中心 y 差 ≤ 半個行高、
 * 起點在左行中點右邊、左右間距 ≤ 3 個行高;OCR 的外框常重疊)→ 接成一行 `Skill: <名稱>`(外框取聯集)。只給英文用;繁中不走這段。
 */
export function joinSplitRowsEn<T extends OcrTextLine>(lines: T[]): T[] {
  const used = new Set<T>();
  const out: T[] = [];
  for (const l of lines) {
    if (used.has(l)) continue;
    if (EN_BARE_PREFIX_RE.test(l.text)) {
      const h = Math.max(l.h, 1);
      const r = lines
        .filter(
          (o) =>
            o !== l &&
            !used.has(o) &&
            Math.abs(cy(o) - cy(l)) <= 0.5 * Math.max(h, o.h) &&
            o.x > l.x + l.w / 2 &&
            o.x - (l.x + l.w) <= 3 * Math.max(h, o.h) &&
            hasLangText(o.text, "en"),
        )
        .sort((a, b) => a.x - b.x)[0];
      if (r) {
        used.add(l);
        used.add(r);
        const box = unionRect([l, r]);
        const prefix = l.text.trim().replace(/\s*[:;]\s*$/, "");
        out.push({ ...r, ...box, text: `${prefix}: ${r.text.replace(/^[^A-Za-z0-9]+/, "")}` });
        continue;
      }
    }
    out.push(l);
  }
  return out;
}

/** `parseRuneRow` 的名稱是不是「未發現」(繁中精確;英文容錯) */
export function isUndiscoveredName(name: string, lang: OcrTextLang = "zh"): boolean {
  if (lang !== "en") return UNDISCOVERED_ROW_NAMES.includes(name);
  const letters = name.replace(/[^a-z]/g, "");
  if (letters.length < 6) return false;
  const L = codePoints(letters);
  return UNDISCOVERED_ROW_NAMES_EN.some((u) => {
    const U = codePoints(u);
    return 1 - levenshteinCp(L, U) / Math.max(L.length, U.length) >= EN_UNDISCOVERED_MIN_SIM;
  });
}

/** 「未發現」列(尚未解鎖的配方):UI 不畫徽章、不比對、不查價 */
export function isUndiscoveredRow(text: string, lang: OcrTextLang = "zh"): boolean {
  if (lang === "en") return isUndiscoveredName(parseRuneRow(text, lang).name, lang);
  return UNDISCOVERED_ROW_NAMES.includes(parseRuneRow(text).name);
}

/**
 * 面板列:有前綴、名稱至少 2 個 CJK 字(自動定位與「面板還在不在」都用這個判準)。
 * 英文(第 22 步):有前綴、名稱至少 3 個字母。
 */
export function isPanelRow(text: string, lang: OcrTextLang = "zh"): boolean {
  if (lang === "en") {
    const e = parseRuneRow(text, lang);
    return e.prefixed && e.name.replace(/[^a-z]/g, "").length >= 3;
  }
  const p = parseRuneRow(text);
  return p.prefixed && [...p.name].filter((c) => CJK.test(c)).length >= 2;
}

/**
 * 英文標題是手寫字體,整句讀不準(2026-12-24 使用者截圖:`Ruweshape C00iwat10b6`、`RGoeshape C00iwat10}'ß`)→ 只看第一個字像不像 `Runeshape`。
 * 同一個標題 44 種裁切 / 倍率,讀得到第一個字的多半 ≥ 0.67;遊戲英文字串(物品、詞綴)最高 0.60(`Waveshaper`)。
 * 介面字串有更像的(`Runestone`、`Reshape`、`Unshare Weapon Set`、`Runeshape Tome Unlocked.`)→ 第二個字還要是 C 開頭(每次都讀得到 `Combinations` 的 C)。
 */
export const EN_TITLE_WORD_MIN_SIM = 0.65;
function isHandwrittenTitleEn(text: string): boolean {
  const [first, second = ""] = text.trim().toLowerCase().split(/\s+/);
  if (!second.startsWith("c")) return false;
  const W = codePoints(first.replace(/æ/g, "ae").replace(/0/g, "o").replace(/1/g, "i").replace(/[^a-z]/g, ""));
  const T = codePoints("runeshape");
  return 1 - levenshteinCp(W, T) / Math.max(W.length, T.length) >= EN_TITLE_WORD_MIN_SIM;
}

/**
 * 面板標題(GGPK clientstrings `AreaRewardRunicInscriptions`):不是獎勵列,是「這是符文面板」最可靠的證據。
 * 容錯:繁中錯一個字、英文相似度 ≥ 0.8 或像手寫的 `Runeshape C…`(`isHandwrittenTitleEn`)。
 */
export function isRunePanelTitle(text: string, lang: OcrTextLang = "zh"): boolean {
  if (lang === "en" && isHandwrittenTitleEn(text)) return true;
  const s = lang === "en"
    ? normalizeOcrTextEn(text).replace(/[^a-z]/g, "")
    : [...normalizeOcrText(text)].filter((c) => CJK.test(c)).join("");
  const title = codePoints(lang === "en" ? "runeshapecombinations" : "符形組合");
  const S = codePoints(s);
  return S.length >= title.length - 1 && 1 - levenshteinCp(S, title) / Math.max(S.length, title.length) >= (lang === "en" ? 0.8 : 0.75);
}

/**
 * 符形密典(書本)各分頁的標題是分頁名,不是「符形組合」(使用者英文截圖 Gems / Currency / Uniques / Runes)。
 * 太常見的字,只在正好位於列的上方時才算(`titleAbove`)。英文標題是手寫字體,常讀錯,認不得就靠「未發現」列或列數。
 */
const TAB_TITLES: readonly string[] = ["寶石", "通貨", "傳奇", "符文"];
const TAB_TITLES_EN: readonly string[] = ["gems", "currency", "uniques", "runes"];
function isTabTitle(text: string, lang: OcrTextLang): boolean {
  return lang === "en"
    ? TAB_TITLES_EN.includes(normalizeOcrTextEn(text).replace(/[^a-z]/g, ""))
    : TAB_TITLES.includes([...normalizeOcrText(text)].filter((c) => CJK.test(c)).join(""));
}

// ---------------- 自動定位 ----------------

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 至少這麼多列面板列才算找到面板 */
export const RUNE_LOCATE_MIN_ROWS = 2;
/** 沒讀到標題時,至少這麼多列排得像面板(`tidyRows`)才直接採用;較少要先到附近找標題 */
export const RUNE_TIDY_MIN_ROWS = 3;
/** 沒有標題當證據時右緣要更齊(截圖實測幾乎 0;尾端雜訊約 1 行高) */
export const TIDY_RIGHT_LINES = 1.2;
/** 面板列距 2.4–3.2 行高(720p 模型的框偏高,只剩 1.93);地上物品標籤、聊天約 1.3–1.7 */
export const TIDY_MIN_PITCH_LINES = 1.85;
/** 標題最多在第一列上方這麼多行高(標題下方可能有沒認出的列) */
export const TITLE_ABOVE_LINES = 14;
/** 分頁標題最多在第一列上方這麼多行高(截圖 2.8–5.2) */
export const TAB_TITLE_ABOVE_LINES = 6;
/** 同一面板的列:右緣(文字靠右對齊)與簇中位數差 ≤ 這麼多行高 */
export const RIGHT_ALIGN_LINES = 2.5;
/** 同一面板相鄰兩列的中心距 ≤ 這麼多行高(截圖列距約 2.8 行高;中間夾一列沒前綴的也要接得上) */
export const ROW_GAP_LINES = 6.5;
/** 外擴:右邊 0.6 行高(右緣外常有別的東西,例如別的工具畫的數字,不框進來) */
export const PAD_RIGHT_LINES = 0.6;
/** 外擴:左邊 max(框寬 × 0.5, 6 行高)(較長的名稱會往左延伸;左邊是符文圖示) */
export const PAD_LEFT_RATIO = 0.5;
export const PAD_LEFT_LINES = 6;
/** 外擴:往上半個列距(蓋住第一列整列,不碰面板標題上方的東西;標題在就從標題起算) */
export const PAD_V_PITCH = 0.5;
/** 外擴:往下一個半列距(整張 ×1 常漏掉捲動時切到一半的末列,多留一列讓裁切後讀得到;多框到的字由 `findRunePanel` 濾掉) */
export const PAD_BOTTOM_PITCH = 1.5;

const cy = (l: Rect) => l.y + l.h / 2;
const right = (l: Rect) => l.x + l.w;

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function unionRect(rs: Rect[]): Rect {
  const x0 = Math.min(...rs.map((r) => r.x));
  const y0 = Math.min(...rs.map((r) => r.y));
  const x1 = Math.max(...rs.map((r) => r.x + r.w));
  const y1 = Math.max(...rs.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 依右緣與列距歸成一簇一簇(輸入先依 y 排序) */
function clusterRows(rows: OcrTextLine[], lineH: number, rightLines = RIGHT_ALIGN_LINES): OcrTextLine[][] {
  const clusters: OcrTextLine[][] = [];
  for (const l of rows) {
    const c = clusters.find(
      (g) =>
        cy(l) - cy(g[g.length - 1]) <= ROW_GAP_LINES * lineH &&
        Math.abs(right(l) - median(g.map(right))) <= rightLines * lineH,
    );
    if (c) c.push(l);
    else clusters.push([l]);
  }
  return clusters;
}

const largest = (gs: OcrTextLine[][]) => gs.reduce<OcrTextLine[] | null>((b, g) => (!b || g.length > b.length ? g : b), null);

/** 標題底下的那幾簇(標題置中,列靠右 → 列的右緣一定在標題中心右邊) */
function underTitle(clusters: OcrTextLine[][], title: OcrTextLine, lineH: number): OcrTextLine[][] {
  return clusters.filter((g) => {
    const d = cy(g[0]) - cy(title);
    return d > 0 && d <= TITLE_ABOVE_LINES * lineH && median(g.map(right)) > title.x + title.w / 2;
  });
}

/** 相鄰列距夠開(地上標籤、聊天是一行貼一行) */
const spacedRows = (g: OcrTextLine[], lineH: number) => !g.slice(1).some((l, i) => cy(l) - cy(g[i]) < TIDY_MIN_PITCH_LINES * lineH);

/** 排得像面板:相鄰列距夠開,而且列的正上 / 正下方沒有緊貼別的文字(地上標籤、聊天、物品說明都是一行貼一行) */
function tidyRows(g: OcrTextLine[], lines: OcrTextLine[], lineH: number, lang: OcrTextLang): boolean {
  if (!spacedRows(g, lineH)) return false;
  const own = new Set(g);
  return !lines.some((o) => !own.has(o) && hasLangText(o.text, lang) && g.some((l) => {
    const d = Math.abs(cy(o) - cy(l));
    return d > 0.5 * lineH && d < TIDY_MIN_PITCH_LINES * lineH && o.x < right(l) && right(o) > l.x;
  }));
}

export interface RunePanelFind {
  /** 標題在、或 ≥ `RUNE_TIDY_MIN_ROWS` 列排得像面板;false = 證據不足,要到 `titleArea` 找標題 */
  sure: boolean;
  /** 有前綴的面板列數 */
  hits: number;
  /** 面板上的列(標題、左邊的聊天 / 好友名、面板外的行都不含) */
  rows: OcrTextLine[];
  /** 標題會在的範圍(第一列上方) */
  titleArea: Rect;
  /** 另外讀 `titleArea` 的結果裡有沒有標題(同一座標系) */
  titled: (lines: OcrTextLine[]) => boolean;
}

/** 這一行是不是這幾簇列的標題:「符形組合」,或正上方的分頁名 */
function titleAbove(clusters: OcrTextLine[][], l: OcrTextLine, lineH: number, lang: OcrTextLang): OcrTextLine[][] {
  if (isRunePanelTitle(l.text, lang)) return underTitle(clusters, l, lineH);
  if (!isTabTitle(l.text, lang)) return [];
  return underTitle(clusters, l, lineH).filter((g) => cy(g[0]) - cy(l) <= TAB_TITLE_ABOVE_LINES * lineH && right(l) < median(g.map(right)) - lineH);
}

/**
 * 從主簇沿「右緣對齊、相鄰 ≤ `ROW_GAP_LINES`」往上下逐列接:沒有前綴的列(泛稱、未發現)連續好幾列時,面板會被切成兩簇,不可只取一簇。
 * 右緣被別的工具畫的數字撐寬的列(有前綴、左緣在面板範圍內)也收。
 */
function chainRows(seed: OcrTextLine[], lines: OcrTextLine[], lineH: number, top: number, lang: OcrTextLang): OcrTextLine[] {
  const box = unionRect(seed);
  const edge = median(seed.map(right));
  const ok = lines
    .filter((l) => {
      if (!hasLangText(l.text, lang) || isRunePanelTitle(l.text, lang) || cy(l) <= top) return false;
      const d = right(l) - edge;
      return Math.abs(d) <= RIGHT_ALIGN_LINES * lineH || (d > 0 && isPanelRow(l.text, lang) && l.x < edge && l.x >= box.x - PAD_LEFT_LINES * lineH);
    })
    .sort((a, b) => cy(a) - cy(b));
  const reach = ROW_GAP_LINES * lineH;
  let lo = cy(seed[0]);
  let hi = cy(seed[seed.length - 1]);
  for (const l of ok) if (cy(l) > hi && cy(l) - hi <= reach) hi = cy(l);
  for (const l of [...ok].reverse()) if (cy(l) < lo && lo - cy(l) <= reach) lo = cy(l);
  const keep = new Set(ok.filter((l) => cy(l) >= lo && cy(l) <= hi));
  return lines.filter((l) => keep.has(l));
}

/**
 * 2026-12-19(使用者回報:沒開面板也出現徽章、兩列時第一列是「?」):一次 OCR 的行裡有沒有符文面板、哪些行是面板的列。
 * 「有一行像 `1x 某物`」不夠:地上物品標籤、聊天、交易訊息、物品說明都有。沒有面板列回 null。
 * 「未發現」列只有符文面板有,也算列數證據(書本剛開始解鎖時大半是它)。
 */
export function findRunePanel(input: OcrTextLine[], lang: OcrTextLang = "zh"): RunePanelFind | null {
  const lines = lang === "en" ? joinSplitRowsEn(input) : input;
  const prefixed = new Set(lines.filter((l) => isPanelRow(l.text, lang)));
  if (!prefixed.size) return null;
  const lineH = median([...prefixed].map((l) => l.h)) || 1;
  const evidence = lines.filter((l) => prefixed.has(l) || isUndiscoveredRow(l.text, lang)).sort((a, b) => cy(a) - cy(b) || a.x - b.x);
  const real = (g: OcrTextLine[]) => g.some((l) => prefixed.has(l));
  const clusters = clusterRows(evidence, lineH).filter(real);
  const title = lines.find((l) => titleAbove(clusters, l, lineH, lang).length);
  const tidy = largest(clusterRows(evidence, lineH, TIDY_RIGHT_LINES).filter((g) => real(g) && tidyRows(g, lines, lineH, lang)));
  const enough = tidy != null && tidy.length >= RUNE_TIDY_MIN_ROWS;
  const best = title ? largest(titleAbove(clusters, title, lineH, lang))! : enough ? tidy! : largest(clusters)!;
  const chained = chainRows(best, lines, lineH, title ? cy(title) : Number.NEGATIVE_INFINITY, lang);
  // 同一高度已有完整的列時,旁邊的碎字(使用者記錄「宀一」)是面板花紋,不是另一列
  const rows = chained.filter((l) => !isFragment(l.text, lang) || !chained.some((o) => !isFragment(o.text, lang) && sameHeight(o, l)));
  const box = unionRect(best);
  const x0 = box.x - 22 * lineH;
  const y0 = box.y - TITLE_ABOVE_LINES * lineH;
  return {
    sure: title != null || enough,
    hits: rows.filter((l) => prefixed.has(l)).length,
    rows,
    titleArea: { x: x0, y: y0, w: box.x + box.w + 2 * lineH - x0, h: box.y - y0 },
    titled: (ls) => ls.some((l) => isRunePanelTitle(l.text, lang) || titleAbove([best], l, lineH, lang).length > 0),
  };
}

/** 一列被拆成的碎字(「富」「豪」):沒有前綴、不是未發現、最多兩個字(英文三個字母) */
function isFragment(text: string, lang: OcrTextLang): boolean {
  if (isPanelRow(text, lang) || isUndiscoveredRow(text, lang)) return false;
  const n = [...text].filter((c) => (lang === "en" ? /[A-Za-z]/.test(c) : CJK.test(c))).length;
  return n > 0 && n <= (lang === "en" ? 3 : 2);
}

/** 標題到第一列、相鄰兩列最多這麼多行高(截圖:標題 3–4.6、列距 2.4–4.9);超過 = 中間漏讀了一列 */
export const MISSED_ROW_GAP_LINES = 6;

/**
 * 放大後有沒有漏讀的列(2026-12-19 使用者截圖:×3 把「3x 完美混沌石」讀成一個「完」、「3x 高階富豪石」拆成「富」「豪」):
 * 面板範圍內有對不齊右緣的碎字、標題與第一列或兩列之間空太大、或只剩一列又沒有標題。
 */
export function missedRuneRows(input: OcrTextLine[], lang: OcrTextLang = "zh"): boolean {
  const p = findRunePanel(input, lang);
  if (!p || !p.rows.length) return false;
  const rows = [...p.rows].sort((a, b) => cy(a) - cy(b));
  if (rows.some((l) => isFragment(l.text, lang))) return true;
  const lineH = median(rows.map((l) => l.h)) || 1;
  const box = unionRect(rows);
  const edge = median(rows.map(right));
  const title = input.filter((l) => isRunePanelTitle(l.text, lang) && cy(l) < cy(rows[0])).sort((a, b) => cy(b) - cy(a))[0];
  const ys = [...(title ? [cy(title)] : []), ...rows.map(cy)];
  if (ys.slice(1).some((y, i) => y - ys[i] > MISSED_ROW_GAP_LINES * lineH)) return true;
  if (!p.sure && rows.length === 1) return true;
  return input.some((l) => {
    const mine = lang === "en" ? /[A-Za-z]/.test(l.text) : CJK.test(l.text);
    return mine && !isRunePanelTitle(l.text, lang) && !isTabTitle(l.text, lang) && (!title || cy(l) > cy(title)) &&
      l.x > box.x - PAD_LEFT_LINES * lineH && right(l) < edge - RIGHT_ALIGN_LINES * lineH &&
      cy(l) > box.y - ROW_GAP_LINES * lineH && cy(l) < box.y + box.h + ROW_GAP_LINES * lineH &&
      !rows.some((r) => Math.abs(cy(r) - cy(l)) <= 0.5 * lineH);
  });
}

const sameHeight = (a: OcrTextLine, b: OcrTextLine) => Math.abs(cy(a) - cy(b)) <= 0.6 * Math.max(a.h, b.h);

/** 換倍率重讀的面板列補進來:原本那次在同一高度沒有面板列才補(並丟掉那裡的碎字);已讀到的列不動 */
export function mergeRuneRows(lines: OcrTextLine[], alt: OcrTextLine[], lang: OcrTextLang = "zh"): OcrTextLine[] {
  const have = (findRunePanel(lines, lang)?.rows ?? []).filter((l) => !isFragment(l.text, lang));
  const add = (findRunePanel(alt, lang)?.rows ?? []).filter((a) => !isFragment(a.text, lang) && !have.some((l) => sameHeight(a, l)));
  if (!add.length) return lines;
  return [...lines.filter((l) => !add.some((a) => sameHeight(a, l) && l.x < right(a) && right(l) > a.x)), ...add].sort((a, b) => cy(a) - cy(b));
}

/** 畫面穩定後換倍率複查(`PanelDetector.refine`):漏掉的列補進來;`unread`(比對不到名稱的列文字)換成這次同一高度讀到的字 */
export function refineRuneRows(held: OcrTextLine[], alt: OcrTextLine[], unread: readonly string[], lang: OcrTextLang = "zh"): OcrTextLine[] {
  const merged = mergeRuneRows(lang === "en" ? joinSplitRowsEn(held) : held, alt, lang);
  if (!unread.length) return merged;
  const rows = (findRunePanel(alt, lang)?.rows ?? []).filter((a) => !isFragment(a.text, lang));
  // 一列原本被拆成兩段時兩段都換成同一行 → 去重
  return [...new Set(merged.map((l) => (unread.includes(l.text) ? rows.find((a) => sameHeight(a, l)) ?? l : l)))];
}

export interface RunePanelLocation {
  /** 被採用那一簇的面板列 */
  rows: OcrTextLine[];
  /** rows 的外框 */
  box: Rect;
  /** 中位行高 */
  lineH: number;
  /** 中位列距(中心距);只有 1 個間距時就是它 */
  pitch: number;
  /** 外擴後的裁切框(夾在 bounds 內、整數像素) */
  crop: Rect;
  /** 各簇列數(除錯用) */
  clusters: number[];
  /** 只有一列讀到前綴、靠旁邊的列湊成的(英文):放大後不是面板就要立刻放掉 */
  weak?: true;
}

/**
 * 在 OCR 行(任意座標單位,通常是整個 client ×1)裡找符文塑形面板:
 * 面板列(`isPanelRow`)依 y 排序,右緣對齊且相鄰中心距夠近的歸成一簇;取列數最多的一簇(≥ `RUNE_LOCATE_MIN_ROWS`,同數取先出現的);
 * 外框依行高 / 列距外擴後夾進 bounds。找不到回 null。
 * 英文(2026-12-24):×1 會漏讀 `1x`,兩列的面板只剩一列有前綴 → 有前綴的那列旁邊接得到排得像面板的列也算(只決定裁切框,是不是面板由 `findRunePanel` 判定)。
 */
export function locateRunePanel(lines: OcrTextLine[], bounds: Rect, lang: OcrTextLang = "zh"): RunePanelLocation | null {
  if (lang === "en") lines = joinSplitRowsEn(lines);
  const rows = lines.filter((l) => isPanelRow(l.text, lang)).sort((a, b) => cy(a) - cy(b) || a.x - b.x);
  if (!rows.length) return null;
  const lineH = median(rows.map((l) => l.h)) || 1;
  const clusters = clusterRows(rows, lineH);
  // 有標題:標題底下那一簇,一列也算;沒有標題:列數最多的一簇
  const titles = lines.filter((l) => isRunePanelTitle(l.text, lang));
  const titled = titles.flatMap((l) => underTitle(clusters, l, lineH));
  let best = largest(titled.length ? titled : clusters.filter((g) => g.length >= RUNE_LOCATE_MIN_ROWS));
  const weak = !best && lang === "en";
  if (weak) {
    best = largest(clusters.map((g) => extendRowsEn(g, lines, lineH, TIDY_RIGHT_LINES)).filter((g) => g.length >= RUNE_LOCATE_MIN_ROWS && spacedRows(g, lineH)));
  }
  if (!best) return null;
  if (lang === "en") best = extendRowsEn(best, lines, lineH);
  const box = unionRect(best);
  const gaps = best.slice(1).map((l, i) => cy(l) - cy(best![i]));
  const pitch = median(gaps) || 2.5 * lineH;
  const padL = Math.max(PAD_LEFT_RATIO * box.w, PAD_LEFT_LINES * lineH);
  const padR = PAD_RIGHT_LINES * lineH;
  const padV = PAD_V_PITCH * pitch;
  const x0 = Math.max(bounds.x, Math.floor(box.x - padL));
  // 標題在 → 框到標題為止:最上面的列 ×1 沒讀到時也在框內,而且看得出標題與第一列之間漏了列
  const top = Math.min(box.y, ...titles.filter((l) => underTitle([best!], l, lineH).length).map((l) => l.y));
  const y0 = Math.max(bounds.y, Math.floor(top - padV));
  const x1 = Math.min(bounds.x + bounds.w, Math.ceil(box.x + box.w + padR));
  const y1 = Math.min(bounds.y + bounds.h, Math.ceil(box.y + box.h + PAD_BOTTOM_PITCH * pitch));
  if (x1 - x0 < 1 || y1 - y0 < 1) return null;
  return { rows: best, box, lineH, pitch, crop: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, clusters: clusters.map((g) => g.length), ...(weak ? { weak } : {}) };
}

/** 英文延伸:離簇的第一 / 最後一列最多這麼多個列距 */
export const EN_EXTEND_PITCHES = 1.5;
/** 英文延伸:列的行高最多這麼多倍中位行高(面板標題字較大、而且置中,本來就不會右緣對齊) */
export const EN_EXTEND_MAX_H = 1.6;

/**
 * 英文(第 22 步):整個 client ×1 的 OCR 偶爾漏掉某幾列的 `1x`(英文截圖 runeshape-runes-en-03:`Perfect Orb Of Transmutation`、
 * `Perfect Orb of Augmentation` 連續兩列沒有前綴,`1x Thrud's Might` 因此被切成另一簇,裁切框少了最上面三列;
 * runeshape-gems-en-06:`Skill:` 被切成獨立的 `Sklll`,兩列寶石不算面板列)。
 * 從採用的簇往上 / 往下接「右緣對齊(同 `RIGHT_ALIGN_LINES`)、行高 ≤ 1.6 倍、離簇邊緣列 ≤ 1.5 個列距、有英文字」的列(不要求前綴),
 * 只用來決定裁切框(之後 ×3 的列才比對)。繁中不走這段(行為不變)。
 */
function extendRowsEn(rows: OcrTextLine[], lines: OcrTextLine[], lineH: number, rightLines = RIGHT_ALIGN_LINES): OcrTextLine[] {
  const out = [...rows].sort((a, b) => cy(a) - cy(b));
  const gaps = out.slice(1).map((l, i) => cy(l) - cy(out[i]));
  const pitch = median(gaps) || 2.5 * lineH;
  const rightMed = median(out.map(right));
  const taken = new Set(out);
  const cands = lines.filter(
    (l) =>
      !taken.has(l) &&
      hasLangText(l.text, "en") &&
      l.h <= EN_EXTEND_MAX_H * lineH &&
      Math.abs(right(l) - rightMed) <= rightLines * lineH,
  );
  for (let changed = true; changed; ) {
    changed = false;
    for (const l of cands) {
      if (taken.has(l)) continue;
      const up = cy(out[0]) - cy(l);
      const down = cy(l) - cy(out[out.length - 1]);
      if ((up > 0 && up <= EN_EXTEND_PITCHES * pitch) || (down > 0 && down <= EN_EXTEND_PITCHES * pitch)) {
        taken.add(l);
        out.push(l);
        out.sort((a, b) => cy(a) - cy(b));
        changed = true;
      }
    }
  }
  return out;
}

/**
 * WinRT OCR 偶爾把整塊面板當成**直書**(實測:整張 611×727 截圖 ×2 / ×3 時,每「欄」字變成一行、行高數百像素);
 * 裁掉面板上方無關的東西後同一塊 ×3 就正常。判準:≥ 3 個 CJK 字且高 ≥ 2.5 倍寬的行有 2 行以上
 * (或有 1 行且沒有任何正常的 CJK 行)。英文(第 22 步)同一判準改數拉丁字母(英文截圖 ×1 / ×3 都沒遇過直書)。
 */
export function looksVertical(lines: OcrTextLine[], lang: OcrTextLang = "zh"): boolean {
  let vertical = 0;
  let horizontal = 0;
  const isChar = lang === "en" ? (c: string) => /[A-Za-z]/.test(c) : (c: string) => CJK.test(c);
  for (const l of lines) {
    const n = [...l.text].filter(isChar).length;
    if (!n) continue;
    if (n >= 3 && l.h >= 2.5 * l.w) vertical++;
    else horizontal++;
  }
  return vertical >= 2 || (vertical === 1 && horizontal === 0);
}

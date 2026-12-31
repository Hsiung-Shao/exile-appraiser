/**
 * 內建辨識模型(Rust,`native/ocr`)讀全部真實截圖的結果(`*.model.json`,`node scripts/ocr-fixture.mjs --set all --model --with-locate` 產生)
 * → 走完找面板與比對,對人工核對過的正確答案。換模型、改門檻或收緊比例(`rust-ocr.ts`)後重產再跑。
 */
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { init, ITEMS_ITERATOR, RUNESHAPE_RECIPES } from "@/assets/data";
import { buildLocateIndex, locatePanel } from "@/desecration/ocr-locate";
import { matchReveal, normalizeOcrText, type OcrTextLine } from "@/desecration/ocr-match";
import { buildRuneshapeIndex, matchRunesRowsWith, type RuneshapeIndex } from "@/runeshape/match";
import { findRunePanel, locateRunePanel } from "@/runeshape/row-format";

const DATA = path.resolve(__dirname, "../../data/poe2/desecration");
const json = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
const data = { tiers: json(path.join(DATA, "tiers.json")), baseProfiles: json(path.join(DATA, "base_profiles.json")) };
const load = (kind: string, name: string) => {
  const s = json(path.join(__dirname, kind, "fixtures/ocr", `${name}.model.json`));
  return { lines: s.lines as OcrTextLine[], bounds: { x: 0, y: 0, w: s.srcW, h: s.srcH } };
};
const langOf = (name: string) => (/-en-/.test(name) ? "en" : "zh");

describe("揭露面板", () => {
  const cases: Array<[string, Array<[string, Array<number | undefined>]>]> = [
    ["well-of-souls-body-armour-01", [["+86護甲值/+79閃避值", [4]], ["增加25%護甲值和閃避/+21最大生命", [4]], ["+17護甲值/+20閃避值/增加23%護甲值和閃避", [4]]]],
    ["well-of-souls-fullscreen-02", [["增加71%護甲值和閃避", [undefined]], ["+60護甲值/+59閃避值", [undefined]], ["+16最大生命", [undefined]]]],
    ["well-of-souls-fullscreen-03", [["減少49%你身上的中毒持續時間", [3]], ["技能增加10%精魂保留效用", [1]], ["+11點力量與敏捷", [1]]]],
    // Windows OCR 把「+34最大能量護盾」的數字漏掉(GitHub issue #121)
    ["well-of-souls-helmet-05", [["增加15%能量護盾/+19最大生命", [5]], ["+34最大能量護盾", [5]], ["增加8%能量護盾/+6最大魔力", [6]]]],
    ["well-of-souls-weapon-06", [["15%技能魔力消耗轉換為生命消耗", [1]], ["以9.24%物理傷害偷取生命", [1]], ["增加19%攻擊速度", [undefined]]]],
  ];
  it.each(cases)("%s:找得到面板,三組逐字正確、沒有一行靠模糊比對", (name, want) => {
    const { lines, bounds } = load("desecration", name);
    expect(locatePanel(lines, buildLocateIndex(data.tiers), bounds as never)).not.toBeNull();
    const r = matchReveal(lines, data);
    if (!r.ok) throw new Error(r.error);
    expect(r.groups.map((g) => [g.lines.map((l) => normalizeOcrText(l.text)).join("/"), [...new Set(g.candidates.map((c) => c.tier))]])).toEqual(want);
    expect(r.groups.some((g) => g.partial || g.candidates.some((c) => c.fuzzy))).toBe(false);
  });

  it("背包裡的物品說明(進階詞綴)不是面板", () => {
    const { lines, bounds } = load("desecration", "tooltip-gloves-advanced-01");
    expect(locatePanel(lines, buildLocateIndex(data.tiers), bounds as never)).toBeNull();
    expect(matchReveal(lines, data).ok).toBe(false);
  });

  it("英文面板逐字正確、找得到", () => {
    const { lines, bounds } = load("desecration", "well-of-souls-weapon-en-04");
    expect(lines.map((l) => l.text.toUpperCase())).toEqual(expect.arrayContaining(["THE WELL OF SOULS", "ATTACKS WITH THIS WEAPON PENETRATE 25% FIRE", "RESISTANCE", "ADDS 28 TO 45 COLD DAMAGE", "ADDS 23 TO 54 PHYSICAL DAMAGE"]));
    expect(locatePanel(lines, buildLocateIndex(data.tiers, "en"), bounds as never)).not.toBeNull();
  });
});

describe("符文塑形面板", () => {
  const index = {} as Record<string, RuneshapeIndex>;
  beforeAll(async () => {
    for (const [lang, data] of [["zh", "cmn-Hant"], ["en", "en"]] as const) {
      await init(data);
      index[lang] = buildRuneshapeIndex([...ITEMS_ITERATOR('"namespace": "ITEM"'), ...ITEMS_ITERATOR('"namespace": "GEM"')], RUNESHAPE_RECIPES?.recipes ?? [], lang);
    }
  });
  const uniques = ["Ring", "Belt", "Amulet", "Wand", "Two Hand Mace", "Talisman", "Staff", "Spear", "Shield", "Sceptre"].map((t) => `Unique ${t}`);
  const skills = ["Conductive Runes", "Repulsion", "Frostflame Nova", "Fragments Of The Past", "Eternal March", "Detonate Living", "Verisium Pile", "Concussive Runes", "Conductive Runes", "Repulsion", "Frostflame Nova"];
  const cases: Array<[string, string[]]> = [
    ["runeshape-skills-01", skills],
    ["runeshape-rewards-02", ["Ancient Rune of Control", "Rune of Accumulation", "?1x 崇敬巧技符文", "Rune of the Hunt", "Thaumaturgic Flux (Level 18)", "Adaptive Alloy", "Regal Orb"]],
    ["runeshape-two-rows-07", ["Perfect Chaos Orb", "Olroth's Saga"]],
    // 使用者 2026-12-31 截圖:傳奇列比較高、最後一列被面板切到一半
    ["runeshape-legends-09", ["Olroth's Saga", "Vorana's Saga", "Uhtred's Saga", "Medved's Saga", "Artificer's Orb", "Greater Robust Rune", "Greater Resolve Rune", "Greater Adept Rune", "Artificer's Orb"]],
    ["runeshape-runes-en-03", ["Thrud's Might", "Perfect Orb of Transmutation", "Perfect Orb of Augmentation", "Masterwork Rune", "Rune of Confrontation", "Rune of Reach", "Rune of Consistency", "Rune of the Blossom", "Rune of the Prism", "Rune of Foundations", "Rune of Accumulation"]],
    ["runeshape-uniques-en-04", ["Rare Unique Item", ...uniques]],
    ["runeshape-currency-en-05", ["Perfect Orb of Augmentation", "Orb of Chance", "Divine Orb", "Orb of Chance", "5x Random Currency", "Divine Orb", "Chaos Orb", "Orb of Alchemy", "Exalted Orb", "Thaumaturgic Flux (Level 18)"]],
    ["runeshape-gems-en-06", ["Uncut Spirit Gem (Level 19)", "Rain of Blades", "Hollow Shell", "Powered by Verisium", "Remnants of Kalguur"]],
    ["runeshape-two-rows-en-08", ["Craiceann's Rune of Recovery", "Craiceann's Rune of Warding"]],
  ];
  it.each(cases)("%s:每一列都對到物品", (name, want) => {
    const { lines, bounds } = load("runeshape", name);
    const lang = langOf(name);
    const rows = matchRunesRowsWith(lines, index[lang]).filter((r) => !r.offPanel && !r.undiscovered);
    expect(rows.map((r) => r.refName ?? `?${r.text}`)).toEqual(want);
    // 分頁「Uniques」整頁都是泛稱、沒有前綴列 → 照舊不送(Windows OCR 也一樣)
    if (name !== "runeshape-uniques-en-04") {
      expect(findRunePanel(lines, lang)).not.toBeNull();
      expect(locateRunePanel(lines, bounds as never, lang)).not.toBeNull();
    }
  });
});

/**
 * 繁中 Windows OCR 把小數點讀成中點(2026-12-23,使用者實機錄影 v0.8.5):
 * 「以9.24%物理傷害偷取生命」→ `以 9 · 24 % …`(U+00B7)→ 數值被切成兩個、skeleton 對不上 → 徽章「未辨識」。
 * 快照 `well-of-souls-weapon-06`(錄影抽格,只裁面板;zh-Hant-TW 語言包):×3 與 ×1 都讀成中點。
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { matchLine, matchReveal, normalizeOcrText, valuesFit, type OcrTextLine } from "@/desecration/ocr-match";
import { buildLocateIndex, lineLooksLikeMod } from "@/desecration/ocr-locate";
import type { DesecrationData } from "@/desecration/infer";

const DATA_DIR = path.resolve(__dirname, "../../../data/poe2/desecration");
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), "utf8"));
const data: DesecrationData = { tiers: read("tiers.json"), baseProfiles: read("base_profiles.json") };
const zh = buildLocateIndex(data.tiers);

const snap = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/ocr/well-of-souls-weapon-06.ocr.json"), "utf8"));
const conv = (ls: OcrTextLine[], k: number): OcrTextLine[] =>
  ls.map((l) => ({ text: l.text, x: l.x / k, y: l.y / k, w: l.w / k, h: l.h / k }));
const big = conv(snap.lines, snap.scale);
const one = conv(snap.locate.lines, snap.locate.scale);

describe("真實面板 well-of-souls-weapon-06", () => {
  it("前提:快照裡的小數點真的是中點 U+00B7(×3 與 ×1)", () => {
    for (const ls of [big, one]) {
      expect(ls.filter((l) => /9\s*\u00b7\s*24/.test(l.text))).toHaveLength(1);
    }
  });

  it.each([["×3", big], ["×1", one]])("%s:三組都對上,偷取生命 9.24%% = T1(9–9.9)", (_n, lines) => {
    const r = matchReveal(lines, data);
    if (!r.ok) throw new Error(r.error);
    expect(r.groups.map((g) => g.lines.map((l) => normalizeOcrText(l.text)))).toEqual([
      ["15%技能魔力消耗轉換為生命消耗"],
      ["以9.24%物理傷害偷取生命"],
      ["增加19%攻擊速度"],
    ]);
    expect(r.groups.map((g) => g.partial)).toEqual([false, false, false]);
    const leech = r.groups[1].candidates;
    expect(leech.map((c) => c.entryIds)).toEqual([["LifeLeechLocal5"]]);
    expect(leech[0]).toMatchObject({ tier: 1, tierRange: [1, 1], pool: "normal", ranges: [[9, 9.9]], fuzzy: false });
  });
});

describe("normalizeOcrText:中點 → 小數點", () => {
  it("夾在兩個數字之間的各種中點", () => {
    for (const dot of ["\u00b7", "\u30fb", "\uff65", "\u2022", "\u2027", "\u2219", "\u22c5"]) {
      expect(normalizeOcrText(`以 9 ${dot} 24 % 物 理`), `U+${dot.charCodeAt(0).toString(16)}`).toBe("以9.24%物理");
    }
  });
  it("不在兩個數字之間的不動", () => {
    for (const t of ["T1·一般·19", "·24%攻擊速度", "9·%攻擊速度", "增加·19%攻擊速度"]) expect(normalizeOcrText(t)).toBe(t);
  });
});

describe("tiers.json 所有帶小數的詞綴", () => {
  const cases = data.tiers.entries.flatMap((entry) =>
    entry.parts
      .filter((p) => p.text.zh && p.ranges?.some((r) => r.some((n) => !Number.isInteger(n))))
      .map((part) => ({ entry, part, partIdx: entry.parts.indexOf(part) })),
  );

  it("小數點讀成中點時,結果與讀對時相同,且數值落在自己的階級", () => {
    expect(new Set(cases.map((c) => c.part.text.zh)).size).toBeGreaterThanOrEqual(12);
    for (const { entry, part, partIdx } of cases) {
      for (const pick of [0, 1]) {
        let i = 0;
        const right = part.text.zh!.replace(/#/g, () => part.ranges![i++][pick].toFixed(2));
        const misread = right.replace(/(\d)\.(\d)/g, "$1 \u00b7 $2");
        expect(misread, right).not.toBe(right);
        const m = matchLine(misread, data);
        expect(m, misread).toEqual(matchLine(right, data));
        expect(m!.hits[0].fuzzy, misread).toBe(false);
        expect(m!.hits[0].info.refs.some((r) => r.entry === entry && r.partIdx === partIdx), misread).toBe(true);
        expect(valuesFit(part, m!.values), misread).toBe(true);
        expect(lineLooksLikeMod(misread, zh), misread).toBe(true);
      }
    }
  });
});

/**
 * GitHub issue #121:Windows OCR 漏掉詞綴的數字(放大 3 倍時「+34最大能量護盾」讀成「+最大能量護盾」),
 * 比對只剩文字 → 候選含全部階級,徽章卻列出第一個(T1 61–73)。
 * 快照 `well-of-souls-helmet-05`:×3(`lines`)漏數字、×1(`locate.lines`)讀得到。
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { matchLine, matchReveal, type OcrTextLine } from "@/desecration/ocr-match";
import { buildLocateIndex, linesMissingNumber, mergeReread } from "@/desecration/ocr-locate";
import type { DesecrationData } from "@/desecration/infer";

const DATA_DIR = path.resolve(__dirname, "../../../data/poe2/desecration");
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), "utf8"));
const data: DesecrationData = { tiers: read("tiers.json"), baseProfiles: read("base_profiles.json") };
const zh = buildLocateIndex(data.tiers);
const en = buildLocateIndex(data.tiers, "en");

function snap(name: string) {
  const s = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/ocr", `${name}.ocr.json`), "utf8"));
  const conv = (ls: OcrTextLine[], k: number) =>
    ls.map((l) => ({ text: l.text, x: l.x / k, y: l.y / k, w: l.w / k, h: l.h / k }));
  return { big: conv(s.lines, s.scale), one: conv(s.locate.lines, s.locate.scale) };
}
const { big, one } = snap("well-of-souls-helmet-05");
const L = (text: string, y = 0, x = 0): OcrTextLine => ({ text, x, y, w: 100, h: 18 });
const texts = (ls: OcrTextLine[]) => ls.map((l) => l.text.replace(/\s+/g, ""));

function ok(lines: OcrTextLine[]) {
  const r = matchReveal(lines, data);
  if (!r.ok) throw new Error(r.error);
  return r;
}

describe("哪些行漏了數字", () => {
  it("快照 ×3 只有「+最大能量護盾」那行;×1 沒有", () => {
    expect(texts(linesMissingNumber(big, zh))).toEqual(["+最大能量頀盾"]);
    expect(linesMissingNumber(one, zh)).toEqual([]);
  });
  it("短詞綴(字少,差一個字就低於模糊門檻)也算", () => {
    expect(linesMissingNumber([L("+最大生命"), L("+最大魔力")], zh)).toHaveLength(2);
    expect(mergeReread([L("+最大生命")], [L("+19最大生命")], zh)[0].text).toBe("+19最大生命");
  });
  it("數字變成別的字(15 → 巧)也算;英文同理;數字齊全、只錯一個字或不是詞綴的行不算", () => {
    expect(linesMissingNumber([L("增加巧%能量護盾")], zh)).toHaveLength(1);
    expect(linesMissingNumber([L("+ to maximum Energy Shield")], en)).toHaveLength(1);
    expect(linesMissingNumber([L("+34最大能量護盾"), L("+34最大能量頀盾"), L("靈魂之井"), L("確認")], zh)).toEqual([]);
  });
  it("其他真實面板一行都不算", () => {
    for (const n of ["well-of-souls-body-armour-01", "well-of-souls-fullscreen-02", "well-of-souls-fullscreen-03"]) {
      expect(linesMissingNumber(snap(n).big, zh), n).toEqual([]);
    }
    expect(linesMissingNumber(snap("well-of-souls-weapon-en-04").big, en)).toEqual([]);
  });
});

describe("補讀合併", () => {
  it("只換漏數字那行的文字,位置與其他行不變", () => {
    const merged = mergeReread(big, one, zh);
    expect(texts(merged)).toEqual(texts(big).map((t) => (t === "+最大能量頀盾" ? "+34最大能量護盾" : t)));
    expect(merged.map(({ x, y, w, h }) => [x, y, w, h])).toEqual(big.map(({ x, y, w, h }) => [x, y, w, h]));
  });
  it("補讀的行不在同一處、仍漏數字、或是別條詞綴 → 保留原本那行", () => {
    const bad = [L("+最大能量護盾", 100)];
    for (const alt of [L("+34最大能量護盾", 130), L("+34最大能量護盾", 100, 400), L("+最大能量護盾", 100), L("+34最大生命", 100)]) {
      expect(mergeReread(bad, [alt], zh), alt.text).toEqual(bad);
    }
    expect(mergeReread(bad, [L("+34最大能量護盾", 102, 3)], zh)[0].text).toBe("+34最大能量護盾");
  });
});

describe("比對結果", () => {
  it("補讀後:第二組是 T5(31–35),不再是 T1", () => {
    const r = ok(mergeReread(big, one, zh));
    expect(r.groups).toHaveLength(3);
    expect(r.groups.map((g) => g.numberMissing)).toEqual([undefined, undefined, undefined]);
    const c = r.groups[1].candidates;
    expect(c).toHaveLength(1);
    expect(c[0].tier).toBe(5);
    expect(c[0].ranges).toEqual([[31, 35]]);
  });
  it("補讀也讀不到:該組標 numberMissing,其他組不標", () => {
    // 快照原樣(護 另外被讀成 頀)與回報者畫面上的讀法
    for (const lines of [big, big.map((l) => ({ ...l, text: l.text.replace("頀", "護") }))]) {
      const r = ok(lines);
      expect(r.groups.map((g) => g.numberMissing)).toEqual([undefined, true, undefined]);
      expect(r.groups[1].candidates.length).toBeGreaterThan(1);
    }
  });
  it("短詞綴只剩正負號也對得上文字(數值空的)", () => {
    for (const t of ["+最大生命", "+最大魔力", "+護甲值", "+%火焰抗性", "+精魂"]) {
      const m = matchLine(t, data);
      expect(m?.values, t).toEqual([]);
      expect(m!.hits[0].info.skeleton, t).toBe(`#${t.slice(1)}`);
    }
  });
});

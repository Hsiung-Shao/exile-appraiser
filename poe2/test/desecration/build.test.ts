/**
 * exile-appraiser(WP-R):`scripts/build-desecration-tiers.mjs` 的產物 vs poenavi 產物抽樣。
 *
 * fixtures/poenavi-sample.json = poenavi `data/poetore/poe2/desecration_tiers.json`(PoB2 revision ce566eac…)
 * 抽 35 條(三個 pool + 多 part + 極性翻轉 + poenavi 解析不到範圍的幾條);日文文字已移除,profile 改以
 * `category|tags` 為鍵(profile id 是排序序號,兩邊 PoB 版本不同時序號會漂)。
 *
 * 本產物是 PoB2 1.0 資料(2026-12-13 起 `--git`),poenavi 抽樣是 0.5 時期,允許的差異(逐條列在下面,新增差異一律紅):
 * - profile 鍵:去掉不影響擲出權重的 `*_basetype` tag(1.0 才有)後,只比兩邊都有的(1.0 多了符鍛底材、陷阱、新種類)。
 * - CHANGED_IN_1_0:1.0 刪掉 / 改了的詞綴。
 * - RANGES_RESOLVED_HERE:poenavi 用 GGG trade2 文字當模板,單複數/措辭不同就解析不到(ranges = null);
 *   本產生器改用 EE2 `ref`,對不上再試同一 stat 的其他英文 matcher、並把跨兩行的模板接回 → 解得出來。
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { DATA_DIR } from "../vitest.setup";
import type { DesecrationTiers } from "@/desecration";

interface SampleEntry {
  mod_id: string;
  pool: string;
  type: string;
  group: string;
  required_level: number;
  profile_tiers: Record<string, number>;
  parts: Array<{ stat_hash: string; ranges: number[][] | null; direction?: string }>;
}

const tiers = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, "desecration", "tiers.json"), "utf8"),
) as DesecrationTiers;
const sample = JSON.parse(
  fs.readFileSync(path.join(__dirname, "fixtures", "poenavi-sample.json"), "utf8"),
) as { entries: SampleEntry[] };

const profileKey = new Map(
  tiers.profiles.map((p) => [p.id, `${p.category}|${p.tags.filter((t) => !t.endsWith("_basetype")).join(",")}`]),
);
const ourKeys = new Set(profileKey.values());
const theirKeys = new Set(sample.entries.flatMap((s) => Object.keys(s.profile_tiers)));

/** 抽樣與 1.0 資料的差異,全部列在這裡 */
const CHANGED_IN_1_0 = [
  "AbyssModJewelPrefixPoisonChanceAndMagnitude:本產物沒有這條",
  "AddedColdDamage1[quiver|default,quiver]:poenavi T9 ≠ 本產物 T8",
  "FireDamagePrefixOnTwoHandWeapon2___:本產物沒有這條",
  'JewelMinionPhysicalDamageReduction.parts:poenavi [["3119612865",[[6,16]],null]] ≠ 本產物 [["3119612865",[[9,12]],null]]',
];
const byId = new Map(tiers.entries.map((e) => [e.mod_id, e]));

/** poenavi 解析不到、這裡解得出來的(理由見檔頭) */
const RANGES_RESOLVED_HERE = new Map<string, string>([
  ["JewelManaonKill", "poenavi 的 trade2 模板帶「 (Jewel)」尾綴,對不上 PoB 文字;EE2 ref「Recover #% of maximum Mana on Kill」對得上"],
  ["AbyssModHelmAmanamuSuffixSpiritReservationEfficiency", "ref 多了「of Skills」,改用同 stat 的 matcher「#% increased Spirit Reservation Efficiency」"],
  ["AbyssModFocusKurgalSuffixChanceForAdditionalInfusion", "模板跨兩行、PoB 拆成兩段文字 → 接回一段後 fullmatch"],
]);

describe("desecration tiers.json 產物", () => {
  it("版本鎖與統計(PoB2 1.0 資料:1722 條、三 pool 240/30/1452)", () => {
    // 第 22 步:schema 2 = parts 多了 `text.enVariants`(英文客戶端 OCR);其餘欄位與 schema 1 相同
    expect(tiers.schema).toBe(2);
    expect(tiers.source.pob2Version).toBe("0.27.0");
    expect(tiers.source.pob2Commit).toBe("6574fa59306412899a6b834c8148539719638bf6");
    expect(Object.keys(tiers.source.files)).toContain("Data/ModVeiled.lua");
    expect(tiers.entries.length).toBe(1722);
    const pools: Record<string, number> = {};
    for (const e of tiers.entries) pools[e.pool] = (pools[e.pool] ?? 0) + 1;
    expect(pools).toEqual({
      desecration_exclusive: 240,
      desecration_exclusive_jewel: 30,
      normal: 1452,
    });
    expect(tiers.diagnostics.rows_with_unparsed_parts).toEqual([
      // 上游匯出把數值寫成 `{0:+%}`(範圍未知,只靠文字比對)
      "AbyssModShieldUlamanSuffixLightningTakenAsPhysAndGlancingWhileActiveBlocking",
      // 另一個 stat 上游是空字串(另一半照收)
      "AbyssModTrapKurgalSuffixTrapCooldownRecoveryRate",
    ]);
    expect(tiers.profiles.length).toBe(528);
  });

  it(`poenavi 抽樣 ${sample.entries.length} 條:pool / type / required_level / 共有 profile 的 Tier / ranges 一致`, () => {
    expect(sample.entries.length).toBeGreaterThanOrEqual(20);
    const problems: string[] = [];
    let tierChecks = 0;
    let skippedProfiles = 0;
    for (const s of sample.entries) {
      const e = byId.get(s.mod_id);
      if (!e) {
        problems.push(`${s.mod_id}:本產物沒有這條`);
        continue;
      }
      for (const f of ["pool", "type", "group", "required_level"] as const) {
        if (e[f] !== s[f]) problems.push(`${s.mod_id}.${f}:poenavi ${s[f]} ≠ 本產物 ${e[f]}`);
      }
      const ours = Object.fromEntries(
        Object.entries(e.profile_tiers).map(([id, t]) => [profileKey.get(id)!, t]),
      );
      for (const [key, t] of Object.entries(s.profile_tiers)) {
        if (!ourKeys.has(key)) {
          skippedProfiles++;
          continue;
        }
        tierChecks++;
        if (ours[key] !== t) problems.push(`${s.mod_id}[${key}]:poenavi T${t} ≠ 本產物 T${ours[key]}`);
      }
      for (const [key, t] of Object.entries(ours)) {
        if (theirKeys.has(key) && !(key in s.profile_tiers) && !/_spell_mods/.test(key)) {
          problems.push(`${s.mod_id}[${key}]:本產物多出 T${t}`);
        }
      }
      const theirs = JSON.stringify(s.parts.map((p) => [p.stat_hash, p.ranges, p.direction ?? null]));
      const mine = JSON.stringify(e.parts.map((p) => [p.stat_hash, p.ranges, p.direction ?? null]));
      if (theirs !== mine) {
        if (RANGES_RESOLVED_HERE.has(s.mod_id)) {
          expect(s.parts.every((p) => p.ranges === null)).toBe(true);
          expect(e.parts.every((p) => p.ranges !== null)).toBe(true);
        } else {
          problems.push(`${s.mod_id}.parts:poenavi ${theirs} ≠ 本產物 ${mine}`);
        }
      }
    }
    expect(problems).toEqual(CHANGED_IN_1_0);
    expect(tierChecks).toBeGreaterThan(200);
    expect(skippedProfiles).toBe(890); // 只有 poenavi 有的 profile(0.5 的底材 tag 組合)
  });

  // 失敗代表:PoB2 還沒匯出 1.0.1 的數值 → 新數值推成別的階級或「範圍外」
  it("VALUE_FIXES:法術 / 元素 / 混沌傷害 22 條改用 GGPK 1.0.1.1 的範圍,各階首尾相接", () => {
    const fixes = (tiers.source as unknown as { valueFixes: { gameVersion: string; mods: string[] } }).valueFixes;
    expect(fixes.gameVersion).toBe("1.0.1.1");
    expect(fixes.mods).toHaveLength(22);
    const rangeOf = (id: string) => byId.get(id)!.parts.map((p) => p.ranges);
    expect([1, 2, 3, 4, 5, 6].map((i) => rangeOf(`SpellDamage${i}`)[0]![0])).toEqual([[14, 18], [19, 23], [24, 28], [29, 34], [35, 41], [42, 48]]);
    for (const el of ["Fire", "Cold", "Lightning", "Chaos"]) {
      expect([1, 2, 3, 4].map((i) => rangeOf(`${el}DamagePercent${i}`)[0]![0]), el).toEqual([[12, 14], [15, 18], [19, 23], [24, 28]]);
    }
  });

  it("第 22 步:text.enVariants = 同一 en stats 列的其他英文寫法(negate 相對 text.en;293 個模板 / 310 個寫法)", () => {
    const byTemplate = new Map<string, Array<{ text: string; negate?: true }>>();
    let parts = 0;
    for (const e of tiers.entries) {
      for (const p of e.parts) {
        expect(p.text.en.trim(), e.mod_id).not.toBe("");
        if (!p.text.enVariants) continue;
        parts++;
        expect(p.text.enVariants.length, e.mod_id).toBeGreaterThan(0);
        for (const v of p.text.enVariants) {
          expect(v.text, e.mod_id).not.toBe(p.text.en);
          expect(v.text.trim(), e.mod_id).not.toBe("");
        }
        byTemplate.set(p.text.en, p.text.enVariants);
      }
    }
    const all = [...byTemplate.values()].flat();
    expect(parts).toBe(1042);
    expect(byTemplate.size).toBe(293);
    expect(all.length).toBe(310);
    expect(all.filter((v) => v.negate).length).toBe(266);
    // 極性:`text.en` 是翻轉後的 `#% reduced Attack Speed` → `#% increased Attack Speed` 是反向寫法
    const e = tiers.entries.find((x) => x.mod_id === "AbyssModAllMacesKurgalPrefixIncreasedPhysicalDamageReducedAttackSpeed")!;
    expect(e.parts[0].text.en).toBe("#% reduced Attack Speed");
    expect(e.parts[0].text.enVariants).toEqual([{ text: "#% increased Attack Speed", negate: true }]);
    expect(e.parts[1].text.enVariants).toEqual([{ text: "#% reduced Physical Damage", negate: true }, { text: "No Physical Damage" }]);
  });

  it("三神專屬詞綴都標了神名(UI 顯示 pool 用)", () => {
    for (const e of tiers.entries) {
      if (e.pool === "desecration_exclusive") {
        expect(e.gods?.length, e.mod_id).toBe(1);
        expect(["ulaman", "amanamu", "kurgal"]).toContain(e.gods![0]);
      } else {
        expect(e.gods).toBeUndefined();
      }
    }
  });
});

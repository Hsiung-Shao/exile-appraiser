import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { tryParseTranslation } from "@/parser/stat-translations";
import { ModifierType } from "@/parser/modifiers";
import { setupTests } from "./vitest.setup";
import { init } from "@/assets/data";

/**
 * 全量逐條往返(PoE1 同名測試的 PoE2 版,2026-12-12):stats.ndjson 每一條詞綴的每一個寫法代入數值後丟回真的解析器,
 * 對每一種交易站 id 類型都要解析得到、解析回同一條、只送自己的 id。
 * pseudo id 不從物品解析,不測。第一次跑就是 0 缺口,所以不留已知清單。
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.resolve(HERE, "../../data/poe2");
interface Stat { ref: string; matchers: Array<{ string: string; advanced?: string }>; trade: { ids: Record<string, string[]> | null } }
const bare = (id: string) => id.replace(/^\{[^}]*\}/, "");
const TYPES = new Set<string>(Object.values(ModifierType));

async function sweep(lang: "en" | "cmn-Hant") {
  setupTests({ language: lang } as never);
  await init(lang);
  const rows = fs.readFileSync(path.join(DATA, lang, "stats.ndjson"), "utf8").split(/\r?\n/).filter((l) => l.trim())
    .flatMap((l) => { const r = JSON.parse(l); return (r.stats ?? [r]) as Stat[]; });
  const owners = new Map<string, Set<string>>();
  for (const s of rows) {
    for (const id of Object.values(s.trade?.ids ?? {}).flat()) (owners.get(bare(id)) ?? owners.set(bare(id), new Set()).get(bare(id))!).add(s.ref);
  }
  const gaps: Record<string, string> = {};
  let checked = 0;
  for (const s of rows) {
    for (const type of Object.keys(s.trade?.ids ?? {}).filter((t) => t !== "pseudo" && TYPES.has(t))) {
      for (const text of (s.matchers ?? []).map((m) => m.advanced ?? m.string)) {
        checked++;
        const key = `${lang}|${type}|${s.ref}|${text}`;
        const got = tryParseTranslation({ string: text.replace(/#/g, "13"), unscalable: false } as never, type as ModifierType, undefined);
        if (!got) { gaps[key] = "unparsed"; continue; }
        if (got.stat.ref !== s.ref) { gaps[key] = `other: ${got.stat.ref}`; continue; }
        const foreign = new Set((got.stat.trade.ids?.[type] ?? []).map(bare).filter((id) => !owners.get(id)?.has(s.ref)).flatMap((id) => [...(owners.get(id) ?? [])]));
        if (foreign.size) gaps[key] = `mixed: ${[...foreign].sort().join(" ; ")}`;
      }
    }
  }
  return { gaps, checked };
}

describe("全量逐條往返(PoE2):每條詞綴的每個寫法都解析回自己、只送自己的 id", () => {
  it("兩語都沒有缺口", async () => {
    const found: Record<string, string> = {};
    for (const lang of ["en", "cmn-Hant"] as const) {
      const { gaps, checked } = await sweep(lang);
      expect(checked).toBeGreaterThan(5000);
      Object.assign(found, gaps);
    }
    expect(found).toEqual({});
  }, 120000);

  it("1.0 進階複製在名稱後加「(...)」(GitHub issue #124):選項型與帶名稱範圍的寫法都仍解析回自己", async () => {
    const bad: string[] = [];
    let checked = 0;
    for (const lang of ["en", "cmn-Hant"] as const) {
      setupTests({ language: lang } as never);
      await init(lang);
      for (const l of fs.readFileSync(path.join(DATA, lang, "stats.ndjson"), "utf8").split(/\r?\n/).filter((x) => x.trim())) {
        const r = JSON.parse(l);
        for (const s of r.stats ?? [r]) {
          const type = Object.keys(s.trade?.ids ?? {}).find((t) => t !== "pseudo" && TYPES.has(t));
          if (!type) continue;
          for (const m of s.matchers) {
            const named = m.advanced?.replace(/[(（][^()（）#]+[-~][^()（）#]+[)）]/g, "(...)");
            const text = named && named !== m.advanced ? named : s.trade.option && !m.string.includes("#") ? `${m.string}(...)` : undefined;
            if (!text) continue;
            checked++;
            const got = tryParseTranslation({ string: text.replace(/#/g, "13"), unscalable: false } as never, type as ModifierType, undefined);
            // 選項型只比句子:遊戲本身同字的天賦(復仇 ×3…)分不出值,是已知限制
            if (got?.stat.ref !== s.ref || (got?.translation.value !== m.value && got?.translation.string !== m.string)) bad.push(`${lang}|${s.ref}|${text} → ${got?.stat.ref}=${got?.translation.value}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1500);
    expect(bad).toEqual([]);
  }, 120000);
});

// 失敗代表:資料裡多一個空白的句子(上游帶來的)又對不到遊戲印的文字;上面的往返拿資料比資料,抓不到這種(GitHub issue #222)
describe('換行前後與頭尾的空白不影響認詞綴', () => {
  it('每條多行或帶空白的詞綴:整理過、換行前多空白、換行後多空白三種印法都認得同一條', async () => {
    const bad: string[] = []
    let checked = 0
    for (const lang of ['en', 'cmn-Hant'] as const) {
      setupTests({ language: lang } as never)
      await init(lang)
      for (const l of fs.readFileSync(path.join(DATA, lang, 'stats.ndjson'), 'utf8').split(/\r?\n/).filter(x => x.trim())) {
        const r = JSON.parse(l)
        for (const s of (r.stats ?? [r]) as Stat[]) {
          const type = Object.keys(s.trade?.ids ?? {}).find(t => t !== 'pseudo')
          if (!type) continue
          for (const m of s.matchers) {
            const raw = m.advanced ?? m.string
            const tidy = raw.replace(/[ \t\r]*\n[ \t\r]*/g, '\n').trim()
            if (tidy === raw && !raw.includes('\n')) continue
            const parse = (string: string) => tryParseTranslation({ string: string.replace(/#/g, '13'), unscalable: false }, type as ModifierType, undefined)?.stat.ref
            const want = parse(raw)
            if (!want) continue // 原句本來就認不得(一行超過 4 個數字)由上面的往返管
            checked++
            for (const text of [tidy, tidy.replace(/\n/g, ' \n'), tidy.replace(/\n/g, '\n ')]) {
              if (parse(text) !== want) bad.push(`${lang}|${s.ref}|${JSON.stringify(text)} → ${parse(text)}`)
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(300)
    expect(bad).toEqual([])
  }, 120000)
})

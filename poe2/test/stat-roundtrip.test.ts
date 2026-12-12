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
});

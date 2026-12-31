import * as fs from "node:fs";
import * as path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { selectModCount } from "@exile-appraiser/core/games/mod-count";
import { init } from "@/assets/data";
import { parseClipboard } from "@/parser";
import { createPresets, createTradeRequest } from "../../../../src/index";
import { setupTests } from "../../../vitest.setup";

// 「詞綴數量」條件(2026-12-31 使用者要求:只查 6 條詞綴的換界石)。
const OPTS = {
  league: "Standard", realm: "intl" as const, clientLanguage: "cmn-Hant" as const, searchStatRange: 10,
  currency: null, collapseListings: "api" as const, activateStockFilter: false, merchantOnly: false,
};
const read = (f: string) => fs.readFileSync(path.join(__dirname, "../../../docs", f), "utf8").replace(/\r\n/g, "\n");
const WAYSTONE = read("report-waystone-t15-1.0.cmn-Hant.txt");
const TABLET = read("issue-158.cmn-Hant.txt");

function build(text: string) {
  const item = parseClipboard(text)._unsafeUnwrap();
  const { presets } = createPresets(item, OPTS as any);
  const rows = presets.map((p) => p.stats.filter((s) => s.modCount));
  const query = () => JSON.stringify(createTradeRequest(presets[0], item));
  return { presets, rows, query };
}

beforeAll(async () => {
  setupTests();
  await init("cmn-Hant");
});

describe("詞綴數量", () => {
  it("6 條詞綴的換界石:每個 preset 一列、預設不勾也不送", () => {
    const { rows, query } = build(WAYSTONE);
    for (const r of rows) {
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ disabled: true, roll: { value: 6, min: 6 }, modCount: { kind: "all", counts: { all: 6, prefix: 3, suffix: 3 } } });
    }
    expect(query()).not.toContain("pseudo_number_of");
  });
  it("勾選 / 填最大 / 換前綴 → 送對應的偽屬性", () => {
    const { rows, query } = build(WAYSTONE);
    const f = rows[0][0];
    f.disabled = false;
    f.roll!.max = 7;
    const sent = () => JSON.parse(query()).query.stats.flatMap((g: any) => g.filters).filter((x: any) => x.id.includes("number_of"));
    expect(sent()).toEqual([{ id: "pseudo.pseudo_number_of_affix_mods", value: { min: 6, max: 7 }, disabled: false }]);
    selectModCount(f, "prefix");
    expect(sent()).toEqual([{ id: "pseudo.pseudo_number_of_prefix_mods", value: { min: 3 }, disabled: false }]);
  });
  it("固定詞綴不算(碑牌 2 前 2 後)", () => {
    expect(build(TABLET).rows[0][0].modCount!.counts).toEqual({ all: 4, prefix: 2, suffix: 2 });
  });
  it("未鑑定 / 普通 / 傳奇沒有這列", () => {
    expect(build(WAYSTONE + "--------\n未鑑定\n").rows.flat()).toEqual([]);
    expect(build("物品種類: 換界石\n稀有度: 普通\n換界石（階級 15）\n--------\n物品等級: 80\n").rows.flat()).toEqual([]);
  });
});

import { init } from "@/assets/data";
import { ItemCategory } from "@/parser";
import { ModifierType, StatCalculated } from "@/parser/modifiers";
import { __testExports } from "@/parser/Parser";
import { createTestItem, makeCalcStat } from "@specs/helper";
import { setupTests } from "@specs/vitest.setup";
import { beforeEach, describe, expect, it } from "vitest";

describe("determineAugments", () => {
  beforeEach(async () => {
    setupTests();
    await init("en");
  });

  it("should return correct baseTypes", () => {
    const expectedRef = ["Greater Iron Rune", "Greater Iron Rune"];

    const result = __testExports.determineAugments(
      [makeCalcStat("#% increased Physical Damage", 36, ModifierType.Augment)],
      ItemCategory.Bow,
      2,
    );

    expect(result.map((augment) => augment.refName)).toEqual(expectedRef);
  });

  it("Works for one item", () => {
    const expectedRef = ["Lesser Storm Rune"];

    const result = __testExports.determineAugments(
      [makeCalcStat("#% to Lightning Resistance", 10, ModifierType.Augment)],
      ItemCategory.Helmet,
      2,
    );

    expect(result.map((augment) => augment.refName)).toEqual(expectedRef);
  });

  it("handles range mods correctly", () => {
    const statCalcs = [
      {
        stat: {
          ref: "Adds # to # Lightning Damage",
          better: 1,
          matchers: [
            {
              string: "Adds # to # Lightning Damage",
            },
          ],
          trade: {
            ids: {
              explicit: ["explicit.stat_3336890334"],
              fractured: ["fractured.stat_3336890334"],
              enchant: ["enchant.stat_3336890334"],
              rune: ["rune.stat_3336890334"],
              desecrated: ["desecrated.stat_3336890334"],
              crafted: ["crafted.stat_3336890334"],
            },
          },
          id: "local_minimum_added_lightning_damage",
        },
        type: "rune",
        sources: [
          {
            modifier: {
              info: {
                type: "rune",
                tags: [],
              },
              stats: [
                {
                  stat: {
                    ref: "Adds # to # Lightning Damage",
                    better: 1,
                    matchers: [
                      {
                        string: "Adds # to # Lightning Damage",
                      },
                    ],
                    trade: {
                      ids: {
                        explicit: ["explicit.stat_3336890334"],
                        fractured: ["fractured.stat_3336890334"],
                        enchant: ["enchant.stat_3336890334"],
                        rune: ["rune.stat_3336890334"],
                        desecrated: ["desecrated.stat_3336890334"],
                        crafted: ["crafted.stat_3336890334"],
                      },
                    },
                    id: "local_minimum_added_lightning_damage",
                  },
                  translation: {
                    string: "Adds # to # Lightning Damage",
                  },
                  roll: {
                    unscalable: false,
                    dp: false,
                    value: 15.5,
                    min: 15.5,
                    max: 15.5,
                  },
                },
              ],
            },
            stat: {
              stat: {
                ref: "Adds # to # Lightning Damage",
                better: 1,
                matchers: [
                  {
                    string: "Adds # to # Lightning Damage",
                  },
                ],
                trade: {
                  ids: {
                    explicit: ["explicit.stat_3336890334"],
                    fractured: ["fractured.stat_3336890334"],
                    enchant: ["enchant.stat_3336890334"],
                    rune: ["rune.stat_3336890334"],
                    desecrated: ["desecrated.stat_3336890334"],
                    crafted: ["crafted.stat_3336890334"],
                  },
                },
                id: "local_minimum_added_lightning_damage",
              },
              translation: {
                string: "Adds # to # Lightning Damage",
              },
              roll: {
                unscalable: false,
                dp: false,
                value: 15.5,
                min: 15.5,
                max: 15.5,
              },
            },
            contributes: {
              value: 15.5,
              min: 15.5,
              max: 15.5,
            },
          },
        ],
      },
    ] as unknown as StatCalculated[];
    const result = __testExports.determineAugments(
      statCalcs,
      ItemCategory.Bow,
      1,
    );

    expect(result).toHaveLength(1);
    expect(result[0].refName).toEqual("Greater Storm Rune");
  });

  // 1.0.0.1:交易站拿掉了「Idols socketed in this item gain the benefits of their Bonded modifiers」的 rune id
  // (規則 P4 跟著移除)→ 認不出是哪個神像,但不能讓整件物品解析失敗(原本 trade.ids.rune[0] 直接丟例外)
  it("works for bonded augments", () => {
    const expectedRef: string[] = [];

    const result = __testExports.determineAugments(
      [
        makeCalcStat(
          "Idols socketed in this item gain the benefits of their Bonded modifiers",
          1,
          ModifierType.Augment,
        ),
      ],
      ItemCategory.Gloves,
      2,
    );
    expect(result.map((augment) => augment.refName)).toEqual(expectedRef);
  });
});

// exile-appraiser: 上游的 BFS(modifiedBfs)2026-12-24 換成「插槽數內加總剛好相等」的搜尋;同一組案例改用真實數值
describe("determineAugments:組合的偏好", () => {
  beforeEach(async () => {
    setupTests();
    await init("en");
  });

  // 武術武器鐵符文 14 / 16 / 18 / 20
  it.each([
    [36, 2, ["Greater Iron Rune", "Greater Iron Rune"]],
    [40, 2, ["Perfect Iron Rune", "Perfect Iron Rune"]],
    [20, 2, ["Perfect Iron Rune"]],
    [19, 2, []],
    [36, 1, []],
    [50, 3, ["Greater Iron Rune", "Greater Iron Rune", "Lesser Iron Rune"]],
  ])("%s increased physical in %s sockets", (value, sockets, expected) => {
    const result = __testExports.determineAugments(
      [makeCalcStat("#% increased Physical Damage", value, ModifierType.Augment)],
      ItemCategory.Bow,
      sockets,
    );
    expect(result.map((augment) => augment.refName)).toEqual(expected);
  });
});

describe("parseAugmentSockets", () => {
  beforeEach(async () => {
    setupTests();
    await init("en");
  });

  it("should skip for items without sockets", () => {
    const item = createTestItem();

    const result = __testExports.parseAugmentSockets([], item);
    expect(result).toEqual("PARSER_SKIPPED");
  });

  it.each([
    [["Sockets: S"], 1],
    [["Sockets: S S"], 2],
    [["Sockets: S S S"], 3],
    [["Sockets: S S S S"], 4],
    [["Sockets: S S S S S"], 5],
  ])(
    "%#. should add correct augment socket count(%o -> %o)",
    (lines, expected) => {
      const item = createTestItem();
      item.category = ItemCategory.Gloves;

      const result = __testExports.parseAugmentSockets(lines, item);
      expect(result).toEqual("SECTION_PARSED");
      expect(item.augmentSockets?.normal).toEqual(1);
      expect(item.augmentSockets?.empty).toEqual(0);
      expect(item.augmentSockets?.current).toEqual(expected);
      expect(
        item.augmentSockets?.augments.every((v) => v === null),
      ).toBeTruthy();
      expect(item.augmentSockets?.augments.length).toEqual(expected);
    },
  );

  it("should add sockets on non-socket section", () => {
    const item = createTestItem();
    item.category = ItemCategory.Gloves;

    const result = __testExports.parseAugmentSockets(["text"], item);
    expect(result).toEqual("SECTION_SKIPPED");
    expect(item.augmentSockets?.normal).toEqual(1);
    expect(item.augmentSockets?.empty).toEqual(1);
    expect(item.augmentSockets?.current).toEqual(0);
    expect(item.augmentSockets?.augments.every((v) => v === null)).toBeTruthy();
    expect(item.augmentSockets?.augments.length).toEqual(1);
  });
});

describe("applyAugmentSockets", () => {
  beforeEach(async () => {
    setupTests();
    await init("en");
  });

  it("should do nothing on item without sockets", () => {
    const item = createTestItem();

    __testExports.applyAugmentSockets(item);
    expect(item).toEqual(createTestItem());
  });

  it("should set empty on item with no augment stats", () => {
    const item = createTestItem();
    item.category = ItemCategory.Gloves;
    item.augmentSockets = {
      empty: 0,
      current: 2,
      normal: 2,
      augments: [null, null],
    };

    __testExports.applyAugmentSockets(item);
    expect(item.augmentSockets.empty).toEqual(2);
    expect(item.augmentSockets.current).toEqual(2);
    expect(item.augmentSockets.normal).toEqual(2);
    expect(item.augmentSockets.augments.every((v) => v === null)).toBeTruthy();
  });

  it("should apply correct augment to item", () => {
    const item = createTestItem();
    item.category = ItemCategory.Bow;
    item.augmentSockets = {
      empty: 0,
      current: 2,
      normal: 2,
      augments: [null, null],
    };

    const stat = makeCalcStat(
      "#% increased Physical Damage",
      18,
      ModifierType.Augment,
    );
    item.statsByType = [stat];
    item.newMods = [
      {
        info: {
          type: ModifierType.Augment,
          tags: [],
        },
        stats: [stat.sources[0].stat],
      },
    ];

    __testExports.applyAugmentSockets(item);
    expect(item.augmentSockets.empty).toEqual(1);
    expect(item.augmentSockets.current).toEqual(2);
    expect(item.augmentSockets.normal).toEqual(2);
    expect(item.augmentSockets.augments[0]?.refName).toEqual(
      "Greater Iron Rune",
    );
    expect(item.augmentSockets.augments[1]).toBeNull();
  });

  it("should apply multiple different augments to item", () => {
    const item = createTestItem();
    item.category = ItemCategory.Bow;
    item.augmentSockets = {
      empty: 0,
      current: 2,
      normal: 2,
      augments: [null, null],
    };

    const stat1 = makeCalcStat(
      "#% increased Physical Damage",
      18,
      ModifierType.Augment,
    );
    const stat2 = makeCalcStat(
      "Bow Attacks fire # additional Arrows",
      1,
      ModifierType.Augment,
    );
    item.statsByType = [stat1, stat2];
    item.newMods = [
      {
        info: {
          type: ModifierType.Augment,
          tags: [],
        },
        stats: [stat1.sources[0].stat, stat2.sources[0].stat],
      },
    ];

    __testExports.applyAugmentSockets(item);
    expect(item.augmentSockets.empty).toEqual(0);
    expect(item.augmentSockets.current).toEqual(2);
    expect(item.augmentSockets.normal).toEqual(2);
    expect(
      item.augmentSockets.augments.some(
        (i) => i?.refName === "Greater Iron Rune",
      ),
    ).toBeTruthy();
    expect(
      item.augmentSockets.augments.some(
        (i) => i?.refName === "Countess Seske's Rune of Archery",
      ),
    ).toBeTruthy();
  });

  it("should join multiline augments", () => {
    const item = createTestItem();
    item.category = ItemCategory.Staff;
    item.augmentSockets = {
      empty: 0,
      current: 2,
      normal: 2,
      augments: [null, null],
    };

    const stat1 = makeCalcStat(
      "Meta Skills gain #% increased Energy",
      40,
      ModifierType.Augment,
    );
    const stat2 = makeCalcStat(
      "#% increased Spirit",
      -25,
      ModifierType.Augment,
    );
    const stat3 = makeCalcStat(
      "#% increased Mana Regeneration Rate",
      20,
      ModifierType.Augment,
    );
    item.statsByType = [stat1, stat2, stat3];
    item.newMods = [
      {
        info: {
          type: ModifierType.Augment,
          tags: [],
        },
        stats: [
          stat1.sources[0].stat,
          stat2.sources[0].stat,
          stat3.sources[0].stat,
        ],
      },
    ];

    __testExports.applyAugmentSockets(item);
    expect(item.augmentSockets.empty).toEqual(0);
    expect(item.augmentSockets.current).toEqual(2);
    expect(item.augmentSockets.normal).toEqual(2);
    expect(
      item.augmentSockets.augments.some(
        (i) => i?.refName === "Idol of the Martyr",
      ),
    ).toBeTruthy();
    expect(
      item.augmentSockets.augments.some(
        (i) => i?.refName === "Lesser Inspiration Rune",
      ),
    ).toBeTruthy();
  });

  it("should handle bonded mods", () => {
    const item = createTestItem();
    item.category = ItemCategory.BodyArmour;
    item.augmentSockets = {
      empty: 1,
      current: 1,
      normal: 2,
      augments: [null, null],
    };

    const Bonded = makeCalcStat(
      "Bonded: #% to Quality of all Skills",
      5,
      ModifierType.Augment,
    );
    const nonBonded = makeCalcStat(
      "Idols socketed in this item gain the benefits of their Bonded modifiers",
      1,
      ModifierType.Augment,
    );
    item.statsByType = [Bonded, nonBonded];
    item.newMods = [
      {
        info: {
          type: ModifierType.Augment,
          tags: [],
        },
        stats: [Bonded.sources[0].stat, nonBonded.sources[0].stat],
      },
    ];

    // 1.0.0.1 起 nonBonded 那條沒有 rune id(見上一段的 works for bonded augments):不丟例外,神像認不出來
    expect(() => __testExports.applyAugmentSockets(item)).not.toThrow();
    expect(item.augmentSockets.normal).toEqual(2);
    expect(item.augmentSockets.augments).toHaveLength(2);
  });
});

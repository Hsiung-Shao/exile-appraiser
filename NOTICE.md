# 第三方授權聲明 / Third-party notices

本專案(ExileAppraiser / 流亡鑑價)以 MIT 授權釋出(見 `LICENSE`)。以下元件之程式碼或資料被逐檔複製、
修改後併入本專案;各自的授權全文放在 `LICENSES/`。

| 元件 | 用途 | 授權 | 來源 |
|---|---|---|---|
| Awakened PoE Trade(SnosMe)與其繁中 fork awakened-poe-trade-zh-TW(Hsiung-Shao) | PoE1 剪貼簿 parser、篩選器、交易查詢組裝、`data/poe1/*` 資料檔、Vue 篩選器元件、聊天指令 / 倉庫搜尋熱鍵(`main/src/text-box.ts`、`renderer/src/web/settings/tabs/Chat.vue`、`ipc/reserved-hotkeys.ts`)、倉庫頁籤捲動 Ctrl + 滾輪(`main/src/stash-scroll.ts`)、查價面板通貨價格區與堆疊價值(`poe1/src/web/price-check/trends/PriceTrend.vue`、`expected-value/StackValue.vue`) | MIT | https://github.com/SnosMe/awakened-poe-trade 、https://github.com/Hsiung-Shao/awakened-poe-trade-zh-TW |
| Exiled Exchange 2(Kvan7)與其繁中 fork Exiled-Exchange-2-zh-TW(Hsiung-Shao) | PoE2 剪貼簿 parser、篩選器、交易查詢組裝、`data/poe2/*` 資料檔(`trade/` 快照除外)、Vue 查價元件(含通貨價格區 `trends/PriceTrend.vue`、`stack-value/StackValue.vue`、`ui/CoreCurrencyImg.vue`,及 PoE1 通貨價格區的成交量區塊、PoE1 查價結果懸停浮窗 `poe1/src/web/price-check/trade/{TooltipItem.vue,TradeItem.vue,display-item.ts}` 的移植改寫)與 `renderer/public/images` 的 PoE2 圖示 | MIT | https://github.com/Kvan7/Exiled-Exchange-2 、https://github.com/Hsiung-Shao/Exiled-Exchange-2-zh-TW |
| PoENavi(Buri) | 設計參考:PoE1/PoE2 一體化查價流程、容差選單、限流與未解析詞綴呈現方式;另 `scripts/build-desecration-tiers.mjs` 逐段移植其 `scripts/build_poetore_poe2_desecration_tiers.py`(PoE2 褻瀆 Tier 資料表產生規則) | MIT | https://github.com/buri34/poenavi |
| Path of Building Community(PoE2 版) | `data/poe2/desecration/*` 由其 `Data/{ModItem,ModJewel,ModVeiled}.lua`、`Data/Bases/*.lua` 的詞綴 / 底材資料衍生 | MIT | https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2 |
| poe-disenchant-tool(deronek)與 @alserom 的 poe-dust gist | 拆粉排行:`data/dust/poe-dust.json`(由 `data/dust/poe-dust.js` 逐筆轉 JSON)的 goldCost / slots 與交叉比對用數值;數值最初由 @alserom 整理(https://gist.github.com/alserom/22bdd4106806cbd4f85a5cb8c4345c08) | MIT | https://github.com/deronek/poe-disenchant-tool |
| exile-leveling(HeartofPhos) | PoE1 章節助手:`data/poe1/campaign/guide.json` 的路線步驟(由 `seed/routes/act-*.txt` 以 `scripts/sync-campaign-guide.mjs` 轉出;區域 / 任務 / 頭目 / 獎勵名稱改取 GGPK),授權全文 `LICENSES/exile-leveling.MIT` | MIT | https://github.com/HeartofPhos/exile-leveling |
| Exile UI(Lailloken) | PoE1 倉庫價格疊層:`data/poe1/stash/layouts.json`(由 `data/global/[stash-ninja] tabs.json` 的碎片頁三子頁轉出)與格子換算規則(`core/src/stash/layout.ts`,移植自 `modules/stash-ninja.ahk`) | MIT | https://github.com/Lailloken/Exile-UI |

PoE2 祭祀面板價格(`core/src/ritual/`)的做法參考 portlek/scalpel-ritual-ninja(MIT,https://github.com/portlek/scalpel-ritual-ninja ),未使用其程式碼或資料;
`data/poe2/ritual/icons.json` 由 GGG 官方圖片 CDN 的物品圖示縮小而成(傳奇藥劑的空瓶取自遊戲檔)。

懸浮選單內建的密教速查表圖片 `renderer/public/cheatsheets/syndicate-3.29.webp` 由 El Rincón del Exiliado 產生
(https://pathofexile.elrincondelexiliado.com/syndicate ,圖上保留其來源標示 elrincondelexiliado.com/syndicate),
著作權屬原作者;該網站未標示授權條款。使用者可在懸浮選單改用自己匯入的圖片。

Path of Exile、遊戲內名詞、物品與相關資料為 Grinding Gear Games 所有。本專案與 GGG 無關,亦未獲其背書。
`core/src/speedrun/areas.ts` 的劇情區域 id 與名稱取自 RePoE 匯出的 GGPK WorldAreas 表(https://github.com/repoe-fork ,`scripts/sync-speedrun-areas.mjs` 產生)。
`renderer/public/images/poe2/` 的 PoE2 通貨圖示取自 GGG 官方圖片 CDN(web.poecdn.com,來源與雜湊見同資料夾 `SOURCE.json`)。

## koffi

呼叫 Windows user32 用的執行期套件(https://koffi.dev/),MIT License,Copyright (C) 2026 Niels Martignène。授權全文:`LICENSES/koffi.MIT`。

## 內建文字辨識(Windows,`resources/ocr/`)

- PP-OCRv6 small 偵測 / 辨識模型與字表(PaddlePaddle,https://huggingface.co/PaddlePaddle ,版本與雜湊見 `native/ocr/models.json`),Apache License 2.0。
- oar-ocr(https://github.com/greatv/oar-ocr),Apache License 2.0。授權全文:`LICENSES/oar-ocr.Apache-2.0`(上面的模型適用同一份條文)。
- ONNX Runtime(Copyright (c) Microsoft Corporation),MIT License。授權全文:`LICENSES/onnxruntime.MIT`。
- 其餘編入的 Rust 套件:授權全文在 `resources/ocr/THIRD-PARTY-LICENSES.txt`(建置時產生)。
- Microsoft Visual C++ 執行階段(`msvcp140*.dll`、`vcruntime140*.dll`),依 Visual Studio 可轉散發條款隨附。

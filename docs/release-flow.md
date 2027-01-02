# 發版流程(GitHub Releases + 自動更新)

自動更新由 `main/src/AppUpdater.ts`(electron-updater,GitHub provider;狀態機在 `updater-core.ts`)負責:
啟動後檢查一次、之後每 2 小時(第 34 步,原本 16 小時;已下載 / 下載中 / `--no-updates` / 開發模式不重新檢查,失敗只記 log),讀 `https://github.com/Hsiung-Shao/exile-appraiser/releases/latest` 的 `latest.yml`。
- **設定 `autoUpdate`(預設開,設定 › 啟動與更新)+ 安裝版**:檢查到新版就在背景下載 → 啟動與更新頁顯示「已下載 vX,下次開啟程式時自動更新」
  → **下次開啟程式**時顯示「正在更新至 vX,請先不要關機」→ 靜默安裝 → 自動重新開啟;結束程式時**不安裝**
  (2026-12-23 起;見下方「為什麼不在結束時安裝」);
  「立即重啟並更新」= `quitAndInstall(true, true)`(靜默安裝後自動啟動)。前提與取捨見 AppUpdater.ts 檔頭(2026-09-30 使用者裁定)。
- **`autoUpdate` 關**:原本的手動流程(有新版 → 按下載 → 按「重新啟動並安裝」,顯示安裝程式畫面)。
- **為什麼不在結束時安裝**(2026-12-23,使用者回報「捷徑指向的項目已變更或移至別處」):NSIS 先移走舊版再複製新版,結束程式後馬上關機
  會停在中間,兩版都不在(依安裝流程推論,沒有取得該使用者的記錄)。記錄在 `userData/pending_update.json`(版號、已試次數,安裝前先寫):
  同一版最多自動試 2 次、啟動後 30 秒內取回才裝、換遊戲的自我重新啟動(`--relaunched`)與 `--preview` 不裝。規則在 `main/src/startup-update.ts`。
  ⚠ **從 v0.8.5 以前更新到第一個含此修正的版本,仍是舊程式在結束時安裝**。exe 不見時重裝安裝檔即可,設定在 `%APPDATA%\exile-appraiser` 不受影響。
- portable 只顯示 Releases 連結(`not-supported`)。`--no-updates` 關閉檢查。

> ⚠ 發版與 `git push` 都是對外動作:**使用者明確說「發」才做**。版號、changelog、打包可以先備好。

## 一次性前置
1. 使用者在 GitHub 建立公開 repo `Hsiung-Shao/exile-appraiser`(`main/electron-builder.yml` 的 `publish` 已指向它)。
   沒有 repo / 沒有 Release 前,檢查會 404 → 狀態 `error`(`errorKind: not-found`),只寫 log、不彈窗。
2. 首次 commit + push 由使用者決定時機。

## 每次發版
1. 改 root、`main/package.json` 與各 workspace 的 `version`(`0.x.y` 語意版號:新功能升 minor、只有修正升 patch;見 CLAUDE.md 規則 4)
   → `npm run check-user-agent`(以實際 UA 打 GGG,必須全 200)。更新說明寫 `docs/release-notes/v<version>.md`(`--notes-file` 用它)。
2. `npm test`、`npm run typecheck` 全綠。
3. `npm run package`(先編譯內建辨識模組:要 Rust 1.95 + Visual Studio C++,第一次約 2 分鐘)→ 產物在 `main/dist/`(electron-builder 預設輸出目錄,`-p never` 不會上傳):
   - `ExileAppraiser-Setup-<version>.exe`(nsis,可就地更新)
   - `ExileAppraiser-Setup-<version>.exe.blockmap`(差分下載用)
   - `latest.yml`(electron-updater 讀的版本資訊;`path` 指向 Setup.exe,檔名必須與上傳的資產名一致)
   - `ExileAppraiser-<version>-portable.exe`
4. 乾淨機器裝一次(熱鍵 → 列表;intl / tw 各查一件)。
5. **等使用者說「發」**,才:
   ```bash
   gh release create v<version> --repo Hsiung-Shao/exile-appraiser --title "v<version>" --notes-file <notes.md> \
     main/dist/ExileAppraiser-Setup-<version>.exe \
     main/dist/ExileAppraiser-Setup-<version>.exe.blockmap \
     main/dist/ExileAppraiser-<version>-portable.exe \
     main/dist/latest.yml
   ```
   - 不要用 `--prerelease` / `--draft`:electron-updater 的 GitHub provider 預設只看正式 Release。
   - 四個檔缺一不可:少了 `latest.yml` 客戶端永遠看不到新版;少了 `.blockmap` 只是退回完整下載。
   - **Linux 測試版**(v0.9.14 起):另外上傳 `ExileAppraiser-<version>-linux-x64.AppImage`、`latest-linux.yml`、`install.sh`、`linux-beta-guide.md`(= `docs/linux.md`);打包方式見 `docs/linux.md`「建置」。
     之後每一版都要附 AppImage 與 `latest-linux.yml`,少了 Linux 版檢查更新會失敗。
6. 發完用舊版安裝檔驗一次:啟動與更新頁顯示「已下載 vX,下次開啟程式時自動更新」→ 托盤「結束」→ 再啟動會提示正在更新、關閉約一分鐘後自動開啟新版(從 v0.8.5 以前更新則是結束時就安裝)
   (右下角啟動提示第一行為「已更新至 vX,在背景執行中」)。
   ⚠ Release 建立後約 1 分鐘內,GitHub 的 `releases/latest` 可能仍回舊版(客戶端看到「沒有新版」),稍等再檢查。

## 舊 CPU 用的辨識引擎(改了 `native/ocr` 才要做)
沒有 AVX2 的電腦會從 Release `ocr-compat-<n>` 下載引擎(`main/src/ocr/compat-engine.ts`)。清單 `native/ocr/compat.json` 隨程式出貨,**對應的檔案要先上傳,程式才能發**。
1. `scripts/build-ocr-compat.mjs` 的 `ID` 加一 → `node scripts/build-ocr-compat.mjs`(舊的 Release 不要刪、不要換檔,舊版程式還在用)。
2. 使用者同意後上傳;**一定要 `--prerelease --latest=false`**,否則自動更新會把它當成最新版:
   ```bash
   gh release create ocr-compat-<n> --repo Hsiung-Shao/exile-appraiser --prerelease --latest=false \
     --title "ocr-compat-<n>" --notes "舊 CPU 用的辨識引擎,程式會自動下載,不需要手動安裝。" native/ocr/target/compat-dist/*.br
   ```

## 發版紀錄
- **v0.1.0**:首個公開版本(2026-09-30 重新發佈;舊的 v0.1.0 Release / tag 已刪除重建)。
- ~~v0.1.1(2026-09-30)~~:線上自動更新測試版(驗證 GitHub Releases 上的自動下載與結束時套用),**已撤下**(Release 與 tag 刪除,版號還原為 0.1.0)。
- **v0.1.1**(2026-10-01 備妥,重新使用此版號):符文塑形無 ninja 價自動查市集、褻瀆詞綴自動持續辨識、聊天指令與倉庫搜尋熱鍵(移植自 APT)、
  自訂背景圖與透明面板文字對比、熱鍵擷取 Alt 組合修正、移除按住 Alt 隱藏 overlay、褻瀆 / 符文設定對等(掃描間隔下限 100 ms)、README 中英雙語。
  更新說明 `docs/release-notes/v0.1.1.md`。⚠ 裝過已撤下測試版 0.1.1 的機器不會收到這一版(版號相同),需手動重裝。
- **v0.1.2**:效能與穩定性審查修正(詳見更新說明)、設定頁直接看記錄(記錄分頁)、補空 catch 與 eslint-disable 理由註解。更新說明 `docs/release-notes/v0.1.2.md`。
- **v0.1.3**(2026-10-04):正則數值條件嵌進詞綴頁 + 嚴格寫法 + 稀有度、正則書籤快捷列 / 快速面板 / 書籤熱鍵一鍵貼進遊戲、新版本提醒(每 10 分鐘)+ 每 2 小時重新檢查、
  第五輪閒置降耗(overlay 閒置隱藏、按住 Ctrl 才掛鉤、硬體加速設定、背景檢查退避)、效能診斷。使用者指定版號 0.1.3(雖含新功能,不升 minor)。更新說明 `docs/release-notes/v0.1.3.md`。
- **v0.1.4**(2026-10-05):物品詞綴數值正則頁(PoE1 / PoE2)、正則書籤資料夾 + PoE1 / PoE2 分頁、設定頁資訊架構整理(設定 / 工具兩組、熱鍵總表、聊天指令熱鍵直接編輯)、
  瀏覽器預覽分頁寫入歷史 +「← 回到熱鍵」、系統匣選單精簡、開啟設定資料夾移到更新與關於。使用者指定版號 0.1.4。更新說明 `docs/release-notes/v0.1.4.md`。
- **v0.2.0**(2026-10-06 備妥):查價面板旁的相關物品(移植 APT / EE2 RelatedItems,PoE1 / PoE2,只在國際服)+ 相關物品大小設定、跟著背景與可讀性規則。使用者指定版號 0.2.0。更新說明 `docs/release-notes/v0.2.0.md`。
- **v0.2.1**(2026-10-07 備妥):正則「稀有度 / 汙染」條件列(稀有度多選、汙染二選一;地圖 / 換界石數值區、商店頁,並擴充到物品基底 / 碑牌詞綴 / 物品詞綴數值)+ 關於頁顯示支援遊戲版本(PoE1 3.29.3 · PoE2 0.5.5d)+ 命令列 `--regex-share` / `--regex-bookmarks` 接收 PobTools 正則分享碼與書籤(`docs/regex-share-cli.md`)+ 修正啟動中再開一次的錯誤框。使用者指定版號 0.2.1。更新說明 `docs/release-notes/v0.2.1.md`。**沒有發佈**,內容併入 v0.2.2。
- **v0.2.2**(2026-10-08 備妥):APT 式懸浮選單(Shift + Space:設定 / 正則書籤 PoE1・PoE2 切換與字串預覽 / 內建 3.29 密教速查表 + 匯入、可調整大小)、回報按鈕放在問題旁邊、PoE1 未鑑定傳奇查價空白修正(移植 APT UnidentifiedResolver)、假掰詞綴遊戲內寫法(apt-patched 384d1c5)、背景圖模式查價區塊留白,並含未發佈的 v0.2.1 全部內容。使用者指定版號 0.2.2。更新說明 `docs/release-notes/v0.2.2.md`(含 v0.2.1 內容)。⚠ 內建速查表圖片來源 elrincondelexiliado.com 未標授權,發佈前使用者確認。
- **v0.2.3**(2026-10-10 備妥):Regex 物品詞綴數值頁行尾改 `($| \()`(破裂詞綴搜得到)、多種寫法依 poe2db / poedb 仲裁收錄(`data/regex/item-mod-forms.json`;PoE2 +96、PoE1 +69 條)、併入 PobTools R10(合併只限同類物品、條件片段縮短、寶石名稱頁歸入裝備組)與碑牌補漏(83 條、altZh/altEn 備用寫法、物品類型條件 class-term)。使用者指定版號 0.2.3。更新說明 `docs/release-notes/v0.2.3.md`。
- **v0.2.4**(2026-10-10 備妥):v0.2.3 code review 建議落實 —— 多種寫法仲裁檔讀取失敗時提示並保留存檔 / 書籤裡還原不到的勾選、條目 id 兩輪分配(仲裁擴充不改舊鍵)、交替 `(A|B)?`、仲裁產出帶 `arbSha256`;新增 `docs/regex-excluded-mods.md`(仍排除詞綴查詢表)。使用者指定版號 0.2.4。更新說明 `docs/release-notes/v0.2.4.md`。
- **v0.2.5**(2026-10-10 備妥):修正同名多底材且資料沒有 `disc` 時解析丟 TypeError(issue #1 術士長靴);使用者指定版號 0.2.5。更新說明 `docs/release-notes/v0.2.5.md`。
- **v0.3.0**(2026-10-15 備妥):PoE1 倉庫價格疊層 + 倉庫價值(數字模板讀堆疊數量、本頁價值卡可拖曳、熱鍵顯示模式)、查價面板 B 改版、懸浮選單 A 版、PoE1 物品懸停浮窗、魔法 / 稀有底材預設查 type、效能檢查修正。使用者指定版號 0.3.0。更新說明 `docs/release-notes/v0.3.0.md`。
- **v0.3.1**(2026-10-16 備妥):PoE2 查價面板工藝詞綴「一般 / 工藝」二選一(一般排除該條工藝版本、工藝只找工藝)。使用者指定版號 0.3.1。更新說明 `docs/release-notes/v0.3.1.md`。
- **v0.3.2**(2026-10-16 備妥):查價面板詞綴全部列出(原始詞綴卡預設收起)+ 統一機制選擇(一般 / 破裂 / 工藝,PoE2 加褻瀆 / 增幅;底部「機制」開關;一般只排除來源本身機制)。使用者指定版號 0.3.2。更新說明 `docs/release-notes/v0.3.2.md`。
- **v0.3.3**(2026-10-28 備妥,10-29 補):掛單卡「線上」選單自動記住(離線 / 商人 / 上架時間 / 通貨,兩代;聯盟不記)+ 詞綴機制預設「不限」(破裂 / 工藝 / 褻瀆詞綴不再預設排除同機制物品,選「一般」才排除;合併雲端分支 13613f3)+ 建置工具與相依套件全面更新(Electron 40 → 45、Vite 8、Vitest 5、TypeScript 7、Tailwind 4 等,`npm audit` 12 → 0;剪貼簿改非同步並加守門)。使用者指定版號 0.3.3。更新說明 `docs/release-notes/v0.3.3.md`。
- **v0.3.4**(2026-10-30):查價結果懸停浮窗屬性名補翻 —— PoE1 品質類型 / 無形性 / 記憶絲縷,PoE2 品質 / 品質類型 / 等級 / 堆疊數量 / 區域等級 / 試煉數量(同步腳本加讀 GGPK `clientstrings` 白名單與 `alternatequalitytypes`);關於頁 PoE2 支援版本 0.5.5d → 0.5.5e(使用者裁定)。只有修正,升 patch。更新說明 `docs/release-notes/v0.3.4.md`。
- **v0.3.5**(2026-11-13 備妥):正則自訂字串書籤 + 輸出框可直接輸入、speedrun 式計時器(分段 / 總時間 / 個人最佳 / Client.txt 自動分段)、物品開 poedb / wiki 熱鍵、查價面板聯盟雙向同步與「展開詞綴」鈕、PoE1 倉庫價格超寬螢幕黑邊與頁籤同名修正、移除聖甲蟲功能(3.30)、Poe Regex 同步 PobTools(片段頭尾空白、商店頁連結 / 顏色任一成立、風味文字進語料、PoE1 野獸 / 魔法物品詞綴名兩頁、英文同名列唯一鍵);關於頁 PoE1 支援版本 3.29.3 → 3.30.0(使用者裁定)。使用者指定版號 0.3.5。更新說明 `docs/release-notes/v0.3.5.md`。
- **v0.3.6**(2026-11-13 備妥):PoE1 正則新增「萃取物詞綴」頁、物品基底加萃取物組,正則「聖甲蟲」頁整頁刪除(3.30);正則資料產生器搬進本專案(`regex/gen/`,PobTools 已移除正則功能)。使用者指定版號 0.3.6。更新說明 `docs/release-notes/v0.3.6.md`。
- **v0.3.8**(2026-11-14):PoE1 3.30 使用者實機回報的缺口:新傳奇 19 件、臟器 146 種與菌潮核心(更新腳本加規則 6 / 7)、「插槽中的寶石被 … 輔助」寶石全名寫法 171 條(規則 8)、新詞綴 67 條並改標 better(`betterOf`)。
- **v0.3.9**(2026-11-15):GitHub 回報與使用者實機樣本的 PoE1 3.30 缺口:解析前去掉零寬空白(0.3.8 的輔助寶石詞綴實機沒修到)、臟器階級前綴與固定詞綴、更新腳本規則 9–14(變異寶石、召喚物加倍、詞綴另一種寫法、傳奇改名、賦予技能、補交易站 id)、一鍵回報的網址長度改量登入網址。
- **v0.3.10**(2026-11-15):交易站 id 逐條比對後的 PoE1 3.30 修正:輔助寶石 / 賦予技能加送 `effect_*` 新 id(0.3.9 只送舊 id、勾選查不到)、二次汙染、腐敗之種的天賦、史記房間名、補詞綴 1,450 條(地圖 / 輿圖 653、裝備 267、新 id 53、天賦 472 等)、台服查詢過濾台服沒有的 id、底材預設查類型並改成並排選項;更新說明 `docs/release-notes/v0.3.10.md`。
- **v0.3.11**(2026-11-16):查價面板最上方顯示神聖石匯率、PoE1 地圖「輿圖掉落物」與「更多 綢帶」、設定 › 一般「建立桌面捷徑」、史記改名房間 / 壁壘地圖 / 箭袋固定詞綴 / 20 多條繁中寫法、視窗模式相關物品不再蓋住查價內容、更新提醒 5 秒淡出、查價熱鍵沒觸發的診斷記錄;更新說明 `docs/release-notes/v0.3.11.md`。
- **v0.3.12**(2026-11-18):PoE1 3.30 詞綴與傭兵契約書(淵井之軍、新傭兵技能)修正、PoE2 詞綴補數字在前寫法;更新說明 `docs/release-notes/v0.3.12.md`。
- **v0.3.13**(2026-11-18):武器 / 防具品質可輸入、傭兵條件數提醒、3.30 天賦繁中改名與禁忌珠寶新天賦(規則 25 / 26)、未鑑定星團傳奇崩潰與傭兵箭頭位置修正,併入設定視窗重整(方案 B)、地圖詞綴檢查、倉庫 3.30 碎片頁、正則資料 3.30 重產、計時器自動分段預設開;關閉 issue #31–#35。更新說明 `docs/release-notes/v0.3.13.md`。
- **v0.3.14**(2026-11-19):issue #36–#40(召喚蜘蛛繁中名、命運未鑑定物品、臟器固定詞綴、腐敗之種的天賦新譯名、藥劑附魔不再收進已隱藏)、「(...)」標記容錯與類型掃描(加深到查詢)、交易站同 id 的另一句(規則 27)、契約 / 藍圖 / 魔偶詞綴可勾選、已隱藏條數、雕刻獎勵傳奇、穢生篩選改 mutated、設定 › 正則與啟動與更新版面;更新說明 `docs/release-notes/v0.3.14.md`。
- **v0.3.15**(2026-11-20):issue #41–#44(壟罩物品認得出底材、禁忌軍帽輔助寶石詞綴、巫會之后冠補樣本)、資料更新到 GGPK 3.30.0c、計時器 PoE1 分段改照 speedrun 社群斷點(下一章第一張圖 / 基塔弗訊息)與切窗自動暫停;更新說明 `docs/release-notes/v0.3.15.md`。
- **v0.3.16**(2026-11-20):issue #46–#55 與 #48(新通貨 Originator's / Primordial Exalted Orb、繁中找不到名稱退回英文名、輔助寶石多 id 併組修 Query is too complex、巫會之后冠帶數值詞綴)、「(...)」容錯放寬到全部詞綴、交易站 id 稽核進測試 + 實測有物品的同文 id 18 個、帶數值寫法中英對齊(en +60 / 繁中 +59)與中英資料對照測試、資料更新到 3.30.0d;更新說明 `docs/release-notes/v0.3.16.md`。
- **v0.3.17**(2026-11-23):issue #45 #57–#70(永恆珠寶 3.30 句型與征服者新譯名(規則 28)、數值寫死只差大小寫(規則 29)、賦予禁咒等 3.30 寫法、幻靈武器、巫會之后冠致盲詞綴同句兩個 id(規則 16 例外)、史記毀滅神殿可勾、傭兵條件數門檻 4、交易站回 HTML 的錯誤訊息);#66 是舊版問題(v0.3.12 已修)只補測試;更新說明 `docs/release-notes/v0.3.17.md`。
- **v0.3.18**(2026-11-24):PoE1 類型掃描涵蓋傳奇專屬詞綴與傳奇缺口修正(規則 28 征服者以交易站 id 為準、規則 30 固定 / 隨機輔助同句併列、規則 31 旗標句、規則 32 新隨機技能寶石等級、規則 4 / 21 放寬)、正則物品詞綴數值頁舊 id 遷移、倉庫數量「9」樣本進模板與空虛斷片例外;更新說明 `docs/release-notes/v0.3.18.md`。
- **v0.3.19**(2026-11-25):開季差異掃描、二次汙染查詢、不可能的逃脫 3.30 基石新譯名、奇塔弗之渴望只送機率、規則 21 輿圖基準(輿圖聖物「in Area」寫法)、規則 33 刪無 id 的聖甲蟲 / 地圖區域詞綴、解析器多行詞綴最長優先、類型掃描去重鍵與傳奇對應修正、海圖詞綴可勾選、速查表可存多張 / 一次匯入多張 / 釘住後再放大;更新說明 `docs/release-notes/v0.3.19.md`。
- **v0.5.0**(2026-11-28):計時器三種模式 + 提醒音效、speedrun 每次嘗試紀錄(改名 / 比較 / 設為 PB)、PoE1 地圖詞綴檢查與查價懸停浮窗、PoE2 反向詞綴(相當不幸)、汙染篩選照按鈕送、破裂詞綴可切換;含新功能,升 minor。更新說明 `docs/release-notes/v0.5.0.md`。
- **v0.5.1**(2026-11-30):issue #79(命運卡「冒險犯難」獎勵段「追憶之物」被當成追憶物品而解析失敗)、合併外部 PR #78(macOS CrossOver 遊戲視窗偵測,只從原始碼執行);只有修正與開發用功能,升 patch。更新說明 `docs/release-notes/v0.5.1.md`。
- **v0.6.0**(2026-12-02):物價追蹤(合併外部 PR #89 並改版:懸浮選單「全部」只列釘選、「物價」完整瀏覽、設定 › 物價追蹤)、合併外部 PR #80 #82 #83(macOS Vision OCR、正則書籤貼上、輸入法候選字,只從原始碼執行);含新功能,升 minor;GitHub issue #86(傭兵契約書兩個技能組被拒,提醒 `mercenary-groups`)、#81 #84 #85 #87 #88(3.30.0e 物品繁中名,規則 37;資料以 GGPK 3.30.0e 重產,規則 8 / 規則 A 修正)。更新說明 `docs/release-notes/v0.6.0.md`。
- **v0.6.1**(2026-12-06):拆粉排行只列 poe-dust 清單裡的傳奇(不能拆的珠寶 / 藥劑 / 地圖等不再出現)、GitHub issue #91 #92 #93(蜃景預設勾選、禁忌軍帽 3.30.0e 輔助寶石寫法、標準聯盟舊底材傳奇)、拆粉列移到匯率列、speedrun 觸發區域選單與「目前」按鈕;章節助手留在 `feature/campaign-guide` 不隨這版發佈(使用者裁定)。使用者指定版號 0.6.1。更新說明 `docs/release-notes/v0.6.1.md`。
- **v0.6.2**(2026-12-08):章節助手(Beta)合併進 main 發佈:PoE1 路線 / 任務獎勵 / 寶石計畫 / 拓荒流派計畫,PoE2 路線(使用者提供的繁中攻略,警告步驟、天賦點 / 精魂 / 寶石分色),設定頁進度跳轉與跟著進度的預覽;設定選單與頁首標 Beta。使用者指定版號 0.6.2。更新說明 `docs/release-notes/v0.6.2.md`。
- **v0.6.3**(2026-12-11):PoE1 釣竿魚餌 / 魚鉤詞綴可解析(#90,7 種魚餌 + 4 種魚鉤,只解析不送查詢)、規則 28 不再因交易站改名(Ahuana → Mazcotl)產生重複列。更新說明 `docs/release-notes/v0.6.3.md`。另含 PR #95 簡體中文介面(restartgr 貢獻,2026-12-09 使用者同意併入)、#97(交易站回應沒有結果清單時改成說得出 HTTP 狀態的錯誤並記錄,沒重現)、#96(PoE2 繁中 / 簡中介面誤譯);2026-12-10 測試版使用者驗過、同意合併進 main;使用者裁定 dev 後來合進的新功能(PoE2 章節助手流派計畫 / 建議等級、區域懸停小視窗、PoE1 劇情指南地圖、計時器 / 章節助手縮放與分段只顯示單章、輿圖策略、王戰收益、PoE2 交易類別名、簡中托盤)一起以 0.6.3 發佈。
- **v0.6.4**(2026-12-11):PoE2 資料更新到 1.0(1.0.0.1)、章節助手 PoE2 路線與計時器斷點跟上 1.0(拿掉間章、新增第五 / 六章,第 5、6 章暫無攻略)、#98 符文塑形 OCR 字大時辨識。使用者指定版號 0.6.4。更新說明 `docs/release-notes/v0.6.4.md`。
- **v0.6.5**(2026-12-12):PoE2 1.0.0.2 開季修正 —— 交易站新詞綴 / 物品、issue #101–#110、138 種傳承輔助寶石 / 傳承符文的大宗兌換代碼失效(規則 P15)、只解析的詞綴與熔爐標記(規則 P16)。使用者指定版號 0.6.5。更新說明 `docs/release-notes/v0.6.5.md`。
- **v0.6.6**(2026-12-12):查價熱鍵延遲(剪貼簿密集輪詢、背景掃描讓出 main)、PoE2 主動補查不了價的物品 161 列與詞綴 58 條(規則 P17 符鍛 / 符煉底材不等交易站)、合併 PR #99 #100 簡中介面與章節助手簡體;更新說明 `docs/release-notes/v0.6.6.md`。
- **v0.6.7**(2026-12-13):聊天輸入框有游標時查價熱鍵沒反應(`copy-refocus.ts`)、Ctrl+Alt+D 浮窗閃爍、PoE2 配置天賦改名 58 個與 1.0 新天賦(規則 P8 `applyAllocates`)、issue #114 #116 #117 #118(規則 P18 台服交易站寫法)、#111(上架時間限制標在按鈕上、0 筆一鍵放寬)、PoE2 國際服市集網頁改 pathofexile2.com(core `tradeWebUrl`);#115 只補測試。更新說明 `docs/release-notes/v0.6.7.md`。
- **v0.6.8**(2026-12-14):PoE2 複製鍵跟遊戲設定的「顯示進階詞綴」鍵(`main/src/game-config.ts`)、issue #120(0 筆時也查線上賣家)#121(揭露面板漏讀數字補讀)#122 #123(`[關鍵字|顯示文字]` 標記整份換掉)#124(名稱後的「(...)」)、換底材的傳奇 12 件、褻瀆表 1.0、GGPK 1.0.0.3(規則 P19 親和詞綴、補詞綴 45 條與物品 26 列)、繁中同名物品 8 組分辨(規則 P20)。更新說明 `docs/release-notes/v0.6.8.md`。
- **v0.6.9**(2026-12-15):overlay 被邊緣拖曳縮小(Windows `resizable: false` + `restoreBounds`)、掛單只看 D/C、D/E、E/C 標價(issue #126,`currency-pair.ts`,只過濾顯示)、PoE2 國際服交易站網頁網域可選(`poe2TradeWeb`)、PoE2 補輔助寶石 5 顆與傳承符文 2 種(`planSameHashIds` 放寬);#127 #128 只補測試(0.6.4 回報,目前版本已認得)。更新說明 `docs/release-notes/v0.6.9.md`。
- **v0.7.0**(2026-12-15,使用者指定版號):PoE2 1.0 換界石屬性段第一行改成「怪物等級」→ 階級 / 屬性沒讀到(`parseWaystone` 整段找)、陷阱符文插槽與武器判斷、issue #129(融合技能另一種寫法,`EXTRA_ZH_MATCHERS`)、「沒被認領的段落」守門(`unparsedSections`);#130 只補樣本。更新說明 `docs/release-notes/v0.7.0.md`。
- **v0.7.1**(2026-12-16):PoE2 issue #131–#149(滿溢穿透新寫法、零寬空白、隨機基石繁中名規則 P21、名稱後標記、囚籠猛獸 `EXTRA_ITEM_ZH`、戰士之血)、GGPK 1.0.0.4.2 重抽與「全部 X 技能等級」新選項(規則 P22,#135)、交易站限流中文說明(#142);#145–#149 只補樣本。更新說明 `docs/release-notes/v0.7.1.md`。
- **v0.8.0**(2026-12-16):過濾器同步(ExileFilter 網站 https://filter.hsiungshao.com 配對 → 自動下載寫入遊戲資料夾,`main/src/filter-sync/`、設定 › 工具 › 過濾器,公開測試;`docs/filter-sync.md`);含新功能,升 minor。更新說明 `docs/release-notes/v0.8.0.md`。
- **v0.8.1**(2026-12-18):GGPK 重抽(PoE1 3.30.0.9、PoE2 1.0.0.5)、PoE1 規則 38 兌換代碼跟著交易站(145 件不再查不到)、PoE2 issue #150–#160(賦予技能「(最大等級 N)」、英文 Unscalable、多 id 群組併組(看全部啟用 count 群組)、規則 P23 範圍內天賦組合句、P24 減少寫法補負號、碑牌三句);#155 #157 #159 只補樣本。更新說明 `docs/release-notes/v0.8.1.md`。
- **v0.8.2**(2026-12-19):PoE2 issue #161–#170:規則 P25「賦予技能」改認 GGPK 名稱表(`data/poe2/granted-skills.json`)、影蔽防護繁中名;限流 / Cloudflare / 交易站故障 / 網路不通改中文說明且不放回報鈕(`trade-error.ts`);查通貨時顯示官方通貨交易所每小時成交(`core/src/exchange/`、`ExchangeCard.vue`);匯率列可自選通貨、最多三組(`RateBoxes.vue`,設定 `ratePairs`);#162 #165 舊版回報只補樣本。更新說明 `docs/release-notes/v0.8.2.md`。
- **v0.8.3**(2026-12-19):符文 / 褻瀆辨識要有面板證據才顯示(標題、確認鈕或排列,`findRunePanel` / `PanelClassify.confirm`)、兩列時標題不再當成第一列、漏讀列換倍率補讀(`missedRuneRows`)、關面板立刻收徽章(`PANEL_GONE_RATIO`)、符文價格可換算成指定通貨(`runeshapePriceUnit`)、規則 P26 補 4 個 PoE2 物品。更新說明 `docs/release-notes/v0.8.3.md`。
- **v0.8.4**(2026-12-20):PoE2 issue #171:規則 P27「減少 / 更少」類詞綴補 `trade.inverted`(22 條送負數、0 筆;v0.8.1 起的回歸)與好壞方向,交易站每一句反向檢查 id 與正負號(兩代);正則「含任一個」時數值條件也是任一成立(`AlgoEntry.followMode`)、瀏覽器設定頁與遊戲內視窗立即同步(`regex-state-changed`)、片段避讓屬性行;符文徽章收起後清基準;預覽端通貨圖示路徑。更新說明 `docs/release-notes/v0.8.4.md`。
- **v0.8.5**(2026-12-21):符文徽章價格改走官方通貨交易所上 1 小時成交均價(沒有成交才 poe.ninja,`overlay/rune-price.ts`)、四個任務符文標「不可交易」、面板剛展開時讀漏 / 讀壞的列在畫面穩定後換倍率複查(`refineRuneRows` / `reportUnread`)、濾掉同高度碎字、自動定位框到標題;PoE2 issue #172(規則 P28 天賦名選項 6 個、空括號「()」容錯);手把熱鍵(`main/src/gamepad.ts` XInput + DS4 / DualSense 原生 HID + 設定 › 熱鍵 `GamepadCard.vue` + 介面操控 `web/gamepad-nav.ts`)、PoE2 符文選單(選了直接放進空插槽、儲存回饋、中文字串 `ppz.augment.*`)、物品縮圖替代圖(`ui/item-icon.ts`)。更新說明 `docs/release-notes/v0.8.5.md`。
- **v0.9.0**(2026-12-23):章節助手待辦自動打勾(讀 Client.txt,`core/src/campaign/{todo,chars}.ts`)+ 每個角色各一份 + 簡易 / 縮成一行、PoE2 六章地圖用遊戲原本的世界地圖(`sync-campaign-maps-poe2.mjs`)、第 5、6 章流程與寶石等級、整件物品是否破裂(兩代)、掛單標詞綴條件數(#181);自動更新改在下次開啟時安裝、安裝中斷補裝、捷徑修復、設定檔備份、熱鍵補註冊、更新視窗不影響遊戲;PoE2 issue #178 #179 #180 #182、碑牌固定詞綴預設勾選、倉庫綢帶頁位置、褻瀆小數點、7 天走勢單位;含新功能,升 minor。#172 #176 在 v0.8.5 已修、#174 是截圖軟體撞複製鍵(熱鍵頁加說明)、#177 物品等級條件不再封頂(PoE2 長杖 / 法杖 81、其他 82,PoE1 86),兩代都直接用物品的等級(使用者裁定)。更新說明 `docs/release-notes/v0.9.0.md`。
- **v0.9.1**(2026-12-24):PoE2 1.0.1.1(GGPK / 交易站 / 褻瀆階級表)、issue #184–#201、符文效果整張由 GGPK 重建 + 插槽辨識(規則 P37)、其他新規則 P30 / P31 / P34–P36、台服通貨交易所均價(`webtw.poecdn.com`)、條件列照物品上印的字顯示(兩代);#186–#192 #196 #199–#201 只補樣本測試
- **v0.9.2**(2026-12-25):任何查價都不查以物易物(兩代 + 符文自動查市集,一律 `/search` 即刻購買;通貨交易所物品掛單區說明原因 / 線上賣家提醒假低價,`price-panel/listing-hint.ts`)、符文徽章價格來源可選通貨交易所或 poe.ninja(`runeshapePriceSource`)、英文符文面板只有兩列也認得、PoE2「庫存」條件送出 `misc_filters.stack_size`。更新說明 `docs/release-notes/v0.9.2.md`。
- **v0.9.3**(2026-12-25):PoE2 查價只送 `Ctrl + C`(不再送 Alt,不撞 QQ 截圖等的 `Ctrl + Alt + C`;`Shortcuts.ts` `COPY_KEYS`)、查價條件可選稀有度(issue #210,`RarityPicker.vue`);#203–#206 #208 #209 #211 只補樣本測試。含小型新功能,版號由使用者指定。更新說明 `docs/release-notes/v0.9.3.md`。
- **v0.9.4**(2026-12-25):缺 Windows OCR 語言包時提示、設定 › 自動辨識一鍵安裝(`main/src/ocr/install-pack.ts`)、自己執行安裝檔時詢問安裝(`main/build/ocr-pack.ps1`)。發版時還沒在缺語言包的電腦實測過安裝。更新說明 `docs/release-notes/v0.9.4.md`。
- **v0.9.5**(2026-12-26 備妥):通貨查價面板 poe.ninja 與通貨交易所並排(`price-panel/CurrencyPrices.vue`)、PoE2 章節助手第三、四章、GGPK 1.0.1.2、issue #213 #214(規則 P38、三個以上數值取平均)、issue #215 #216(碑牌寫法容錯 `looseChineseForms`)、第五章逸樂之窟第二個入口(訊號 `been:`)、碑牌正則頁三句過時(`TABLET_LINES`)、正則有實機剪貼簿的寫法也命中(`printed`);#212 只補樣本測試。使用者指定版號。更新說明 `docs/release-notes/v0.9.5.md`。
- **v0.9.6**(2026-12-26 備妥):緊急修正 —— PoE1 命運卡等照「僅限商人」設定查、讀不到「文件 / 桌面」資料夾時照常啟動、遊戲以系統管理員執行時不再卡住。更新說明 `docs/release-notes/v0.9.6.md`。
- **v0.9.7**(2026-12-27):傳奇詞綴骰到 0 改送「排除範圍外的」(`core/src/games/zero-roll.ts`,兩代)、issue #221(容差 0% 進位)#222(多行詞綴換行前後空白)、Windows 不在 C: 時的 OCR 語言包(複製到 `C:\Windows\OCR`)、OCR / 過濾器資料夾可自己選、回報前先確認最新版;#217 #218 只補樣本測試。選資料夾與 UAC 發版時還沒在真的缺語言包的電腦實測。更新說明 `docs/release-notes/v0.9.7.md`。
- **v0.9.8**(2026-12-28):`PSModulePath` 壞掉時 OCR / 手把 / 字體仍可用(`main/src/ps-modules.ts`)、OCR 起不來退避並顯示原因、視窗偵測改 user32(koffi,新的原生套件)、issue #223–#228、插槽綁定增幅改查 `total_augment_sockets`。GPU 時脈升降的回報因果未證實。更新說明 `docs/release-notes/v0.9.8.md`。
- **v0.9.9**(2026-12-29):PoE2 祭祀面板價格(合併 `feat/ritual-prices`,`docs/ritual-prices.md`)、符文徽章同時列兩個來源(`runeshapePriceShow`)、PoE2 傳奇武器數值可篩、PowerShell 腳本不用任何模組、語言包確定缺少才提示、issue #229 #231 #232(poe.ninja 分類網址兩代逐類核對);#233 重現不了、只補樣本。先出過測試版 0.9.9-test.1 給使用者實機確認。更新說明 `docs/release-notes/v0.9.9.md`。
- **v0.9.10**(2026-12-29):祭祀面板熱修 —— 框選區域 `ritualRegion`、換畫面後不再一直重讀、最低顯示價值 `ritualMin`、重新辨識熱鍵一定有回應(`docs/ritual-prices.md`)。未在遊戲內實測就發佈(使用者指示)。更新說明 `docs/release-notes/v0.9.10.md`。
- **v0.9.11**(2026-12-29,熱修):Windows 的 OCR 改用內建模型(`native/ocr`:oar-ocr + PP-OCRv6 small),移除 Windows OCR、語言包安裝與所有 PowerShell(含 electron-updater 的簽章驗證,`main/build/updater-verifier.mjs`);祭祀價格只留清單、由貴到便宜、可拖曳(`ritualListPos`)。測試版 0.9.11-test.5 使用者實測正常。更新說明 `docs/release-notes/v0.9.11.md`。
- **v0.9.12**(2026-12-30):祭祀面板要讀得到「貢禮 / Tribute」才算(issue #234 #237 商店 / 商人倉庫誤判)、祭祀價格支援台服(只用台服通貨交易所均價)、探險與祭祀的交易所代號「通」→「市」、名稱後的「=3.07E」略過(#235;#236 的前綴「[10.33E]」是玩家另裝的功能造成,不處理)。測試版 0.9.12-test.2 使用者實測正常。更新說明 `docs/release-notes/v0.9.12.md`。
- **v0.9.13**(2026-12-30 備妥):國際服未登入的查詢上限自 2026-12-30 起大幅調低(「Query is too complex … Logging in will increase this limit.」,issue #238–#254 #256)→ 錯誤框直接說明並放「登入交易站」按鈕(Cloudflare 同樣直接放「開啟驗證視窗」);不精簡查詢條件(使用者裁定),這類錯誤不顯示任何回報按鈕。祭祀價格改預設關、更新後一律先關(`configVersion` 5)。另修祭祀面板在手把介面找不到(面板較低)。另修 #267 神廟碑牌的實機寫法(句首沒有「有」)。更新說明 `docs/release-notes/v0.9.13.md`。
- **v0.9.14**(2026-12-31 備妥):辨識修正(混合縮放螢幕只拍到一半、超寬與低解析度、祭祀格子偏移、手動區域跟著長寬比換算)、沒有 AVX2 的舊 CPU 自動下載相容引擎(issue #286;**先上傳 Release `ocr-compat-1` 才能發**)、「登入交易站」空白時重載並說明(issue #248)。未在遊戲內與真的舊 CPU 上實測。更新說明 `docs/release-notes/v0.9.14.md`。 同一個 Release 附 Linux 測試版(由 `4a458426` 打包,發布後才併入 main;實機未測)。
- **v0.9.15**(2026-12-31):查價「詞綴數量」條件(兩代,`mod-count.ts`)、正則「至少中 n 個」/ 碑牌數值與「單條就亮」/ 換界石詞綴數量、正則資料重產(PoE2 1.0.1.2、PoE1 3.30.0.9;PoE2 改名的舊書籤要重勾)、限流封鎖時間算太長(官網 1 小時、程式擋 6 小時,core `RateLimiter.syncServer`)、Linux KDE 查價與手把錄製修正(手把修正發版時還沒有實機回報)。新正則字串發版時沒在遊戲搜尋框實測。更新說明 `docs/release-notes/v0.9.15.md`。
- **v0.9.16**(2027-01-02 備妥):玩家回報與 issue #287 #288 #290。祭祀清單(已延後的不列、分不出的逐一看門檻、標「N 選 1」)、物價追蹤加 `Forgemarks`(快照 schema 5)、碑牌正則「傳奇怪物會擁有…」照物品說明的寫法、未鑑定傳奇的同名基底、限定標價通貨寫在按鈕上(#290 原因是推測,待回報者確認)、Linux 擷取失敗不再跳「分享螢幕」(自動辨識整天停住)。祭祀延後標記與 Linux 修正未在真實遊戲驗證。更新說明 `docs/release-notes/v0.9.16.md`。
- **v0.4.0**(2026-11-26):PoE1 倉庫價格偵測改成格子擬合(不再 OCR 子頁按鈕列,搜尋區域取代 OCR 區域)、設定 › 記錄「匯出記錄檔」與查價 / 倉庫診斷記錄、issue #75 #76 #77(史記 / 探險日誌地區等級照原值、寶石匠的稜鏡已儲存經驗、純才 3.30 單職業寫法(規則 34))、地圖不再送更多聖甲蟲、正則地圖數值區改輿圖掉落物;含新功能,升 minor。更新說明 `docs/release-notes/v0.4.0.md`。
- **v0.3.7**(2026-11-14):PoE1 資料更新到 3.30 並改由本專案維護(`scripts/poe1-season/update.mjs`:詞綴新寫法 224 條、交易站失效 id 換新 128 / 移除 236、新詞綴 32、通貨改名 5、新通貨 23;舊寫法標 `superseded`)、查價顯示改用現行寫法、聯盟自動跟上新賽季(`pickLeagueOnLoad` + 查價時每小時重抓清單)。使用者指定版號 0.3.7。更新說明 `docs/release-notes/v0.3.7.md`。

## 啟動提示(已在背景執行)
程式啟動後沒有可見視窗,所以第一次收到 Electron 視窗的 host-config 時,在工作區右下角(托盤上方,邊距 16px;
2026-10-02 code review 第 B 批起所有提示都畫在**遊戲所在螢幕**:`startup-toast.ts` `toastWorkArea`,與 OCR 擷取同一個判斷(含遊戲 client 中心點 → 重疊最大);
沒有遊戲視窗(視窗模式 / 還沒 attach / 最小化在螢幕外)→ 主螢幕;同一個提示視窗換內容時也跟著移過去;提示圖示的 data URL 讀一次就快取)
顯示約 3 秒的提示後淡出銷毀(`main/src/startup-toast.ts` 純邏輯 + `main.ts` `showStartupToast`):
- 視窗:無框、透明、置頂、不進工作列、`focusable: false` + `showInactive()`(不搶遊戲焦點)、`setIgnoreMouseEvents(true)`(點擊穿透);
  內容是 data URL(內嵌 CSS、無腳本、CSP `default-src 'none'`),深色島配色不隨淺色主題變。
- 文字:「流亡鑑價 v<版本> 已在背景執行」+「在遊戲中按 <查價熱鍵> 查價 · 系統匣圖示開啟設定」(依介面語言);
  `userData/last_run.json` 的 `lastRunVersion` 比目前版本舊 = 更新後第一次啟動 → 第一行改「已更新至 v<版本>,在背景執行中」。
- 不顯示:設定 › 一般「啟動時顯示背景執行提示」關(`startupToast`,預設開)、`--quit` / `--install-update`、`--preview` 啟動、
  預覽分頁送來的設定、第二實例、各種 `--*-selftest`。
- **遊戲啟動時再顯示一次**(第 16 步,`shouldShowGameAttachToast`):overlay 模式下遊戲視窗從「不在」變成「附著到」(`GameWindow.onAttach`,
  `onDetach` 把狀態清掉)時用同樣文字再顯示(「已更新至 vX」那行只在程式啟動那次,這裡一律用一般文字)。
  程式啟動時遊戲已在 = 本行程第一次 attach 且距開始追蹤(第一次 host-config 的 attachByTitle)不到 `STARTUP_ATTACH_GRACE_MS`(5 秒)→ 不重複;
  啟動後才開遊戲、遊戲關掉再開 → 顯示;沒經過 detach 的重複 attach 不顯示。同樣遵守 `startupToast`,window 模式 / `--preview` / selftest / 重新啟動中不顯示。
- **辨識開關通知**(第 16 步,`scanToastMessage`):按褻瀆辨識 / 符文辨識的暫停 / 繼續熱鍵後顯示切換後的實際狀態
  (「褻瀆辨識:已啟動 / 已暫停」「符文辨識:已啟動 / 已暫停」,英文 `Desecration detection: on / paused`、`Rune detection: on / paused`,跟 `uiLanguage`);
  兩個暫停鍵相同(合併動作 `scan-toggle-both`)時一個提示兩行。不受 `startupToast` 影響(是按鍵回饋)。
- **只有一個提示視窗**(`main.ts` `presentToast`):啟動提示、遊戲啟動提示、辨識通知共用;畫面上已有提示 → 重新 `loadURL` 換內容並重新計時
  (計時從 `did-finish-load` 起算 `TOAST_VISIBLE_MS + TOAST_FADE_MS`),連按不會疊多個視窗。
- 自我測試(不送任何輸入):`npx electron main/dist/main.js --toast-selftest <out.png> [--toast-lang=en] [--toast-updated] [--toast-hotkey=Ctrl + D] [--toast-scan=reveal:on,rune:paused]`
  → 開出提示視窗(不動畫、不自動關)、`webContents.capturePage()` 存 PNG、印 bounds / focusable 後結束。`--toast-scan` = 辨識開關通知(一項一行)。

## 更新提醒(第 34 步,2026-10-04 使用者需求)
有可更新的新版時,右下角(與啟動提示同位置、遊戲所在螢幕)約每 10 分鐘提醒一次;**沒有新版絕不出現**。
純邏輯 `main/src/update-reminder.ts`(`main/test/update-reminder.test.ts`),視窗在 `main.ts` `showUpdateReminder`。
- 觸發(`reminderTarget`,版號取自 updater 回報的 `version`,不是寫死):
  `downloaded`(`autoUpdate` 開會自動下載完)→「立即更新」= 安裝(`autoUpdate` 開 = `quitAndInstall(true, true)`,關 = 顯示安裝程式);
  `available` 安裝版(`autoUpdate` 關)→「立即更新」= 開設定 › 啟動與更新並開始下載;`available` portable(`not-supported`,檢查照做,只是不能就地安裝)→「前往 Releases」開 Release 頁。
  `initial` / `not-available` / `downloading` / `--no-updates` → 不提醒;`checking` / `error`(定期重新檢查中、網路斷)沿用上一個目標。
- 時機(`UpdateReminderScheduler`):偵測到新版(或版號 / 動作改變)立刻一次,之後每 10 分鐘;「稍後」與約 5 秒自動淡出都是 10 分鐘後再來;
  滑鼠停在提醒上時暫停淡出(main 每 200 ms 看游標、CSS `:hover` 暫停動畫);「略過此版本」= 存設定 `updateSkippedVersion`,同版號不再提醒,更新的版號照常。
  畫面上已有其他提示(啟動提示、遊戲啟動提示、辨識開關通知、正則貼上提示)→ 延後 1.5 秒重試;提醒顯示中來了其他提示 → 提醒收回、等那個提示結束再出現(同位置不疊兩個)。
  按「立即更新」安裝 / 程式結束中 → 停止。設定 › 啟動與更新「有新版本時定期提醒」(`updateReminder`,預設開,舊設定檔沒有 = 開)關掉 → 不提醒。`--preview` 啟動、selftest 不提醒。
- 視窗:同啟動提示的外殼(無框、透明、置頂、`focusable: false` + `showInactive` 不搶遊戲焦點),但**可點擊**(不設點擊穿透);
  頁面仍無腳本、CSP `default-src 'none'`;三個按鈕是連到 `https://ppz-reminder.invalid/{now,later,skip}` 的連結,main `will-navigate` 攔下(preventDefault)判斷按了哪個,永遠不會真的連線。
  ⚠ 不可改回同頁錨點 `#…`:data: URL 頁面的錨點導覽不發 `did-navigate-in-page`(dev 實測按鈕完全沒反應)。
  獨立視窗,不經 overlay → 不受第 30.4 步 overlay 閒置隱藏影響。
- 略過的版號:main 立即生效,並送事件 `update-reminder-skip`(不在 `PREVIEW_EVENTS`)→ renderer 寫進設定 `updateSkippedVersion`(下次啟動 host-config 帶回)。
- 截圖:`npx electron main/dist/main.js --toast-selftest <png> --toast-update=install|download|releases [--toast-lang=en] [--toast-update-version=x.y.z] [--toast-update-manual]`
  (所有 `--toast-selftest` 截圖視窗都畫在副螢幕;沒有副螢幕 → 主螢幕)。

## 離線驗證(不需 GitHub)
```bash
node scripts/make-fake-update-feed.mjs --serve 45678 --write-dev-config   # 假 latest.yml(版號 = package.json 的 patch + 1,例 0.1.2 → 0.1.3;--version 可覆寫)+ 假 exe,寫 main/dev-app-update.yml
npm run dev:main -- --window --force-update-check                           # log 應出現 updater-state downloading / downloaded 0.1.3(autoUpdate 關 = available 0.1.3)
```
驗完刪 `main/dev-app-update.yml`(已 gitignore)與 `%LOCALAPPDATA%\exile-appraiser-updater-dev`(假 exe 下載快取)。portable 模擬:啟動前設環境變數 `PORTABLE_EXECUTABLE_DIR` → `reason=not-supported`。
(這條路是假 exe;開發模式 `install()` 一律拒絕執行(第 34 步起),結束時也不套用。真的下載 / 安裝要走下面的「本機實測」。)
⚠ `npm run dev:main -- <參數>` 經兩層 npm,參數會被 npm 吃掉(只剩警告 `Unknown cli config`),實際以預設 userData 啟動;
要帶 `--user-data-dir` 等參數時,先建出開發版 main/dist,再直接在 `main/` 執行 `electron . <參數>`。

更新提醒的開發版驗證參數(只在非 packaged 接受,`cli-flags.ts` `reminderDevOptions`):
`--reminder-interval-ms=20000`(縮短間隔)、`--reminder-auto=later,skip`(每次出現約 2 秒後依序在頁面內 DOM click 該按鈕;**只准 later / skip**,絕不代按立即更新)、
`--toast-display=secondary`(提示畫在副螢幕)。2026-10-04 實測(假 feed 0.1.3、另開 `--user-data-dir`):downloaded 0.1.3 → 立刻提醒 #1 → 代按稍後 → 20 秒後 #2 → 代按略過
→ config.json `updateSkippedVersion: "0.1.3"`、之後不再出現;同一 userData 重新啟動 → 不提醒;feed 0.1.2(= 目前版本)→ not-available、不提醒。

## 本機實測(兩個真的安裝檔,不對外發布)
用 `scripts/make-local-update-test.mjs` 打包 A(舊)、B(新)兩個 nsis 安裝檔,更新來源指向本機 generic feed
`http://127.0.0.1:45679/`,產物在 gitignored `.local-update-test/<版號>/`。

```powershell
node scripts/make-local-update-test.mjs                # npm run build + 打包 A=0.0.90、B=0.0.91(--a/--b/--port/--skip-build/--only a|b)
# 1. 關掉執行中的 ExileAppraiser;備份 %APPDATA%\exile-appraiser\config.json(記 SHA256)
# 2. 靜默安裝 A
Start-Process .local-update-test\0.0.90\ExileAppraiser-Setup-0.0.90.exe -ArgumentList '/S' -Wait
#    驗:%LOCALAPPDATA%\Programs\ExileAppraiser\resources\app-update.yml = provider generic + 本機 url;app.asar 內 package.json version = 0.0.90
# 3. 起 feed(背景),啟動 A 並寫 log
node scripts/make-local-update-test.mjs --serve
Start-Process "$env:LOCALAPPDATA\Programs\ExileAppraiser\ExileAppraiser.exe" -ArgumentList "--ppz-log-file=$env:TEMP\a.log"
#    log 應依序:updater-state checking → downloading 0.0.91 → downloaded 0.0.91 → autoInstallOnAppQuit=true
#    下載檔在 %LOCALAPPDATA%\exile-appraiser-updater\pending\(SHA256 應等於 B 的 Setup.exe)
# 4. 無輸入正常結束(第二個行程帶 --quit → 主行程走托盤「結束」同一條 quit 路徑)
Start-Process "$env:LOCALAPPDATA\Programs\ExileAppraiser\ExileAppraiser.exe" -ArgumentList '--quit' -Wait
#    A 的 log:second-instance --quit → Auto install update on quit → Executing …Setup-0.0.91.exe --updated /S
#    約 15 秒後安裝完成:app.asar version / exe FileVersion = 0.0.91
# 5. 啟動 B:log 應為 current=0.0.91、updater-state not-available
# 6. 「立即重啟並更新」路徑:重裝 A、等 downloaded 後 `ExileAppraiser.exe --install-update`(= 關於頁按鈕,quitAndInstall(true, true))
# 7. 收尾:停 feed;`npm run package`(正常 GitHub 設定)→ 靜默安裝 main\dist\ExileAppraiser-Setup-<正式版號>.exe;
#    確認 app-update.yml 指回 GitHub、版本正確;刪 %LOCALAPPDATA%\exile-appraiser-updater\pending 與 current.blockmap(測試留下的);
#    config.json SHA256 應與步驟 1 相同
```
- 版號不用 prerelease(`-localtest.1`):electron-builder 會改用 `<tag>.yml` 通道檔、electron-updater 也會切通道。
  預設用 `0.0.9x`(低於任何正式版),測完殘留的安裝仍會被正式版的自動更新蓋掉。
  (2026-09-30 的實測當時用 3.29.90 / 3.29.91 兩個版號,流程與下方結果相同。)
- 不能用 `-c.publish.provider=generic`:yml 的 publish 是陣列,CLI 物件會併進第一筆、殘留 owner/repo → schema 驗證失敗;腳本改產生
  `.local-update-test/electron-builder.local.yml`(publish 換成 generic,其餘逐字相同)再 `--config` 指過去。
- A 沒有舊版 blockmap(feed 只供應 B),log 會出現「Cannot download differentially, fallback to full download」,屬預期。
- **2026-09-30 實測結果**:步驟 2–5 全過(結束時自動套用、B 啟動後無新版、config.json 雜湊不變)。步驟 6 安裝成功(版本變 B),
  但安裝程式 `--force-run` 之後**沒有把 app 叫起來**;直接執行 `Setup.exe --updated /S --force-run` 也一樣 —— 在自動化 shell 裡
  NSIS `StdUtils.ExecShellAsUser` 沒啟動任何行程,**待使用者在一般桌面親測**「立即重啟並更新」是否會自動重新開啟。
- **2026-10-15 重測(v0.2.5 分支合併 main 後,A 0.0.90 / B 0.0.91)**:步驟 2–5 全過(下載檔 SHA256 = B、`--quit` → Auto install update on quit → 0.0.91、B 啟動 not-available);步驟 6 `--install-update` → quitAndInstall(silent, run after)→ 版本變 0.0.91,自動化 shell 下同樣沒有重新開啟(與上次相同);步驟 7 裝回 0.2.5、app-update.yml 指回 GitHub、config.json SHA256 不變。⚠ worktree 沒有自己的 node_modules → 腳本要在主 checkout 執行(electron-builder 路徑寫死 `<ROOT>/node_modules`)。

### 安裝中斷的復原(2026-12-23)
使用者回報「捷徑指向的項目 ExileAppraiser.exe 已變更或移至別處」:安裝程式先移走舊版再複製新版,中途關機兩版都沒有。防護分兩邊:

| 層 | 做什麼 | 在哪 |
|---|---|---|
| 安裝程式 | 動手前檢查磁碟空間(暫存 1200 MB、安裝位置 700 MB),不夠就不裝、把舊版開回來 | `main/build/installer.nsh` |
| 安裝程式 | 移走舊版前登記 HKCU `RunOnce`「下次登入再裝一次」,新版檔案齊全才刪;靜默更新時顯示小視窗 | 同上 |
| 程式 | 更新改在下次開啟時安裝;空間不夠不關程式,右下角說明;所有使用者安裝(要管理員權限)不自動裝,只提醒 | `updater-core.ts`、`install-space.ts`、`AppUpdater.ts` |
| 程式 | 啟動 10 秒後把桌面 / 開始功能表 / 工作列釘選中指向不存在檔案的本程式捷徑改指目前的 exe | `shortcut-repair.ts` |

- 寫在安裝程式裡的部分,從舊版升級上來的那一次就有效(執行的是新版安裝檔)。
- 使用者手動復原:重跑 `%LOCALAPPDATA%\exile-appraiser-updater\pending` 裡的安裝檔,或重新下載。
- **只涵蓋「只為目前使用者安裝」**(預設);不同位置裝了兩份時只修指向不存在檔案的捷徑,不會合併。
- 小視窗大小固定,每行最多約 16 個中文字(`main/test/installer-nsh.test.ts` 鎖住)。

```bash
npm run build
node scripts/installer-guard-test.mjs     # 約 5 分鐘;另一個名稱(EaInstallTest)打包真安裝檔裝到暫存目錄,在兩個時間點強制中斷再補裝,最後自己解除安裝
```
可攜版:每次開啟解壓到自己的暫存目錄(`portable.unpackDirName: true`,執行中再點一次不會動到正在用的檔案),異常結束留下的殘留由 `portable-temp.ts` 在 30 分鐘後清掉。

### 單一實例控制參數(第二個行程轉交主行程,自己立刻結束;沒有主行程時什麼都不做)
- `--quit`:主行程走與托盤「結束」相同的正常結束(exit code 0;2026-12-23 起不安裝更新,下次啟動才裝)。
- `--install-update`:等同關於頁「立即重啟並更新」(只在 `downloaded` 時有作用)。

## 相關文件
- [phase2-summary.md](phase2-summary.md)(WP3 自動更新摘要)
- [game-auto-switch.md](game-auto-switch.md)(`--ppz-log-file` 驗證 log)
- 專案守則:[../CLAUDE.md](../CLAUDE.md)

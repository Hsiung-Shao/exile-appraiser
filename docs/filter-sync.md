# 過濾器同步(ExileFilter,公開測試)

狀態:2026-12-15 在分支開發;**2026-12-16 隨 v0.8.0 合併**(網站 ExileFilter v0.9.0 同步上線,公開測試免費開放,之後可能改為 Patreon 訂閱開通;EA 端文案與網站一致:不會自動扣款、停止更新時遊戲資料夾裡的過濾器保留)。EA 不做任何付費判斷,過期由伺服器回 402。

`X-Filter-Reason` 另認 `author`(社群過濾器作者更新;顯示「作者更新了」),伺服器要送這個值才會出現,2026-12-16 伺服器仍送 `settings`。

規格只有一份,在過濾器網站的 repo(私有):`FilterBlade/docs/ea-sync.md`。這裡只記 EA 這邊怎麼實作;規格有缺漏或要改 API,先和網站那邊對齊,不要自己決定。

## 分工

- 網站伺服器:產生過濾器、判斷訂閱(402)、保存玩家設定。
- EA(本 repo,公開 MIT):配對、定時下載、驗證、備份、寫入遊戲資料夾、還原。**不放過濾器引擎、不改過濾器內容、不做任何付費判斷**,伺服器回的 `{ error }` 原樣顯示。

## 程式位置

| 檔案 | 內容 |
|---|---|
| `main/src/filter-sync/core.ts` | 純函式:主機常數 `FILTER_SYNC_BASE` / `FILTER_SYNC_DEV_BASE`、`isFilterSyncUrl`、檔名清理、回應分類與驗證(SHA-256 / 8 MB / 代別)、Retry-After、備份輪替 |
| `main/src/filter-sync/scheduler.ts` | 檢查時機:啟動、遊戲附著、每 6 小時、立即檢查(兩次至少隔 60 秒)、429 / 503 重試最多 3 次 |
| `main/src/filter-sync/service.ts` | 配對 / 檢查 / 寫入 / 備份 / 還原 / 解除;依賴全部注入 |
| `main/src/filter-sync/notice.ts` | 右下角通知字串(只提示在遊戲按「重新載入」,不送按鍵) |
| `main/src/http.ts` | `ALLOWED_HOSTS` 加入過濾器主機;`filterSyncFetch` 回原始位元組、不帶 cookie、記錄不寫標頭 |
| `main/src/main.ts` | 建立服務、接 `poeWindow.onAttach`、IPC `filter-sync-*`(全部 `preview: false`)、事件 `filter-sync-state`(不進 `PREVIEW_EVENTS`) |
| `renderer/src/web/settings/tabs/FilterSync.vue` | 設定 › 工具 › 過濾器(Beta) |

## 行為重點

- **沒配對不發任何請求**(排程的 `enabled()` = 有憑證且有代別)。
- 主機:正式版只准 `https://filter.hsiungshao.com`;開發版(未封裝)可用 `--filter-sync-base=http://localhost:5198` 改連本機測試伺服器,其他值一律忽略。
- 檢查時機:EA 啟動時、overlay 模式遊戲視窗附著時(`GameWindow.onAttach`)、其他時間每 6 小時、玩家按「立即檢查」。**window 模式沒有遊戲附著事件**,只有啟動 / 6 小時 / 立即檢查。啟動時遊戲已開著 → 兩個時機 60 秒內只檢查一次。
- 狀態碼:200 驗證後寫入;304 只更新上次檢查;401 刪憑證、顯示「已解除連結」;402 顯示伺服器訊息、不重試;429 / 503 依 `Retry-After`(夾在 5 秒 ~ 1 小時)最多再試 3 次。
- 驗證:`X-Content-SHA256` 對本文**位元組**(不經 `text()`,BOM 照留)、小於 8 MB、`X-Filter-Game` 等於配對時的代別;不符就丟棄並記錄。
- 檔名:`X-Filter-File` 解碼 → 只留最後一段 → 去掉 `<>:"|?*` 與控制字元、結尾的點與空白 → 副檔名一定是 `.filter`;Windows 保留名加 `_`。
- 資料夾:預設 `文件\My Games\Path of Exile 2`(poe2)/ `Path of Exile`(poe1),可在設定頁改;不存在就報錯、不自己建立;拒絕路徑中有 `onlinefilters` 的資料夾。改資料夾會清 ETag(下次重新下載)。**在設定頁換了資料夾就立刻檢查一次**(`changeFolder` → `scheduler.onFolderChanged`,不受 60 秒限制:剛啟動 / 剛配對發現找不到資料夾就改,原本會被擋、等到 6 小時後;位置沒變不檢查,伺服器要求稍後再試時照舊等)。找不到時按鈕變成主要的「選擇資料夾…」並說明去哪裡找,選好立刻檢查一次(2026-12-27)。
- 只覆蓋自己寫的檔案:記住上次寫入的檔名 + 雜湊。資料夾裡的同名檔和記錄不同 → 新版暫存在 `userData/filter-sync/pending.filter`,通知玩家,設定頁出現「備份後覆蓋 / 保留我的檔案」;保留 = 記下這一版的 ETag,同一版不再問。
- 安全寫入:同資料夾暫存檔(`.<檔名>.<亂數>.ea-tmp`)寫好再 rename;失敗時原檔不動、暫存檔刪掉。
- 備份:覆蓋 / 還原前把目前的檔存到 `userData/filter-sync/backups/<檔名>/<毫秒>.filter`,每份過濾器保留最近 3 版;還原後的檔當成 EA 自己寫的。
- 憑證:`safeStorage` 加密存 `userData/filter-sync/token.bin`;不可用就只放記憶體(設定頁提示下次啟動要重新配對)。憑證不進記錄、不進 `state.json`、不給 renderer。
- 解除連結:送 `DELETE /api/sync/device`(失敗照樣刪本機憑證),遊戲資料夾的檔案、備份與自訂資料夾留著。
- 不模擬按鍵:只用右下角通知提示「選項 › 遊戲 › 物品過濾器 › 重新載入」(守則 14)。

## 測試

- `main/test/filter-sync.test.ts`:檔名清理、主機白名單、回應分類(200 / 304 / 401 / 402 / 429 / 503 / 其他)、雜湊 / 代別 / 大小驗證、排程(假時鐘)、服務(暫存資料夾 + 假 fetch):配對 → 寫入 → 304 → 新版備份 → 還原 → 解除、只覆蓋自己寫的檔案、備份輪替、safeStorage 不可用、資料夾規則、BOM、安全寫入、IPC 守門。
- 端到端(手動):真的 HTTP 假伺服器 + 真的檔案系統跑過一次(2026-12-15)。

## 待實機確認

- Electron 裡的 `filterSyncFetch`(session fetch、`redirect: 'error'`)連正式主機 / 本機 5198。
- `safeStorage` 在使用者電腦上可用、重新啟動後憑證還在。
- overlay 模式遊戲啟動時的檢查、右下角通知出現在遊戲螢幕。
- 設定頁「更改…」資料夾對話框。

## 「文件」資料夾讀不到(2026-12-26 使用者回報)

Windows 的「文件」指到不存在的位置時 `app.getPath('documents')` 會丟例外。v0.8.0–v0.9.5 在啟動流程直接呼叫,main 停在半路:IPC 沒登錄,熱鍵、設定、瀏覽器設定全部沒反應(記錄:`Failed to get 'documents' path` → `No handler registered for 'config-load'`)。現在一律走 `main/src/known-folder.ts` `knownFolder`(文件 / 桌面),讀不到就用使用者資料夾底下的預設位置;過濾器資料夾不對時玩家可在設定頁自己選。**沒配對的人完全不讀「文件」資料夾**(使用者裁定):`documentsDir` 是函式,配對後要用到預設資料夾才呼叫。
舊版(v0.8.0–v0.9.5)的臨時解法:把「文件」資料夾建回 Windows 指定的位置(檔案總管 › 文件 › 右鍵內容 › 位置;磁碟不在就改回預設值)再重開程式。實測(假的使用者資料夾):沒有 `Documents` = 同一句錯誤,建立後就讀得到;建在別的位置沒有用。啟動流程其他錯誤改成說明後結束程式。

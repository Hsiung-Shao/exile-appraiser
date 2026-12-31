/**
 * 設定(取代上游 `web/Config.ts`)。
 *
 * 移植來的 Vue 元件仍呼叫 `AppConfig()`(取 language / fontSize / leagueId / accountName / useIntlSite)
 * (`fontSize` 現在是 `fsBase` 的唯讀別名,不進檔)
 * 與 `AppConfig<PriceCheckWidget>('price-check')`,所以這裡保留同名 API;
 * 但底層模型改成本專案的 realm 模型:
 * - `realm: 'intl' | 'tw'`(上游是 `pc-ggg | pc-garena` + `useIntlSite` 開關)
 * - `useIntlSite` 變成由 realm + language **推導**的唯讀屬性
 * - `leagueId` 按 game + realm 分開存(`leagueBy[game][realm]`;切區/切遊戲不會把別處的聯盟名帶過來)
 * - `game: poe1 | poe2` 決定載入哪個 adapter(main.ts 監看它重載資料與 app_i18n)
 * - `language` = 遊戲客戶端語言(決定資料集與剪貼簿解析);`uiLanguage` = 介面字串語言,兩者分開
 * - `theme` / `accent` / `fsBase` = 外觀(src/web/useTheme.ts 寫到 <html>)
 */
import { nextTick, reactive, shallowRef, watch } from 'vue'
import { REALMS, normPoe2TradeWeb, useEnglishNames, type Game, type Language, type Poe2TradeWeb, type Realm } from '@exile-appraiser/core/realm'
import type { PriceCheckWidget } from './overlay/interfaces'
import type { ChatCommand, HostConfigForMain, HotkeyRegistration, OcrLangSetting, OcrRegion, RegexBookmarkHotkey, StashSearchEntry } from '@ipc/types'
import { regexBookmarkHotkeyList } from './regex/bookmark-hotkeys'
import { Host } from './background/IPC'
import { dataLanguage } from './games/active'
import { createHostConfigSync } from './host-config-sync'
import { clampFsBase, normAccent, normBg, normBgFile, normTheme, DEFAULT_FS_BASE, type BgSettings, type Theme } from './useTheme'
import { defaultOcrBadgeStyle, normOcrBadgeStyle, type OcrBadgeStyle } from './overlay/badge-style'
import { normSettingsFontSize, normSettingsWindow, type SettingsWindowRect } from './settings/settings-window-geom'
import { RELATED_SCALE_DEFAULT, normRelatedItemsScale } from './related-items-scale'
import { normFloatMenuPos, normOverlayPos, type FloatMenuPos, type OverlayPos } from './overlay/float-menu-geom'
import { defaultGuideConfig, normGuideConfig, type CampaignGuideConfig } from './overlay/guide-config'
import { RUNE_UNIT_AUTO, normRuneUnit } from './overlay/rune-unit'
import { normRitualMin, normRitualUnitLang, type RitualMin, type RitualUnitLang } from './overlay/ritual-config'
import { normRunePriceShow, type RunePriceShow } from './overlay/rune-price'
import { defaultRatePairs, normRatePairs, type RatePairConfig } from './overlay/market-rate'
import { defaultPriceTrack, normPriceTrack, type PriceTrackConfig } from './overlay/price-track'
import { TIMER_DISPLAYS, TIMER_MODES, TIMER_SCALE_DEFAULT, TIMER_SCALE_MAX, TIMER_SCALE_MIN, clampInt, normTimerSound, type TimerDisplay, type TimerMode, type TimerSound } from './overlay/timer-display'
import { migratePoe1TownPreset, migratePoe2InterludePreset, normRoute, presetRoute, type Route } from '../../../core/src/speedrun/routes'
import { defaultListingLayout, normListingLayout } from './price-panel/listing-layout'
import { DEFAULT_SHOW_MECHANISM, normShowMechanism } from './price-panel/mechanism-visibility'
import { defaultOnlineFilterMemory, normOnlineFilterMemory } from './price-panel/online-filter-memory'
import { defaultListingCurrencyPairs, normListingCurrencyPairs } from './price-panel/currency-pair'
import { normMapCheckBookmark, type MapCheckRef } from './map-check-bookmark'
import { defaultGamepad, normGamepad, type GamepadBindingsConfig } from './gamepad-bindings'

/** 介面字串語言(與客戶端語言 `language` 分開)。 */
export type UiLanguage = 'cmn-Hant' | 'cmn-Hans' | 'en'

export const UI_LANGUAGES: readonly UiLanguage[] = ['cmn-Hant', 'cmn-Hans', 'en']

export function isUiLanguage (v: unknown): v is UiLanguage {
  return (UI_LANGUAGES as readonly unknown[]).includes(v)
}

/** 全新啟動(沒有設定檔)時的介面語言:系統語系是簡中(zh-CN / zh-SG / zh-Hans)就簡中,其他中文繁中,否則英文。 */
function systemUiLanguage (): UiLanguage {
  const lang = typeof navigator !== 'undefined' ? navigator.language : ''
  if (/^zh-(cn|sg|hans)\b/i.test(lang)) return 'cmn-Hans'
  return /^zh/i.test(lang) ? 'cmn-Hant' : 'en'
}

export interface Config {
  configVersion: number
  game: Game
  realm: Realm
  language: Language
  /** 介面語言;舊設定檔沒有這欄 → 沿用 `language`。 */
  uiLanguage: UiLanguage
  /** 主題(`<html data-theme>`)。 */
  theme: Theme
  /** 強調色 `#rrggbb`;空字串 = 跟主題。 */
  accent: string
  /** 基準字級 px(11–40,`--fs-base`);舊設定檔的 `fontSize: 16` → 13。 */
  fsBase: number
  /** 2026-10-01:自訂背景圖(查價面板與設定視窗;useTheme.ts `BgSettings`)。 */
  bg: BgSettings
  /** 聯盟選擇,依遊戲再依伺服器區分開存(舊版 `leagueByRealm` 讀檔時併入 `poe1`)。 */
  leagueBy: Record<Game, Partial<Record<Realm, string>>>
  /** 上次載入聯盟清單時看到的賽季聯盟(同樣依遊戲 / 伺服器區分);清單出現不同的賽季聯盟 = 新賽季 → 自動切過去(core `pickLeagueOnLoad`)。 */
  leagueSeenBy: Record<Game, Partial<Record<Realm, string>>>
  accountName: string
  restoreClipboard: boolean
  /** 2026-12-15:PoE2 國際服交易站網頁網域(core `setPoe2TradeWeb`;只影響開給玩家的網頁) */
  poe2TradeWeb: Poe2TradeWeb
  /** 快速查價主鍵(APT 語意:不含修飾鍵,如 `D`);實際熱鍵 = hotkeyHold + hotkey。 */
  hotkey: string
  /** 快速查價按住的修飾鍵(`Ctrl` / `Alt`);放開後移動滑鼠面板就關。 */
  hotkeyHold: string
  /** 鎖定查價(面板可點擊、不隨滑鼠消失)。 */
  hotkeyLocked: string
  /** 切換 overlay / 遊戲焦點。 */
  overlayKey: string
  /** 每款遊戲 overlay 附著的視窗標題(精確比對;舊版單一 `windowTitle` 讀檔時併入當時 game 那格)。 */
  windowTitleBy: Record<Game, string>
  /** 偵測到另一款遊戲視窗(且目前這款不在)就自動切換(overlay 模式由 main 重新啟動)。 */
  autoSwitchGame: boolean
  /** overlay 模式(false = 獨立小視窗備援);變更時 main 立即重新啟動。 */
  overlayMode: boolean
  /** 點 overlay 透明背景 = 關閉面板(APT `overlayBackgroundClose`)。 */
  overlayBackgroundClose: boolean
  priceCheck: PriceCheckWidget
  /** WP-S:PoE2 靈魂之井揭露面板熱鍵(overlay 模式 + PoE2 + 自動辨識開著才註冊;空字串 = 不註冊)。2026-10-01 起 = 暫停 / 繼續褻瀆自動辨識。 */
  /** 第 25 步:OCR 辨識語言(褻瀆 / 符文塑形共用):`follow` = 跟隨客戶端語言(預設)、`cmn-Hant` / `en` = 固定該語言包。舊設定檔沒有 = follow */
  ocrLang: OcrLangSetting
  hotkeyOcrReveal: string
  /** 2026-10-01:褻瀆(揭露面板)自動持續辨識(預設開;舊設定檔沒有 = 開)。 */
  revealAutoEnabled: boolean
  /** 2026-10-01:褻瀆自動辨識掃描間隔 ms(100–3000,預設 1000)。 */
  revealIntervalMs: number
  /** 2026-10-01 第 13 步:褻瀆徽章一組多候選時全部列出(預設關 = 只列最可能的一個 + 「+N」;只影響 overlay 顯示,不送 main)。 */
  revealShowAllCandidates: boolean
  /** WP-S:OCR 搜尋範圍(client 比例 0–1);null = 整個遊戲畫面自動找面板。 */
  ocrRegion: OcrRegion | null
  /** WP-S2:在遊戲畫面上框選 OCR 區域的熱鍵(預設空 = 不註冊;overlay 模式 + PoE2 才註冊)。 */
  hotkeyOcrRegion: string
  /** WP-R2:PoE2 符文塑形面板自動查價(預設關;overlay + PoE2 + 已框選區域才掃描)。 */
  runeshapeEnabled: boolean
  /** WP-R2:符文塑形面板區域(client 比例 0–1);null = 未框選。 */
  runeshapeRegion: OcrRegion | null
  /** WP-R2:掃描間隔 ms(100–3000,預設 1000)。 */
  runeshapeIntervalMs: number
  /** WP-R2:徽章顏色門檻(崇高石):< low 暗色、≥ high 金色、之間一般。 */
  runeshapeThresholds: RuneshapeThresholds
  /** 符文塑形徽章換算成哪一種通貨:`auto`(崇高石,滿 1 神聖石改神聖石)或 `currency|<英文名>`(overlay/rune-unit.ts) */
  runeshapePriceUnit: string
  /** 符文塑形徽章列哪個來源的價格:`both`(預設,上下兩列)/ `exchange`(官方通貨交易所上 1 小時均價)/ `ninja`;只看一邊時沒有才用另一邊,台服固定交易所(overlay/rune-price.ts) */
  runeshapePriceShow: RunePriceShow
  /** PoE1 倉庫價格疊層(碎片頁「一般」;預設開;只在 PoE1 + overlay 有作用)。 */
  stashPricesEnabled: boolean
  /** PoE2 祭祀面板價格(預設關,2026-12-31 使用者裁定;只在 PoE2 + overlay + 國際服有作用) */
  ritualPricesEnabled: boolean
  ritualRegion: OcrRegion | null
  /** 祭祀價格清單的位置(overlay 內左上角比例;null = 面板旁邊,跟著面板走);顯示時夾回畫面內、不回寫。不進 host-config */
  ritualListPos: OverlayPos | null
  ritualMin: RitualMin
  /** 祭祀清單的來源簡稱與通貨單位:`auto` = 跟著介面語言(預設)、`en` = CX / N、ex / div、`zh` = 市 / N、崇高 / 神聖 */
  ritualUnitLang: RitualUnitLang
  /** PoE1 倉庫價格疊層:掃描間隔 ms(100–3000,預設 1000)。 */
  stashPricesIntervalMs: number
  /** PoE1 倉庫價格疊層:倉庫格子大概範圍(client 比例;2026-11-26 起只當格子擬合的搜尋範圍;null = 預設 core `defaultStashRegion`)。舊版存的按鈕列區域(高 < 0.25,core `isLegacyStashRegion`)照讀但不採用,main 改用預設範圍。 */
  stashRegion: OcrRegion | null
  /** PoE1 倉庫價格疊層:徽章上顯示物品名稱(辨識檢視;預設開)。 */
  stashShowNames: boolean
  /** 2026-10-15 倉庫價值:讀每格堆疊數量,徽章改顯示小計並算整頁總價(預設開;main 依此讀不讀數量)。 */
  stashReadQuantity: boolean
  /** 2026-10-15 倉庫價格顯示方式:`auto` 一直偵測倉庫 / `hotkey` 按倉庫價格熱鍵才偵測(預設 auto;舊檔 / 壞值 = auto)。 */
  stashTriggerMode: 'auto' | 'hotkey'
  /** PoE1 倉庫價格疊層:徽章顏色門檻(混沌石):< low 暗色、≥ high 金色、之間一般(規則同符文塑形)。 */
  stashThresholds: RuneshapeThresholds
  /**
   * 第 11 步:OCR 徽章外觀(符文價格徽章與褻瀆徽章共用;字體 / 大小 / 粗體 / 外框陰影,三段價格色只給符文)。
   * 只影響 overlay 顯示,不送 main;舊設定檔沒有 → 預設(= 改版前外觀)。`overlay/badge-style.ts`。
   */
  ocrBadgeStyle: OcrBadgeStyle
  /** WP-R2:暫停 / 繼續自動查價的熱鍵(預設空 = 不註冊)。 */
  hotkeyRuneshapeToggle: string
  /** 2026-10-01:框選符文塑形面板區域的熱鍵(預設空 = 不註冊;overlay 模式 + PoE2 才註冊)。 */
  hotkeyRuneshapeRegion: string
  /** 2026-12-28:PoE2 祭祀面板重新辨識(預設空) */
  hotkeyRitualRefresh: string
  /** 2026-10-14:PoE1 倉庫價格暫停 / 繼續熱鍵(預設空 = 不註冊;overlay 模式 + PoE1 就註冊;倉庫價格關著時按下 = 啟動)。 */
  hotkeyStashToggle: string
  /** 2026-10-14:框選倉庫 OCR 區域的熱鍵(預設空 = 不註冊;overlay 模式 + PoE1 才註冊)。 */
  hotkeyStashRegion: string
  /** 自動更新(預設 true):安裝版背景下載、下次開啟程式時靜默套用;false = 手動下載 / 安裝(main/src/updater-core.ts)。 */
  autoUpdate: boolean
  /** 啟動時短暫顯示「已在背景執行」提示(預設 true;main/src/startup-toast.ts)。 */
  startupToast: boolean
  /** 第 34 步:有新版本時每 10 分鐘在右下角提醒(預設 true;舊設定檔沒有 = 開;main/src/update-reminder.ts)。 */
  updateReminder: boolean
  /** 第 34 步:提醒裡按「略過此版本」的版號(main 經 `update-reminder-skip` 事件寫進來;同版號不再提醒,新版號照常)。 */
  updateSkippedVersion: string | null
  /**
   * 第五輪 30.5:硬體加速(預設 false = 改版前一律關)。main 在 app ready 前同步讀設定檔決定(main/src/hw-accel.ts),
   * 改了要重新啟動才生效;不進 host-config。
   */
  hardwareAcceleration: boolean
  /** 2026-10-01:聊天指令熱鍵(移植 APT `commands`;預設同 APT)。 */
  commands: ChatCommand[]
  /** 2026-10-01:倉庫搜尋一鍵輸入熱鍵(預設空)。 */
  stashSearch: StashSearchEntry[]
  /** 2026-10-01(第 15 步,移植 APT):倉庫頁籤捲動 Ctrl + 滾輪(預設開;只在 overlay 模式、遊戲前景時有效)。 */
  stashScroll: boolean
  /**
   * 第 21 步:設定視窗大小 / 位置(CSS px,相對 overlay 左上角;只在 overlay 模式套用,拖曳結束才寫入)。
   * null = 置中預設(寬 min(50rem, 92vw)、高 min(38rem, 88vh));顯示時夾進 overlay 可視範圍(settings/settings-window-geom.ts)。
   */
  settingsWindow: SettingsWindowRect | null
  /** 第 21 步:設定視窗獨立字級(11–48 px);null = 跟隨全域 `fsBase`。只作用在設定視窗,查價面板不受影響。 */
  settingsFontSize: number | null
  /** 2026-10-06:查價面板旁「相關物品」的大小(70–400 %,100 = APT 原本大小;related-items-scale.ts)。 */
  relatedItemsScale: number
  /** 第 33 步:正則書籤快速面板熱鍵(預設空 = 不註冊;只在 overlay 模式)。 */
  hotkeyRegexQuick: string
  /** 第 33 步:打開設定時,設定視窗旁浮一排正則書籤(預設開;只在 overlay 模式)。 */
  regexBookmarkBar: boolean
  /**
   * 2026-10-08:APT 式懸浮選單的位置(overlay 內左上角的比例 0–1;拖曳放開才寫)。null = 左上角預設;
   * 顯示時夾回畫面內(overlay/float-menu-geom.ts)。
   */
  floatMenu: FloatMenuPos | null
  /** 2026-10-08:懸浮選單的速查表圖片檔名(`userData/cheatsheets/`;空 = 沒匯入)。規則同背景圖 `normBgFile`。 */
  cheatSheet: string
  /** 2026-11-24:匯入過的速查表檔名清單(可存多張;`cheatSheet` = 目前顯示的那張)。舊設定檔沒有 → 由 `cheatSheet` 帶入。 */
  cheatSheets: string[]
  /** 2026-10-08:速查表放大框釘住後調整的大小 / 位置(CSS px,同 settingsWindow 規則;放開才寫)。null = 選單旁到畫面邊的預設。 */
  cheatSheetZoom: SettingsWindowRect | null
  /**
   * 2026-10-15 H2:倉庫「本頁價值」卡的位置(overlay 內左上角比例 0–1;懸浮選單開著時拖曳、放開才寫)。
   * null = 倉庫面板底部預設(stash-view.ts `stashValueCardPos`);顯示時夾回畫面內、不回寫。只在 renderer 用,不進 host-config。
   */
  stashValueCard: OverlayPos | null
  /**
   * 2026-11-30:懸浮選單「物價追蹤」:開關(預設關)、兩代各自的釘選(poe.ninja 鍵)、顯示單位、
   * 「最貴」每組筆數。只在 renderer 用,不進 host-config(overlay/price-track.ts)。
   */
  priceTrack: PriceTrackConfig
  /** 2026-12-19:匯率列(查價面板最上方、懸浮選單市況)比較哪兩種通貨:兩代各自 1–3 組(overlay/market-rate.ts) */
  ratePairs: RatePairConfig
  /** 2026-11-09(移植 APT):游標下物品開 poedb / poe2db 頁的熱鍵(預設空 = 不註冊;兩種視窗模式都有) */
  hotkeyPoedb: string
  /** 2026-11-13(移植 APT / EE2 `openWiki`):游標下物品開 poewiki / poe2wiki 頁的熱鍵(預設空;註冊條件同 poedb) */
  hotkeyWiki: string
  /** 2026-11-18(移植 APT map-check):PoE1 游標下地圖的詞綴檢查熱鍵(預設空;只在 overlay + PoE1) */
  hotkeyMapCheck: string
  /** 地圖詞綴檢查用的正則書籤(資料夾 + 名稱;PoE1;null = 沒選過 → 只有一個地圖書籤時自動用它;false = 明確選不上色)。檢查視窗裡換書籤也寫這裡。只在 renderer 用,不進 host-config */
  mapCheckBookmark: MapCheckRef | null | false
  /** 2026-11-09(移植 APT 碼表):計時器開始 / 暫停、歸零熱鍵(預設空;只在 overlay 且 `timerDisplay` 不是 off) */
  hotkeyTimerToggle: string
  hotkeyTimerReset: string
  /** 計時器顯示時機:active = 跑著或有時間才顯示(預設)、always = 一直顯示、off = 關閉(熱鍵也不註冊) */
  timerDisplay: TimerDisplay
  /** 計時器位置(overlay 內左上角比例 0–1;懸浮選單開著時拖曳、放開才寫)。null = 畫面上方中間 */
  timerPos: OverlayPos | null
  /** 2026-12-11 計時器大小(百分比 TIMER_SCALE_MIN–MAX,預設 100;懸浮選單開著時拖右下角把手,或設定 › 計時器) */
  timerScale: number
  /** 2026-11-10 speedrun 計時器:暫停 / 撤銷分段 / 跳過分段熱鍵(預設空) */
  hotkeyTimerPause: string
  hotkeyTimerUndo: string
  hotkeyTimerSkip: string
  /** 兩代各一條路線(分段 / PB / 金段 / 嘗試次數 / 自動開始與分段;core/src/speedrun/routes.ts) */
  speedrun: { poe1: Route, poe2: Route }
  /** Client.txt 手動路徑(空 = 自動找:執行中的遊戲目錄 → 預設安裝位置) */
  clientLogPath: string
  /** 2026-12-06 章節助手(只 PoE1;overlay/guide-config.ts) */
  campaignGuide: CampaignGuideConfig
  /** 章節助手上一區 / 下一區熱鍵(預設空;只在 overlay + PoE1 + 章節助手開著) */
  hotkeyGuidePrev: string
  hotkeyGuideNext: string
  hotkeyGuideToggle: string
  /** 2026-12-21 手把熱鍵(查價 / 鎖定查價 / 懸浮選單;gamepad-bindings.ts) */
  gamepad: GamepadBindingsConfig
  /** 計時器顯示的分段列數(1–20) */
  speedrunRows: number
  /** 2026-11-28 計時器模式(speedrun / 一般計時器 / 倒數計時);非 speedrun 不讀 Client.txt */
  timerMode: TimerMode
  /** 倒數計時時長(秒,1–86400) */
  timerCountdownSec: number
  /** 一般計時器每幾分鐘響一次提醒(0 = 不提醒,最多 600) */
  timerAlertMin: number
  /** 一般計時器提醒 / 倒數歸零的音效 */
  timerSound: TimerSound
  // ---- 相容上游元件的推導屬性 ----
  readonly useIntlSite: boolean
  /** 上游元件讀的字級;= `fsBase`(不進檔)。 */
  readonly fontSize: number
  leagueId: string | undefined
}

export function defaultPriceCheck (): PriceCheckWidget {
  return {
    showRateLimitState: false,
    apiLatencySeconds: 2,
    collapseListings: 'api',
    smartInitialSearch: true,
    lockedInitialSearch: true,
    activateStockFilter: false,
    builtinBrowser: false,
    showSeller: false,
    searchStatRange: 10,
    showCursor: true,
    requestPricePrediction: false,
    merchantOnly: true,
    defaultCurrency: null,
    // PoE2 欄位:預設值照 Exiled Exchange 2 的 PriceCheckWindow.vue
    rememberCurrency: false,
    defaultAllSelected: false,
    itemHoverTooltip: 'keybind',
    alwaysShowTier: false,
    coreCurrency: 'exalted',
    currencyVolume: 'both',
    rememberListingType: false,
    initialDelay: 48,
    savedAugments: {},
    listingLayout: defaultListingLayout(), // 查價面板 B 改版 P4:掛單方塊 / 長條
    showMechanism: DEFAULT_SHOW_MECHANISM, // 2026-10-16:查價面板「機制」開關
    onlineFilterMemory: defaultOnlineFilterMemory(), // 2026-10-29:掛單卡「線上」選單自動記住
    listingCurrencyPair: defaultListingCurrencyPairs() // 2026-12-15:掛單卡只看 D/C、D/E、E/C 標價
  }
}

export const DEFAULT_WINDOW_TITLE: Readonly<Record<Game, string>> = { poe1: 'Path of Exile', poe2: 'Path of Exile 2' }

/** WP-S:靈魂之井揭露面板 OCR 預設熱鍵(當初為了避開已移除的「按住 Alt 藏 overlay」選了不含 Alt 的組合,沿用不改)。 */
export const DEFAULT_HOTKEY_OCR_REVEAL = 'Ctrl + Shift + R'

/** 第 25 步:OCR 辨識語言設定正規化(只認 `cmn-Hant` / `en`,其餘 / 缺欄位 → `follow` = 跟隨客戶端語言) */
export function normOcrLang (v: unknown): OcrLangSetting {
  return v === 'cmn-Hant' || v === 'en' ? v : 'follow'
}

/**
 * 第 34 步:「略過此版本」的版號正規化:`x.y.z`(可帶後綴,最多 40 字)才算數,其他 → null。
 * 與 main `update-reminder.ts` `normSkippedVersion` 同規則(`renderer/test/update-reminder-config.test.ts` 對照)。
 */
export function normSkippedVersion (v: unknown): string | null {
  return typeof v === 'string' && v.length <= 40 && /^\d+\.\d+\.\d+[0-9A-Za-z.+-]*$/.test(v) ? v : null
}

/** OCR 範圍:四個 0–1 的有限數且寬高 > 0 才算數,其餘 → null(整個畫面)。 */
export function normOcrRegion (v: unknown): OcrRegion | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const nums = [r.x, r.y, r.w, r.h]
  if (!nums.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)) return null
  const [x, y, w, h] = nums as number[]
  if (w <= 0 || h <= 0 || x + w > 1.0001 || y + h > 1.0001) return null
  return typeof r.a === 'number' && r.a > 0.2 && r.a < 10 ? { x, y, w, h, a: r.a } : { x, y, w, h }
}

/**
 * 聊天指令預設(移植自 APT `renderer/src/web/Config.ts` defaultConfig().commands,MIT):
 * `/hideout` = F5、`/exit` = F9,其餘四條沒有熱鍵;全部直接送出。
 */
export function defaultCommands (): ChatCommand[] {
  return [
    { text: '/hideout', hotkey: 'F5', send: true },
    { text: '/exit', hotkey: 'F9', send: true },
    { text: '@last ty', hotkey: '', send: true },
    { text: '/invite @last', hotkey: '', send: true },
    { text: '/tradewith @last', hotkey: '', send: true },
    { text: '/hideout @last', hotkey: '', send: true }
  ]
}

/** 最多幾條(與 main `MAX_TEXT_ACTIONS` 相同) */
export const MAX_TEXT_ENTRIES = 50

/** 聊天指令正規化:不是陣列 → 預設;每條 text 字串(最多 500 字)、hotkey 字串(APT 的 null → '')、send 布林(省略 = true) */
export function normCommands (v: unknown): ChatCommand[] {
  if (!Array.isArray(v)) return defaultCommands()
  return v.slice(0, MAX_TEXT_ENTRIES).filter(c => c && typeof c === 'object').map((c: Record<string, unknown>) => ({
    text: typeof c.text === 'string' ? c.text.slice(0, 500) : '',
    hotkey: typeof c.hotkey === 'string' ? c.hotkey : '',
    send: c.send !== false
  }))
}

/** 倉庫搜尋正規化:不是陣列 → 空;text 最多 250 字(遊戲搜尋框上限) */
export function normStashSearch (v: unknown): StashSearchEntry[] {
  if (!Array.isArray(v)) return []
  return v.slice(0, MAX_TEXT_ENTRIES).filter(s => s && typeof s === 'object').map((s: Record<string, unknown>) => ({
    text: typeof s.text === 'string' ? s.text.slice(0, 250) : '',
    hotkey: typeof s.hotkey === 'string' ? s.hotkey : ''
  }))
}

/** Poe Regex「加到倉庫搜尋」:能不能加(空白 / 超過 250 字 = invalid;已有同字串 = duplicate;清單滿了 = invalid) */
export function addStashSearchEntry (list: StashSearchEntry[], text: string): 'added' | 'duplicate' | 'invalid' {
  const q = text.trim()
  if (!q || q.length > 250 || list.length >= MAX_TEXT_ENTRIES) return 'invalid'
  return list.some(s => s.text.trim() === q) ? 'duplicate' : 'added'
}

/** WP-R2:徽章顏色門檻(單位:崇高石) */
export interface RuneshapeThresholds {
  low: number
  high: number
}
export const DEFAULT_RUNESHAPE_THRESHOLDS: Readonly<RuneshapeThresholds> = { low: 0.5, high: 5 }
export const DEFAULT_RUNESHAPE_INTERVAL_MS = 1000

/** 掃描間隔夾限(符文塑形與褻瀆共用;main `panel-scan.ts` 的 `SCAN_INTERVAL_MIN_MS` / `MAX` 同值)。下限 2026-10-01 由 500 放寬到 100 */
export const SCAN_INTERVAL_MIN_MS = 100
export const SCAN_INTERVAL_MAX_MS = 3000
/** 低於這個值設定頁顯示 CPU 負擔提示 */
export const SCAN_INTERVAL_CPU_WARN_MS = 500

/** PoE1 倉庫價格疊層:徽章顏色門檻(混沌石) */
export const DEFAULT_STASH_THRESHOLDS: Readonly<RuneshapeThresholds> = { low: 5, high: 50 }

/** WP-R2:掃描間隔 100–3000 ms(main `clampScanInterval` 同規則);不是數字 → 1000 */
export function clampRuneshapeInterval (v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_RUNESHAPE_INTERVAL_MS
  return Math.min(SCAN_INTERVAL_MAX_MS, Math.max(SCAN_INTERVAL_MIN_MS, Math.round(v)))
}

/** WP-R2:門檻正規化:兩個非負有限數,high < low 時對調;壞掉 → 預設 */
export function normRuneshapeThresholds (v: unknown, def: Readonly<RuneshapeThresholds> = DEFAULT_RUNESHAPE_THRESHOLDS): RuneshapeThresholds {
  if (!v || typeof v !== 'object') return { ...def }
  const r = v as Record<string, unknown>
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
  const low = ok(r.low) ? r.low : def.low
  const high = ok(r.high) ? r.high : def.high
  return high < low ? { low: high, high: low } : { low, high }
}

function createConfig (): Config {
  const base = {
    // 2 = 2026-11-18 章節自動分段預設開(舊檔遷移見 applyLoaded)
    configVersion: 5,
    game: 'poe1' as Game,
    realm: 'intl' as Realm,
    language: 'cmn-Hant' as Language,
    uiLanguage: systemUiLanguage(),
    theme: 'slate' as Theme,
    accent: '',
    fsBase: DEFAULT_FS_BASE,
    bg: normBg(undefined), // 第 26 步:layout 是巢狀物件,不能淺拷貝 BG_DEFAULT(會共用、改到常數)
    leagueBy: { poe1: {}, poe2: {} } as Record<Game, Partial<Record<Realm, string>>>,
    leagueSeenBy: { poe1: {}, poe2: {} } as Record<Game, Partial<Record<Realm, string>>>,
    accountName: '',
    restoreClipboard: false,
    poe2TradeWeb: 'pathofexile2' as Poe2TradeWeb,
    hotkey: 'D',
    hotkeyHold: 'Ctrl',
    hotkeyLocked: 'Ctrl + Alt + D',
    overlayKey: 'Shift + Space',
    windowTitleBy: { ...DEFAULT_WINDOW_TITLE },
    autoSwitchGame: true,
    overlayMode: true,
    overlayBackgroundClose: true,
    priceCheck: defaultPriceCheck(),
    ocrLang: 'follow' as OcrLangSetting,
    hotkeyOcrReveal: DEFAULT_HOTKEY_OCR_REVEAL,
    revealAutoEnabled: true,
    revealIntervalMs: DEFAULT_RUNESHAPE_INTERVAL_MS,
    revealShowAllCandidates: false,
    ocrRegion: null as OcrRegion | null,
    hotkeyOcrRegion: '',
    runeshapeEnabled: false,
    runeshapeRegion: null as OcrRegion | null,
    runeshapeIntervalMs: DEFAULT_RUNESHAPE_INTERVAL_MS,
    runeshapeThresholds: { ...DEFAULT_RUNESHAPE_THRESHOLDS },
    runeshapePriceUnit: RUNE_UNIT_AUTO,
    runeshapePriceShow: 'both' as RunePriceShow,
    stashPricesEnabled: true,
    ritualPricesEnabled: false,
    ritualRegion: null as OcrRegion | null,
    ritualListPos: null as OverlayPos | null,
    ritualMin: normRitualMin(null),
    ritualUnitLang: 'auto' as RitualUnitLang,
    stashPricesIntervalMs: DEFAULT_RUNESHAPE_INTERVAL_MS,
    stashRegion: null as OcrRegion | null,
    stashShowNames: true,
    stashReadQuantity: true,
    stashTriggerMode: 'auto' as 'auto' | 'hotkey',
    stashThresholds: { ...DEFAULT_STASH_THRESHOLDS },
    ocrBadgeStyle: defaultOcrBadgeStyle(),
    hotkeyRuneshapeToggle: '',
    hotkeyRuneshapeRegion: '',
    hotkeyRitualRefresh: '',
    hotkeyStashToggle: '',
    hotkeyStashRegion: '',
    autoUpdate: true,
    startupToast: true,
    updateReminder: true,
    updateSkippedVersion: null as string | null,
    hardwareAcceleration: false,
    commands: defaultCommands(),
    stashSearch: [] as StashSearchEntry[],
    stashScroll: true,
    settingsWindow: null as SettingsWindowRect | null,
    settingsFontSize: null as number | null,
    relatedItemsScale: RELATED_SCALE_DEFAULT,
    hotkeyRegexQuick: '',
    regexBookmarkBar: true,
    floatMenu: null as FloatMenuPos | null,
    cheatSheet: '',
    cheatSheets: [] as string[],
    cheatSheetZoom: null as SettingsWindowRect | null,
    stashValueCard: null as OverlayPos | null,
    priceTrack: defaultPriceTrack(),
    ratePairs: defaultRatePairs(),
    hotkeyPoedb: '',
    hotkeyWiki: '',
    hotkeyMapCheck: '',
    mapCheckBookmark: null as MapCheckRef | null | false,
    hotkeyTimerToggle: '',
    hotkeyTimerReset: '',
    timerDisplay: 'active' as TimerDisplay,
    timerPos: null as OverlayPos | null,
    timerScale: TIMER_SCALE_DEFAULT,
    hotkeyTimerPause: '',
    hotkeyTimerUndo: '',
    hotkeyTimerSkip: '',
    speedrun: speedrunPresets(systemUiLanguage() === 'en' ? 'en' : 'cmn-Hant'),
    clientLogPath: '',
    campaignGuide: defaultGuideConfig(),
    hotkeyGuidePrev: '',
    hotkeyGuideNext: '',
    hotkeyGuideToggle: '',
    gamepad: defaultGamepad(),
    speedrunRows: 5,
    timerMode: 'speedrun' as TimerMode,
    timerCountdownSec: 300,
    timerAlertMin: 0,
    timerSound: normTimerSound(undefined)
  }
  return {
    ...base,
    get useIntlSite (): boolean {
      // 第 27 步:依目前查價資料集的語系(國際服會依複製文字自動判斷語言,可能 ≠ 客戶端語言設定)
      return useEnglishNames(this.realm, dataLanguage.value ?? this.language)
    },
    get fontSize (): number {
      return this.fsBase
    },
    get leagueId (): string | undefined {
      return this.leagueBy[this.game]?.[this.realm]
    },
    set leagueId (id: string | undefined) {
      this.leagueBy = { ...this.leagueBy, [this.game]: { ...this.leagueBy[this.game], [this.realm]: id } }
    }
  }
}

const config = reactive<Config>(createConfig())

export function AppConfig (): Config
export function AppConfig<T> (widget: 'price-check'): T
export function AppConfig (widget?: 'price-check'): unknown {
  if (widget === 'price-check') return config.priceCheck
  return config
}

/** 上游同名函式:目前 realm 的 host(交易站 API 與網頁共用)。 */
export function poeWebApi (): string {
  return REALMS[config.realm].host
}

/** 只序列化資料欄位(getter 不進檔)。 */
function serialize (): string {
  const { configVersion, game, realm, language, uiLanguage, theme, accent, fsBase, leagueBy, accountName, restoreClipboard, priceCheck } = config
  const { hotkey, hotkeyHold, hotkeyLocked, overlayKey, windowTitleBy, autoSwitchGame, overlayMode, overlayBackgroundClose } = config
  return JSON.stringify({
    configVersion, game, realm, language, uiLanguage, theme, accent, fsBase, bg: config.bg, leagueBy, leagueSeenBy: config.leagueSeenBy, accountName, restoreClipboard,
    poe2TradeWeb: config.poe2TradeWeb,
    hotkey, hotkeyHold, hotkeyLocked, overlayKey, windowTitleBy, autoSwitchGame, overlayMode, overlayBackgroundClose,
    priceCheck,
    ocrLang: config.ocrLang,
    hotkeyOcrReveal: config.hotkeyOcrReveal, ocrRegion: config.ocrRegion, hotkeyOcrRegion: config.hotkeyOcrRegion,
    revealAutoEnabled: config.revealAutoEnabled,
    revealIntervalMs: config.revealIntervalMs,
    revealShowAllCandidates: config.revealShowAllCandidates,
    runeshapeEnabled: config.runeshapeEnabled,
    runeshapeRegion: config.runeshapeRegion,
    runeshapeIntervalMs: config.runeshapeIntervalMs,
    runeshapeThresholds: config.runeshapeThresholds,
    runeshapePriceUnit: config.runeshapePriceUnit,
    runeshapePriceShow: config.runeshapePriceShow,
    stashPricesEnabled: config.stashPricesEnabled,
    ritualPricesEnabled: config.ritualPricesEnabled,
    ritualRegion: config.ritualRegion,
    ritualListPos: config.ritualListPos,
    ritualMin: { ...config.ritualMin },
    ritualUnitLang: config.ritualUnitLang,
    stashPricesIntervalMs: config.stashPricesIntervalMs,
    stashRegion: config.stashRegion,
    stashShowNames: config.stashShowNames,
    stashReadQuantity: config.stashReadQuantity,
    stashTriggerMode: config.stashTriggerMode,
    stashThresholds: config.stashThresholds,
    ocrBadgeStyle: config.ocrBadgeStyle,
    hotkeyRuneshapeToggle: config.hotkeyRuneshapeToggle,
    hotkeyRuneshapeRegion: config.hotkeyRuneshapeRegion,
    hotkeyRitualRefresh: config.hotkeyRitualRefresh,
    hotkeyStashToggle: config.hotkeyStashToggle,
    hotkeyStashRegion: config.hotkeyStashRegion,
    autoUpdate: config.autoUpdate,
    startupToast: config.startupToast,
    updateReminder: config.updateReminder,
    updateSkippedVersion: config.updateSkippedVersion,
    hardwareAcceleration: config.hardwareAcceleration,
    commands: config.commands,
    stashSearch: config.stashSearch,
    stashScroll: config.stashScroll,
    settingsWindow: config.settingsWindow,
    settingsFontSize: config.settingsFontSize,
    relatedItemsScale: config.relatedItemsScale,
    hotkeyRegexQuick: config.hotkeyRegexQuick,
    regexBookmarkBar: config.regexBookmarkBar,
    floatMenu: config.floatMenu,
    cheatSheet: config.cheatSheet,
    cheatSheets: config.cheatSheets,
    cheatSheetZoom: config.cheatSheetZoom,
    stashValueCard: config.stashValueCard,
    priceTrack: config.priceTrack,
    ratePairs: config.ratePairs,
    hotkeyPoedb: config.hotkeyPoedb,
    hotkeyWiki: config.hotkeyWiki,
    hotkeyMapCheck: config.hotkeyMapCheck,
    mapCheckBookmark: config.mapCheckBookmark,
    hotkeyTimerToggle: config.hotkeyTimerToggle,
    hotkeyTimerReset: config.hotkeyTimerReset,
    timerDisplay: config.timerDisplay,
    timerPos: config.timerPos,
    timerScale: config.timerScale,
    hotkeyTimerPause: config.hotkeyTimerPause,
    hotkeyTimerUndo: config.hotkeyTimerUndo,
    hotkeyTimerSkip: config.hotkeyTimerSkip,
    speedrun: config.speedrun,
    clientLogPath: config.clientLogPath,
    campaignGuide: config.campaignGuide,
    hotkeyGuidePrev: config.hotkeyGuidePrev,
    hotkeyGuideNext: config.hotkeyGuideNext,
    hotkeyGuideToggle: config.hotkeyGuideToggle,
    gamepad: config.gamepad,
    speedrunRows: config.speedrunRows,
    timerMode: config.timerMode,
    timerCountdownSec: config.timerCountdownSec,
    timerAlertMin: config.timerAlertMin,
    timerSound: config.timerSound
  }, null, 2)
}

/** 兩代的內建路線(章節名依介面語言) */
function speedrunPresets (lang: 'cmn-Hant' | 'en'): { poe1: Route, poe2: Route } {
  return { poe1: presetRoute('poe1', lang), poe2: presetRoute('poe2', lang) }
}

function applyLoaded (raw: string) {
  const loaded = JSON.parse(raw) as Partial<Omit<Config, 'fontSize'>> & {
    leagueByRealm?: Partial<Record<Realm, string>>, windowTitle?: string, fontSize?: unknown
  }
  const fresh = createConfig()
  for (const key of ['game', 'realm', 'language', 'accountName', 'restoreClipboard', 'hotkey',
    'hotkeyHold', 'hotkeyLocked', 'overlayKey', 'autoSwitchGame', 'overlayMode', 'overlayBackgroundClose'] as const) {
    // 型別不對的欄位略過用預設;不能讓一個壞值拋錯、使後面整份設定都沒載入
    if (loaded[key] !== undefined && typeof loaded[key] === typeof fresh[key]) (config as any)[key] = loaded[key]
  }
  config.poe2TradeWeb = normPoe2TradeWeb(loaded.poe2TradeWeb) // 壞值 / 舊檔 → pathofexile2.com
  // 舊版設定 `hotkey: 'Ctrl+D'`(整組)→ APT 語意:主鍵 `D` + 按住 `Ctrl`
  if (typeof loaded.hotkey === 'string' && loaded.hotkey.includes('+') && loaded.hotkeyHold === undefined) {
    const keys = loaded.hotkey.split('+').map(k => k.trim()).filter(Boolean)
    const mods = keys.filter(k => /^(ctrl|control|alt|shift)$/i.test(k))
    const main = keys.filter(k => !mods.includes(k))
    if (mods.length === 1 && main.length === 1) {
      config.hotkeyHold = /^alt$/i.test(mods[0]) ? 'Alt' : /^shift$/i.test(mods[0]) ? 'Shift' : 'Ctrl'
      config.hotkey = main[0].length === 1 ? main[0].toUpperCase() : main[0]
    } else {
      config.hotkey = fresh.hotkey
      config.hotkeyHold = fresh.hotkeyHold
    }
  }
  if (!(config.realm in REALMS)) config.realm = fresh.realm
  if (config.language !== 'cmn-Hant' && config.language !== 'en') config.language = fresh.language
  if (config.game !== 'poe1' && config.game !== 'poe2') config.game = fresh.game
  // 介面語言:舊設定檔沒有 → 跟客戶端語言(升級後畫面語言不變)
  config.uiLanguage = isUiLanguage(loaded.uiLanguage)
    ? loaded.uiLanguage
    : config.language
  config.theme = normTheme(loaded.theme)
  config.accent = normAccent(loaded.accent)
  // 自訂背景圖:舊設定檔沒有 → 預設(沒選圖);檔名不合法(含路徑字元 / 非 png·jpg·webp)→ 清成 ''
  config.bg = normBg(loaded.bg)
  // 字級:新欄位 fsBase;舊欄位 fontSize(px,套在 #app)16 = 舊預設 → 13 = 新預設,其他夾到 11–40
  if (typeof loaded.fsBase === 'number') {
    config.fsBase = clampFsBase(loaded.fsBase)
  } else if (typeof loaded.fontSize === 'number') {
    config.fsBase = loaded.fontSize === 16 ? DEFAULT_FS_BASE : clampFsBase(loaded.fontSize)
  } else {
    config.fsBase = fresh.fsBase
  }
  // 舊版只有 PoE1:`leagueByRealm` → `leagueBy.poe1`
  config.leagueBy = {
    poe1: { ...(loaded.leagueByRealm ?? {}), ...(loaded.leagueBy?.poe1 ?? {}) },
    poe2: { ...(loaded.leagueBy?.poe2 ?? {}) }
  }
  config.leagueSeenBy = { poe1: { ...(loaded.leagueSeenBy?.poe1 ?? {}) }, poe2: { ...(loaded.leagueSeenBy?.poe2 ?? {}) } }
  config.priceCheck = { ...fresh.priceCheck, ...(loaded.priceCheck ?? {}) }
  config.priceCheck.listingLayout = normListingLayout(config.priceCheck.listingLayout) // 壞值逐欄回預設
  config.priceCheck.showMechanism = normShowMechanism(config.priceCheck.showMechanism) // 壞值回關
  config.priceCheck.onlineFilterMemory = normOnlineFilterMemory(config.priceCheck.onlineFilterMemory) // 壞值逐欄丟棄
  config.priceCheck.listingCurrencyPair = normListingCurrencyPairs(config.priceCheck.listingCurrencyPair) // 壞值逐欄回全部
  // 視窗標題改成每遊戲一格;舊版單一 `windowTitle` 併入當時 game 那格(已有 windowTitleBy 的不動)
  const titles = { ...fresh.windowTitleBy }
  for (const g of ['poe1', 'poe2'] as const) {
    const v = loaded.windowTitleBy?.[g]
    if (typeof v === 'string' && v.trim()) titles[g] = v
  }
  if (loaded.windowTitleBy === undefined && typeof loaded.windowTitle === 'string' && loaded.windowTitle.trim()) {
    titles[config.game] = loaded.windowTitle
  }
  config.windowTitleBy = titles
  if (typeof config.autoSwitchGame !== 'boolean') config.autoSwitchGame = fresh.autoSwitchGame
  // 舊設定檔的 `dustDockRatio`(WP-Q 拆粉停靠比例;2026-09-30 拆粉排行移進設定視窗後不再使用):
  // 這裡只挑已知欄位,舊鍵直接略過,下次存檔就不會再寫出
  // WP-S:舊設定檔沒有 → 預設熱鍵;使用者清成空字串 = 停用(保留空字串)
  // 第 25 步:OCR 辨識語言(舊設定檔沒有 / 壞值 → follow)
  config.ocrLang = normOcrLang(loaded.ocrLang)
  config.hotkeyOcrReveal = typeof loaded.hotkeyOcrReveal === 'string' ? loaded.hotkeyOcrReveal : fresh.hotkeyOcrReveal
  config.ocrRegion = normOcrRegion(loaded.ocrRegion)
  // 2026-10-01:褻瀆自動辨識(舊設定檔沒有 → 開;只有明確 false 才關)、掃描間隔同符文塑形的夾限
  config.revealAutoEnabled = loaded.revealAutoEnabled !== false
  config.revealIntervalMs = clampRuneshapeInterval(loaded.revealIntervalMs)
  // 第 13 步:徽章全部候選(舊設定檔沒有 → 關;只有明確 true 才開)
  config.revealShowAllCandidates = loaded.revealShowAllCandidates === true
  // WP-S2:框選熱鍵預設空字串(不註冊)
  config.hotkeyOcrRegion = typeof loaded.hotkeyOcrRegion === 'string' ? loaded.hotkeyOcrRegion : fresh.hotkeyOcrRegion
  // WP-R2:符文塑形自動查價(舊設定檔沒有 → 預設關、未框選、1000 ms)
  config.runeshapeEnabled = loaded.runeshapeEnabled === true
  config.runeshapeRegion = normOcrRegion(loaded.runeshapeRegion)
  config.runeshapeIntervalMs = clampRuneshapeInterval(loaded.runeshapeIntervalMs)
  config.runeshapeThresholds = normRuneshapeThresholds(loaded.runeshapeThresholds)
  config.runeshapePriceUnit = normRuneUnit(loaded.runeshapePriceUnit)
  config.runeshapePriceShow = normRunePriceShow(loaded.runeshapePriceShow)
  // PoE1 倉庫價格疊層(舊設定檔沒有 → 開、1000 ms、顯示名稱、預設門檻)
  config.stashPricesEnabled = loaded.stashPricesEnabled !== false
  // 2026-12-31 使用者裁定預設關:configVersion 5 以前存的 true 是舊預設,更新後一律關一次;之後自己開的照記住
  config.ritualPricesEnabled = loaded.ritualPricesEnabled === true && typeof loaded.configVersion === 'number' && loaded.configVersion >= 5
  config.ritualRegion = normOcrRegion(loaded.ritualRegion)
  config.ritualListPos = normOverlayPos(loaded.ritualListPos)
  config.ritualMin = normRitualMin(loaded.ritualMin)
  config.ritualUnitLang = normRitualUnitLang(loaded.ritualUnitLang)
  config.stashPricesIntervalMs = clampRuneshapeInterval(loaded.stashPricesIntervalMs)
  config.stashRegion = normOcrRegion(loaded.stashRegion)
  config.stashShowNames = loaded.stashShowNames !== false
  config.stashReadQuantity = loaded.stashReadQuantity !== false
  config.stashTriggerMode = loaded.stashTriggerMode === 'hotkey' ? 'hotkey' : 'auto'
  config.stashThresholds = normRuneshapeThresholds(loaded.stashThresholds, DEFAULT_STASH_THRESHOLDS)
  // 第 11 步:徽章外觀(舊設定檔沒有 → 預設;壞值逐欄回預設)
  config.ocrBadgeStyle = normOcrBadgeStyle(loaded.ocrBadgeStyle)
  config.hotkeyRuneshapeToggle = typeof loaded.hotkeyRuneshapeToggle === 'string' ? loaded.hotkeyRuneshapeToggle : fresh.hotkeyRuneshapeToggle
  // 2026-10-01:符文塑形框選熱鍵(舊設定檔沒有 → 空字串 = 不註冊)
  config.hotkeyRuneshapeRegion = typeof loaded.hotkeyRuneshapeRegion === 'string' ? loaded.hotkeyRuneshapeRegion : fresh.hotkeyRuneshapeRegion
  config.hotkeyRitualRefresh = typeof loaded.hotkeyRitualRefresh === 'string' ? loaded.hotkeyRitualRefresh : fresh.hotkeyRitualRefresh
  // 2026-10-14:倉庫價格暫停 / 框選熱鍵(舊設定檔沒有 → 空字串 = 不註冊)
  config.hotkeyStashToggle = typeof loaded.hotkeyStashToggle === 'string' ? loaded.hotkeyStashToggle : fresh.hotkeyStashToggle
  config.hotkeyStashRegion = typeof loaded.hotkeyStashRegion === 'string' ? loaded.hotkeyStashRegion : fresh.hotkeyStashRegion
  // 自動更新:舊設定檔沒有 → 預設開;只有明確 false 才關
  config.autoUpdate = loaded.autoUpdate !== false
  // 啟動提示:舊設定檔沒有 → 預設開;只有明確 false 才關
  config.startupToast = loaded.startupToast !== false
  // 第 34 步:更新提醒(舊設定檔沒有 → 開;只有明確 false 才關)、略過的版號(壞值 → null)
  config.updateReminder = loaded.updateReminder !== false
  config.updateSkippedVersion = normSkippedVersion(loaded.updateSkippedVersion)
  // 第五輪 30.5:硬體加速:舊設定檔沒有 → 關(改版前行為);只有明確 true 才開
  config.hardwareAcceleration = loaded.hardwareAcceleration === true
  // 聊天指令:舊設定檔沒有 → APT 預設六條;倉庫搜尋 → 空
  config.commands = normCommands(loaded.commands)
  config.stashSearch = normStashSearch(loaded.stashSearch)
  // 倉庫頁籤捲動:舊設定檔沒有 → 預設開;只有明確 false 才關(同 APT 預設)
  config.stashScroll = loaded.stashScroll !== false
  // 第 21 步:設定視窗大小 / 位置與獨立字級(舊設定檔沒有 → null = 置中預設 / 跟隨全域;壞值 → null)
  config.settingsWindow = normSettingsWindow(loaded.settingsWindow)
  config.settingsFontSize = normSettingsFontSize(loaded.settingsFontSize)
  // 2026-10-06:相關物品大小(舊設定檔沒有 → 100;壞值 → 100;超出範圍夾回)
  config.relatedItemsScale = normRelatedItemsScale(loaded.relatedItemsScale)
  // 第 33 步:正則書籤快速面板熱鍵(舊設定檔沒有 → 空 = 不註冊)、設定視窗旁的書籤列(舊設定檔沒有 → 開;只有明確 false 才關)
  config.hotkeyRegexQuick = typeof loaded.hotkeyRegexQuick === 'string' ? loaded.hotkeyRegexQuick : fresh.hotkeyRegexQuick
  config.regexBookmarkBar = loaded.regexBookmarkBar !== false
  // 2026-10-08:懸浮選單位置 / 速查表(舊設定檔沒有 → 左上角預設 / 沒匯入;壞值同)
  config.floatMenu = normFloatMenuPos(loaded.floatMenu)
  config.cheatSheet = normBgFile(loaded.cheatSheet)
  config.cheatSheets = normCheatSheets(loaded.cheatSheets, config.cheatSheet)
  config.cheatSheetZoom = normSettingsWindow(loaded.cheatSheetZoom)
  // 2026-10-15 H2:倉庫價值卡位置(舊設定檔沒有 / 壞值 → null = 面板底部預設)
  config.stashValueCard = normOverlayPos(loaded.stashValueCard)
  // 2026-11-30:物價追蹤(設定檔沒有 → 預設;純量欄位壞值逐欄回預設,釘選清單只確認是陣列)
  config.priceTrack = normPriceTrack(loaded.priceTrack)
  config.ratePairs = normRatePairs(loaded.ratePairs)
  // 2026-11-09:poedb / 計時器(舊設定檔沒有 / 壞值 → 空熱鍵、active、null)
  config.hotkeyPoedb = typeof loaded.hotkeyPoedb === 'string' ? loaded.hotkeyPoedb : fresh.hotkeyPoedb
  config.hotkeyWiki = typeof loaded.hotkeyWiki === 'string' ? loaded.hotkeyWiki : fresh.hotkeyWiki
  config.hotkeyMapCheck = typeof loaded.hotkeyMapCheck === 'string' ? loaded.hotkeyMapCheck : fresh.hotkeyMapCheck
  config.mapCheckBookmark = normMapCheckBookmark(loaded.mapCheckBookmark)
  config.hotkeyTimerToggle = typeof loaded.hotkeyTimerToggle === 'string' ? loaded.hotkeyTimerToggle : fresh.hotkeyTimerToggle
  config.hotkeyTimerReset = typeof loaded.hotkeyTimerReset === 'string' ? loaded.hotkeyTimerReset : fresh.hotkeyTimerReset
  config.timerDisplay = TIMER_DISPLAYS.includes(loaded.timerDisplay as TimerDisplay) ? loaded.timerDisplay as TimerDisplay : fresh.timerDisplay
  config.timerPos = normOverlayPos(loaded.timerPos)
  config.timerScale = clampInt(loaded.timerScale, TIMER_SCALE_MIN, TIMER_SCALE_MAX, TIMER_SCALE_DEFAULT)
  // 2026-11-10 speedrun(舊設定檔沒有 → 內建路線;壞值見 normRoute)
  config.hotkeyTimerPause = typeof loaded.hotkeyTimerPause === 'string' ? loaded.hotkeyTimerPause : fresh.hotkeyTimerPause
  config.hotkeyTimerUndo = typeof loaded.hotkeyTimerUndo === 'string' ? loaded.hotkeyTimerUndo : fresh.hotkeyTimerUndo
  config.hotkeyTimerSkip = typeof loaded.hotkeyTimerSkip === 'string' ? loaded.hotkeyTimerSkip : fresh.hotkeyTimerSkip
  const sr = (loaded.speedrun && typeof loaded.speedrun === 'object' ? loaded.speedrun : {}) as Record<string, unknown>
  const routeLang = config.uiLanguage === 'en' ? 'en' : 'cmn-Hant'
  // 內容相同就沿用原本的路線物件:計時器綁路線物件,換掉會重設進行中的計時(審查 2026-11-10:預覽端存任何設定都會觸發重新套用)
  const keepRoute = (old: Route | undefined, next: Route): Route => old && JSON.stringify(old) === JSON.stringify(next) ? old : next
  config.speedrun = {
    poe1: keepRoute(config.speedrun?.poe1, normRoute(sr.poe1, 'poe1', routeLang)),
    poe2: keepRoute(config.speedrun?.poe2, normRoute(sr.poe2, 'poe2', routeLang))
  }
  // 2026-11-18 使用者裁定章節自動分段預設開:舊檔存的 false 是舊預設,打開一次;之後使用者關掉照記住
  if (!(typeof loaded.configVersion === 'number' && loaded.configVersion >= 2)) {
    config.speedrun.poe1.autoSplit = true
    config.speedrun.poe2.autoSplit = true
  }
  // 2026-11-20 PoE1 內建斷點改成社群斷點:沒改過的舊內建路線換一次(紀錄作廢);之後使用者自己選回城鎮的不動
  if (!(typeof loaded.configVersion === 'number' && loaded.configVersion >= 3)) {
    config.speedrun.poe1 = migratePoe1TownPreset(config.speedrun.poe1)
  }
  // 2026-12-11 PoE2 1.0 拿掉三個間章:沒改過的舊 PoE2 內建路線換成六章斷點一次(段數變了,紀錄作廢);改過的不動
  if (!(typeof loaded.configVersion === 'number' && loaded.configVersion >= 4)) {
    config.speedrun.poe2 = migratePoe2InterludePreset(config.speedrun.poe2, routeLang)
  }
  config.configVersion = 5
  config.clientLogPath = typeof loaded.clientLogPath === 'string' ? loaded.clientLogPath : ''
  // 2026-12-06 章節助手(舊設定檔沒有 → 預設關)
  config.campaignGuide = normGuideConfig(loaded.campaignGuide)
  config.hotkeyGuidePrev = typeof loaded.hotkeyGuidePrev === 'string' ? loaded.hotkeyGuidePrev : fresh.hotkeyGuidePrev
  config.hotkeyGuideNext = typeof loaded.hotkeyGuideNext === 'string' ? loaded.hotkeyGuideNext : fresh.hotkeyGuideNext
  config.hotkeyGuideToggle = typeof loaded.hotkeyGuideToggle === 'string' ? loaded.hotkeyGuideToggle : fresh.hotkeyGuideToggle
  config.gamepad = normGamepad(loaded.gamepad)
  config.speedrunRows = typeof loaded.speedrunRows === 'number' && Number.isFinite(loaded.speedrunRows)
    ? Math.min(20, Math.max(1, Math.round(loaded.speedrunRows)))
    : fresh.speedrunRows
  config.timerMode = TIMER_MODES.includes(loaded.timerMode as TimerMode) ? loaded.timerMode as TimerMode : fresh.timerMode
  config.timerCountdownSec = clampInt(loaded.timerCountdownSec, 1, 86400, fresh.timerCountdownSec)
  config.timerAlertMin = clampInt(loaded.timerAlertMin, 0, 600, fresh.timerAlertMin)
  config.timerSound = normTimerSound(loaded.timerSound)
}

/** 測試用:套用一份設定檔內容後回傳序列化結果(`renderer/test/runeshape-config.test.ts`) */
export function _roundTripForTest (raw: string | null): { config: Config, serialized: string } {
  const fresh = createConfig()
  for (const k of Object.keys(fresh) as Array<keyof Config>) {
    if (k === 'useIntlSite' || k === 'fontSize' || k === 'leagueId') continue // getter
    ;(config as any)[k] = (fresh as any)[k]
  }
  if (raw) applyLoaded(raw)
  return { config, serialized: serialize() }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
/** 剛從 `config-changed` 套用的內容(serialize 後):watch 看到同一份就不再存檔,避免兩端互相回存。 */
let appliedExternal: string | null = null

/**
 * 第五輪 30.5:設定頁「重新啟動」用:取消等待中的存檔(300 ms debounce),回傳目前整份設定 —— main `app-relaunch` 直接寫檔再重新啟動,
 * debounce 內的變更(例如剛切的硬體加速)不會遺失。
 */
export function configContentsForRelaunch (): string {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
  return serialize()
}

/** main 的 `Shortcuts.updateActions` 回傳(熱鍵註冊結果);設定頁「熱鍵」總表(與倉庫 / 聊天指令頁、正則書籤)顯示在對應欄位下方。 */
export type { HotkeyRegistration }
export const hotkeyRegistration = shallowRef<HotkeyRegistration | null>(null)

/** 把設定送給 main,並收下熱鍵註冊結果(純瀏覽器沒有 main → null)。 */
/**
 * 送給 main 的 host-config(Config.ts watch 用;每個欄位都要列在這裡,main 才收得到 —— renderer/test/stash-scroll-config.test.ts 守門)。
 * 物件 / 陣列複製一份,watch 才會追蹤到內層欄位。
 */
export function hostConfigOf (c: Config, regexHotkeys: readonly RegexBookmarkHotkey[] = regexBookmarkHotkeyList.value): HostConfigForMain {
  return {
    hotkey: c.hotkey,
    hotkeyHold: c.hotkeyHold,
    hotkeyLocked: c.hotkeyLocked,
    overlayKey: c.overlayKey,
    game: c.game,
    windowTitleBy: { ...c.windowTitleBy },
    autoSwitchGame: c.autoSwitchGame,
    overlayMode: c.overlayMode,
    restoreClipboard: c.restoreClipboard,
    language: c.language,
    uiLanguage: c.uiLanguage,
    ocrLang: c.ocrLang,
    hotkeyOcrReveal: c.hotkeyOcrReveal,
    revealAutoEnabled: c.revealAutoEnabled,
    revealIntervalMs: c.revealIntervalMs,
    ocrRegion: c.ocrRegion ? { ...c.ocrRegion } : null,
    hotkeyOcrRegion: c.hotkeyOcrRegion,
    runeshapeEnabled: c.runeshapeEnabled,
    runeshapeRegion: c.runeshapeRegion ? { ...c.runeshapeRegion } : null,
    runeshapeIntervalMs: c.runeshapeIntervalMs,
    hotkeyRuneshapeToggle: c.hotkeyRuneshapeToggle,
    hotkeyRuneshapeRegion: c.hotkeyRuneshapeRegion,
    hotkeyRitualRefresh: c.hotkeyRitualRefresh,
    hotkeyStashToggle: c.hotkeyStashToggle,
    hotkeyStashRegion: c.hotkeyStashRegion,
    stashPricesEnabled: c.stashPricesEnabled,
    ritualPricesEnabled: c.ritualPricesEnabled,
    ritualRegion: c.ritualRegion ? { ...c.ritualRegion } : null,
    stashPricesIntervalMs: c.stashPricesIntervalMs,
    stashRegion: c.stashRegion ? { ...c.stashRegion } : null,
    stashReadQuantity: c.stashReadQuantity,
    stashTriggerMode: c.stashTriggerMode,
    // 2026-10-15:倉庫價格 / 倉庫價值只支援國際服 → main 台服不掃描
    realm: c.realm,
    autoUpdate: c.autoUpdate,
    startupToast: c.startupToast,
    updateReminder: c.updateReminder,
    updateSkippedVersion: c.updateSkippedVersion,
    commands: c.commands.map(x => ({ ...x })),
    stashSearch: c.stashSearch.map(s => ({ ...s })),
    stashScroll: c.stashScroll,
    hotkeyRegexQuick: c.hotkeyRegexQuick,
    hotkeyPoedb: c.hotkeyPoedb,
    hotkeyWiki: c.hotkeyWiki,
    hotkeyMapCheck: c.hotkeyMapCheck,
    hotkeyTimerToggle: c.hotkeyTimerToggle,
    hotkeyTimerReset: c.hotkeyTimerReset,
    timerDisplay: c.timerDisplay,
    hotkeyTimerPause: c.hotkeyTimerPause,
    hotkeyTimerUndo: c.hotkeyTimerUndo,
    hotkeyTimerSkip: c.hotkeyTimerSkip,
    speedrunAutoLog: c.timerMode === 'speedrun' && (c.speedrun[c.game].autoStart || c.speedrun[c.game].autoSplit),
    clientLogPath: c.clientLogPath,
    campaignGuide: c.campaignGuide.enabled,
    hotkeyGuidePrev: c.hotkeyGuidePrev,
    hotkeyGuideNext: c.hotkeyGuideNext,
    hotkeyGuideToggle: c.hotkeyGuideToggle,
    gamepad: { ...c.gamepad },
    // 第 33 步:書籤個別熱鍵存在 regex_state.json(regex/store.ts 讀檔後寫入這個 ref);main 只註冊目前遊戲的
    regexBookmarkHotkeys: regexHotkeys.map(b => ({ ...b }))
  }
}

async function sendHostConfig (cfg: HostConfigForMain): Promise<void> {
  try {
    hotkeyRegistration.value = await Host.updateHostConfig(cfg)
  } catch (e) {
    console.error('[app] host-config 失敗', e)
    throw e // 交給 host-config-sync:失敗就不記為「已送出」
  }
}

/**
 * 不經 300 ms 去抖、一改就送的欄位:game / overlayMode(main 會據此重新啟動),以及掃描開關 / 區域 / 間隔
 * (= main `scanConfigKey` 的欄位;改了 main 立刻 poke 掃描器,設定頁狀態列接著讀新狀態 —— code review 第 C 批)。
 */
export const HOST_CONFIG_IMMEDIATE_KEYS: ReadonlyArray<keyof HostConfigForMain> = [
  'game', 'overlayMode', 'ocrLang',
  'revealAutoEnabled', 'revealIntervalMs', 'ocrRegion',
  'runeshapeEnabled', 'runeshapeRegion', 'runeshapeIntervalMs',
  'stashPricesEnabled', 'stashPricesIntervalMs', 'stashRegion', 'stashReadQuantity', 'stashTriggerMode', 'ritualPricesEnabled', 'ritualRegion', 'realm'
]

/** 設定頁每改一個欄位 watch 都會觸發:相同內容不送、一般欄位 300 ms trailing debounce;第一次與 `HOST_CONFIG_IMMEDIATE_KEYS` 立刻送 */
const hostConfigSync = createHostConfigSync<HostConfigForMain>({
  send: sendHostConfig,
  immediateKeys: [...HOST_CONFIG_IMMEDIATE_KEYS]
})

/**
 * 等到目前的設定都送到 main(且 main 已回覆)。設定頁狀態列讀掃描統計前呼叫(`OcrScanSection.vue`):
 * 先 `nextTick` 讓 Config 的 watch 把這次的改動交給 sync,再等它送完 —— 統計一定在新設定之後讀。
 */
export async function hostConfigSettled (): Promise<void> {
  await nextTick()
  await hostConfigSync.settled()
}

export async function initConfig (): Promise<void> {
  const raw = await Host.loadConfig()
  if (raw) {
    try { applyLoaded(raw) } catch (e) { console.error('設定檔損毀,使用預設值', e) }
  }
  watch(() => serialize(), (contents) => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = null
    if (contents === appliedExternal) return
    appliedExternal = null
    saveTimer = setTimeout(() => { saveTimer = null; void Host.saveConfig(contents) }, 300)
  })
  // 遊戲回到前景才真的註冊熱鍵,結果之後才知道(needsRestart 只由 host-config 的回傳帶)
  Host.onHotkeyRegistration((r) => {
    hotkeyRegistration.value = { ...r, needsRestart: hotkeyRegistration.value?.needsRestart }
  })
  // 另一端(Electron 視窗 ↔ 瀏覽器預覽分頁)存了設定:內容不同才套用,且不觸發再次存檔
  Host.onConfigChanged(({ contents, source }) => {
    if (contents === serialize()) return
    // 這邊剛改、還沒寫出去:不套用對方的(否則這次的改動無聲消失),寫出後由對方套用
    if (saveTimer) return
    try {
      applyLoaded(contents)
      appliedExternal = serialize()
      console.log(`[app] config-changed from ${source}:已套用`)
    } catch (e) {
      console.error('[app] config-changed 內容無法解析,略過', e)
    }
  })
  // 第 34 步:更新提醒按了「略過此版本」(main 已立即生效;這裡寫進設定,下次啟動也記得)
  Host.onUpdateReminderSkip((version) => {
    const v = normSkippedVersion(version)
    if (v && config.updateSkippedVersion !== v) {
      console.log(`[app] 更新提醒:略過 v${v}`)
      config.updateSkippedVersion = v
    }
  })
  // 倉庫價格熱鍵在功能關著時按下 = 啟動(main 已清掉暫停;設定寫進去後 host-config 會送回 main 啟動掃描)
  Host.onStashEnable(() => {
    if (!config.stashPricesEnabled) {
      console.log('[app] 倉庫價格:熱鍵啟動')
      config.stashPricesEnabled = true
    }
  })
  // main 偵測到另一款遊戲(window 模式;overlay 模式 main 直接寫設定並重新啟動)
  Host.onSwitchGame((game) => {
    if (config.game !== game) {
      console.log(`[app] 自動偵測:切換到 ${game}`)
      config.game = game
    }
  })
  watch(() => hostConfigOf(config), (cfg) => {
    hostConfigSync.update(cfg)
  }, { immediate: true })
  // 視窗關閉 / 重新載入前,把等待中(debounce 內)的設定送出
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { hostConfigSync.flush() })
}

/** 速查表清單:合法檔名、去重、最多 20 張;目前那張不在清單裡就補上(舊設定檔只有 `cheatSheet`) */
export function normCheatSheets (v: unknown, current: string): string[] {
  const out = (Array.isArray(v) ? v : []).map(normBgFile).filter((x, i, a) => x && a.indexOf(x) === i)
  if (current && !out.includes(current)) out.unshift(current)
  return out.slice(0, 20)
}

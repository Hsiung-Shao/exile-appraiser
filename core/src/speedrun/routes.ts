// speedrun 計時器(2026-11-10):路線(分段清單 + 個人最佳 + 金段)與內建章節路線。
// 區域 id 取自使用者本機 Client.txt 實測(PoE1 / PoE2)與 PoE2 GGPK `worldareas`;
// PoE1 沒有本機 GGPK 表 → 城鎮選單只顯示「第 N 章城鎮」與 id,不自行翻譯地名。
// 零依賴:main(esbuild)以相對路徑 import。
import { normHistory, type RunRecord } from './history'

export type SpeedrunGame = 'poe1' | 'poe2'
/** area null = 只能手動分段 */
export interface SplitDef { name: string, area: string | null }
export interface Route {
  splits: SplitDef[]
  /** 自動開始的區域(新角色的第一張圖) */
  startArea: string | null
  /** 個人最佳那次每段的「累計」毫秒(長度 = splits);null = 沒有 PB */
  pb: Array<number | null> | null
  /** 每段最佳「段時間」毫秒(長度 = splits) */
  golds: Array<number | null>
  attempts: number
  autoStart: boolean
  autoSplit: boolean
  /** 2026-11-28 每次嘗試的紀錄(舊到新;history.ts) */
  history: RunRecord[]
  /** 比較對象紀錄 id;null = 跟個人最佳比 */
  compare: string | null
  /** 調過順序的次數(紀錄的分段結構簽章用;沒有 = 0) */
  shapeGen?: number
}

interface PresetSplit { area: string, zh: string, en: string }

// 2026-11-20 使用者裁定照 speedrun 社群斷點:打完王後第一個進入的區域(使用者 log 5 輪實測)。
// 第 1–4、7、8 章 = 下一章第一張圖(比進城早);第 6、9 章打完直接進城;
// 第 5、10 章的基塔弗訊息由 client-log `parseKitavaLine` 轉成這裡的城鎮 id(認不到訊息時進城才分段)。
const POE1_SPLITS: PresetSplit[] = [
  { area: '1_2_1', zh: '第 1 章', en: 'Act 1' },
  { area: '1_3_1', zh: '第 2 章', en: 'Act 2' },
  { area: '1_4_1', zh: '第 3 章', en: 'Act 3' },
  { area: '1_5_1', zh: '第 4 章', en: 'Act 4' },
  { area: '2_6_town', zh: '第 5 章', en: 'Act 5' },
  { area: '2_7_town', zh: '第 6 章', en: 'Act 6' },
  { area: '2_8_1', zh: '第 7 章', en: 'Act 7' },
  { area: '2_9_1', zh: '第 8 章', en: 'Act 8' },
  { area: '2_10_town', zh: '第 9 章', en: 'Act 9' },
  // 打完基塔弗回到的終局城鎮(使用者 log 實測)
  { area: '2_11_endgame_town', zh: '第 10 章', en: 'Act 10' }
]
/** 2026-11-20 前的內建路線(全部進城才分段) */
const POE1_OLD_AREAS = ['1_2_town', '1_3_town', '1_4_town', '1_5_town', '2_6_town', '2_7_town', '2_8_town', '2_9_town', '2_10_town', '2_11_endgame_town']

/** 沒改過的舊內建路線 → 新斷點(邊界移動,PB / 金段作廢);改過的原物件回傳 */
export function migratePoe1TownPreset (route: Route): Route {
  if (route.splits.length !== POE1_OLD_AREAS.length || route.splits.some((s, i) => s.area !== POE1_OLD_AREAS[i])) return route
  return replaceSplits(route, route.splits.map((s, i) => ({ ...s, area: POE1_SPLITS[i].area })))
}
// PoE2:進下一個城鎮 = 這段結束。
// 2026-12-11 PoE2 1.0:GGPK 拿掉三個間章(P1–P3 城鎮),改成第五章(城鎮 G5_town 藏匿處)與第六章(G6_town 留存之境);
// 打完第六章的巨獸進終局城鎮(GGPK worldareas 連線:G6_6_2 → G_Endgame_Town)。待使用者實機確認,清單可編輯。
const POE2_SPLITS: PresetSplit[] = [
  { area: 'G2_town', zh: '第 1 章', en: 'Act 1' },
  { area: 'G3_town', zh: '第 2 章', en: 'Act 2' },
  { area: 'G4_town', zh: '第 3 章', en: 'Act 3' },
  { area: 'G5_town', zh: '第 4 章', en: 'Act 4' },
  { area: 'G6_town', zh: '第 5 章', en: 'Act 5' },
  { area: 'G_Endgame_Town', zh: '第 6 章', en: 'Act 6' }
]
/** 1.0 之前的 PoE2 內建路線(第四章 + 三個間章) */
const POE2_OLD_AREAS = ['G2_town', 'G3_town', 'G4_town', 'P1_Town', 'P2_Town', 'P3_Town', 'G_Endgame_Town']

/** 沒改過的 1.0 前 PoE2 內建路線 → 1.0 六章斷點(段數變了,PB / 金段作廢);改過的原物件回傳 */
export function migratePoe2InterludePreset (route: Route, lang: 'cmn-Hant' | 'en'): Route {
  if (route.splits.length !== POE2_OLD_AREAS.length || route.splits.some((s, i) => s.area !== POE2_OLD_AREAS[i])) return route
  return replaceSplits(route, POE2_SPLITS.map(s => ({ name: lang === 'en' ? s.en : s.zh, area: s.area })))
}
const START_AREA: Record<SpeedrunGame, string> = { poe1: '1_1_1', poe2: 'G1_1' }

/** 分段觸發區域下拉選單(城鎮) */
export const PRESET_TOWN_AREAS: Record<SpeedrunGame, Array<{ area: string, zh: string, en: string }>> = {
  poe1: [
    ...['1_1_town', '1_2_town', '1_3_town', '1_4_town', '1_5_town'].map((area, i) => ({ area, zh: `第 ${i + 1} 章城鎮`, en: `Act ${i + 1} town` })),
    ...['2_6_town', '2_7_town', '2_8_town', '2_9_town', '2_10_town'].map((area, i) => ({ area, zh: `第 ${i + 6} 章城鎮`, en: `Act ${i + 6} town` })),
    { area: '2_11_endgame_town', zh: '終局城鎮', en: 'Endgame town' },
    ...[2, 3, 4, 5, 8, 9].map(n => ({ area: `${n > 5 ? 2 : 1}_${n}_1`, zh: `第 ${n} 章第一張圖`, en: `Act ${n} first area` }))
  ],
  // 名稱取自 PoE2 GGPK worldareas(繁中 / 英文)
  poe2: [
    { area: 'G1_town', zh: '皆伐營地', en: 'Clearfell Encampment' },
    { area: 'G2_town', zh: '阿杜拉車隊', en: 'The Ardura Caravan' },
    { area: 'G3_town', zh: '高地神塔營地', en: 'Ziggurat Encampment' },
    { area: 'G4_town', zh: '金司馬區', en: 'Kingsmarch' },
    { area: 'G5_town', zh: '藏匿處', en: 'The Hideaway' },
    { area: 'G6_town', zh: '留存之境', en: 'All That Remains' },
    { area: 'G_Endgame_Town', zh: '高地神塔庇護所', en: 'The Ziggurat Refuge' }
  ]
}

export function presetRoute (game: SpeedrunGame, lang: 'cmn-Hant' | 'en'): Route {
  const src = game === 'poe1' ? POE1_SPLITS : POE2_SPLITS
  return {
    splits: src.map(s => ({ name: lang === 'en' ? s.en : s.zh, area: s.area })),
    startArea: START_AREA[game],
    pb: null,
    golds: src.map(() => null),
    attempts: 0,
    // 使用者裁定:自動開始預設關(2026-11-10);章節自動分段預設開(2026-11-18,推翻 11-10 的預設關)
    autoStart: false,
    autoSplit: true,
    history: [],
    compare: null
  }
}

const isTime = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0)

/**
 * 設定檔讀進來的路線 → 合法路線。不是物件 / splits 不是陣列或有壞列 → 內建路線;
 * pb、golds 長度不符或有壞值 → 該欄清空(PB = null、金段全 null);其餘欄位壞值回內建預設。
 */
export function normRoute (v: unknown, game: SpeedrunGame, lang: 'cmn-Hant' | 'en'): Route {
  const def = presetRoute(game, lang)
  if (!v || typeof v !== 'object') return def
  const o = v as Record<string, unknown>
  if (!Array.isArray(o.splits) || !o.splits.length) return def
  const splits: SplitDef[] = []
  for (const s of o.splits as unknown[]) {
    const r = s as Record<string, unknown> | null
    if (!r || typeof r !== 'object' || typeof r.name !== 'string' || !(r.area === null || typeof r.area === 'string')) return def
    splits.push({ name: r.name, area: r.area === '' ? null : r.area })
  }
  const n = splits.length
  const pb = Array.isArray(o.pb) && o.pb.length === n && o.pb.every(isTime) ? [...o.pb] as Array<number | null> : null
  const history = normHistory(o.history)
  const golds = Array.isArray(o.golds) && o.golds.length === n && o.golds.every(isTime) ? [...o.golds] as Array<number | null> : splits.map(() => null)
  return {
    splits,
    startArea: o.startArea === null || typeof o.startArea === 'string' ? (o.startArea || null) : def.startArea,
    pb,
    golds,
    attempts: typeof o.attempts === 'number' && Number.isInteger(o.attempts) && o.attempts >= 0 ? o.attempts : 0,
    autoStart: typeof o.autoStart === 'boolean' ? o.autoStart : def.autoStart,
    autoSplit: typeof o.autoSplit === 'boolean' ? o.autoSplit : def.autoSplit,
    history,
    compare: typeof o.compare === 'string' && history.some(r => r.id === o.compare) ? o.compare : null,
    ...(typeof o.shapeGen === 'number' && Number.isInteger(o.shapeGen) && o.shapeGen > 0 ? { shapeGen: o.shapeGen } : {})
  }
}

/**
 * 換分段清單:段數或任一段 area 改變 → PB / 金段作廢(比較會錯位);只改名保留。
 * `keepRecords` false = 一律作廢(調順序:兩段區域相同時互換也會錯位;使用者 2026-11-10 裁定)
 */
export function replaceSplits (route: Route, splits: SplitDef[], keepRecords = true): Route {
  const sameAreas = splits.length === route.splits.length && splits.every((s, i) => s.area === route.splits[i].area)
  const same = keepRecords && sameAreas
  return {
    ...route,
    splits: splits.map(s => ({ ...s })),
    pb: same && route.pb ? [...route.pb] : null,
    // 調順序而區域序列沒變(區域相同的段互換):從區域看不出來,改序號讓舊紀錄算分段不同。
    // 區域序列有變的不加(區域本身就分得出來;點錯再調回來,舊紀錄恢復相容;審查 2026-11-28 第 2 輪)。
    // 刪段一律加:全手動段(區域都是空)刪一段再加一段,區域序列會跟舊的一樣(第 3 輪)
    ...((!keepRecords && sameAreas) || splits.length < route.splits.length ? { shapeGen: (route.shapeGen ?? 0) + 1 } : {}),
    golds: same ? [...route.golds] : splits.map(() => null)
  }
}

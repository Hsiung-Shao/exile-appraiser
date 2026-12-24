/**
 * exile-appraiser(WP-R2):PoE2 符文塑形面板自動查價的掃描迴圈(不 import electron;main vitest 以假時鐘 / 假擷取測)。
 *
 * 2026-10-01 起排程 / 暫停條件 / 變化偵測 / 自動定位快取都在泛化的 `panel-scan.ts`(`PanelScan`),這裡只注入符文塑形的偵測器:
 * - 自動定位:`locateRunePanel`(≥ 2 列面板格式的列、右緣對齊)。
 * - 有沒有面板(2026-12-19 改):`findRunePanel` —— 讀到面板標題、或至少 3 列排得像面板;證據不足時多讀一次第一列上方找標題。
 *   送出的列只有面板上的(不含標題、左邊的聊天 / 好友名)。
 * - 直書重試:`looksVertical`(WinRT 把區域當成直書 → ×1 找面板列 → 只裁面板列 ×3)。
 * - 手動區域(`runeshapeRegion`)內沒找到面板**不**改掃全畫面(設定頁顯示「區域內沒找到面板」)。
 * - 查價面板 / 設定 / 框選層開著 → 暫停(限流額度讓給一般查價)。
 * 事件 `runeshape-scan-result`;不送任何鍵盤 / 滑鼠輸入。行為與泛化前相同(`main/test/runeshape-scan.test.ts`)。
 * 第 22 步:英文客戶端 —— `createRuneshapeDetector(textLang)`:列格式 / 面板定位 / 直書判定 / 送出的列都依目前的 OCR 文字語言
 * (英文 = 含兩個連續拉丁字母的行);`RUNESHAPE_DETECTOR` = 繁中(改版前的偵測器)。
 */
import type { RuneshapeScanEvent } from '@ipc/types'
import type { OcrTextLang, OcrTextLine } from '../../../poe2/src/desecration/ocr-text'
import { findRunePanel, locateRunePanel, looksVertical, mergeRuneRows, missedRuneRows, refineRuneRows } from '../../../poe2/src/runeshape/row-format'
import { PanelScan, type PanelDetector, type PanelScanDeps } from './panel-scan'

export {
  AUTO_MISS_LIMIT, AUTO_REFRESH_MS, CLEARING_BLOCKS, DEFAULT_DIFF_THRESHOLDS, DEFAULT_SCAN_INTERVAL_MS, FINGERPRINT_WIDTH, LOCATE_INTERVAL_MS, PIXEL_DELTA,
  autoKey, bgraToGray, clampScanInterval, frameDiff, isChanged, isRowText, scanBlock
} from './panel-scan'
export type { DiffThresholds, Fingerprint, ScanBlock, ScanCapture, ScanClock, ScanConfig, ScanEnv, TickResult } from './panel-scan'

const classifyRunes = (lines: OcrTextLine[], lang: OcrTextLang): ReturnType<PanelDetector['classify']> => {
  const p = findRunePanel(lines, lang)
  if (!p) return { found: false, hits: 0, rows: [] }
  const key = p.rows.map(l => l.text.replace(/\s+/g, '')).join('|')
  if (p.sure) return { found: true, hits: p.hits, rows: p.rows, key }
  return {
    found: false, hits: p.hits, rows: [], key,
    confirm: { rows: p.rows, rect: p.titleArea, scales: [3, 1], test: p.titled, why: '附近沒有「符形組合」標題' }
  }
}

/** ×3 漏讀整列 → ×1(使用者錄影 12 種裁切只漏 2 次,×3 / ×2 漏 5 / 12 次)、還缺再 ×2、×1.5,把缺的列補上 */
const rereadRunes = (lines: OcrTextLine[], lang: OcrTextLang): ReturnType<NonNullable<PanelDetector['reread']>> =>
  missedRuneRows(lines, lang) ? { count: 1, scales: [1, 2, 1.5], merge: alt => mergeRuneRows(lines, alt, lang) } : null

/** 符文塑形面板的偵測器(繁中;改版前的 `RUNESHAPE_DETECTOR`) */
export const RUNESHAPE_DETECTOR: PanelDetector = {
  tag: '[runeshape]',
  locate: (lines, bounds) => {
    const loc = locateRunePanel(lines, bounds)
    return loc ? { crop: loc.crop, count: loc.rows.length } : null
  },
  classify: lines => classifyRunes(lines, 'zh'),
  verticalRetry: looksVertical,
  reread: lines => rereadRunes(lines, 'zh'),
  refine: (held, alt, unread) => refineRuneRows(held, alt, unread, 'zh'),
  activity: '查價',
  pauseOnPricePanel: true
}

/** 英文版偵測器(第 22 步):同一套規則,列格式 / 文字判定換英文 */
const RUNESHAPE_DETECTOR_EN: PanelDetector = {
  ...RUNESHAPE_DETECTOR,
  locate: (lines, bounds) => {
    const loc = locateRunePanel(lines, bounds, 'en')
    return loc ? { crop: loc.crop, count: loc.rows.length, weak: loc.weak } : null
  },
  classify: lines => classifyRunes(lines, 'en'),
  verticalRetry: (lines) => looksVertical(lines, 'en'),
  reread: lines => rereadRunes(lines, 'en'),
  refine: (held, alt, unread) => refineRuneRows(held, alt, unread, 'en')
}

/** 依目前 OCR 文字語言切換的偵測器(每次呼叫看 `textLang()`) */
export function createRuneshapeDetector (textLang: () => OcrTextLang = () => 'zh'): PanelDetector {
  const pick = () => (textLang() === 'en' ? RUNESHAPE_DETECTOR_EN : RUNESHAPE_DETECTOR)
  return {
    ...RUNESHAPE_DETECTOR,
    locate: (lines, bounds) => pick().locate(lines, bounds),
    classify: (lines) => pick().classify(lines),
    verticalRetry: (lines) => pick().verticalRetry!(lines),
    reread: (lines) => pick().reread!(lines),
    refine: (held, alt, unread) => pick().refine!(held, alt, unread)
  }
}

export interface RuneshapeScanDeps extends Omit<PanelScanDeps, 'send'> {
  send: (ev: RuneshapeScanEvent) => void
  /** 第 22 步:目前的 OCR 文字語言(客戶端語言);省略 = 繁中 */
  textLang?: () => OcrTextLang
}

export class RuneshapeScan extends PanelScan {
  constructor (deps: RuneshapeScanDeps) {
    super(deps, deps.textLang ? createRuneshapeDetector(deps.textLang) : RUNESHAPE_DETECTOR)
  }
}

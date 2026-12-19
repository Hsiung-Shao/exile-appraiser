/**
 * exile-appraiser:PoE2 靈魂之井三選一揭露面板(褻瀆詞綴)的**自動持續辨識**(2026-10-01 取代「按熱鍵辨識一次」的 `RevealOcr`)。
 * 排程 / 暫停 / 變化偵測 / 自動定位快取沿用 `panel-scan.ts`(與符文塑形同一套骨架),這裡只注入褻瀆的偵測器:
 * - 定位 / 判定:`poe2/src/desecration/ocr-locate.ts` 的模板索引(`LocateIndex`,由 `data/poe2/desecration/tiers.json` 建;
 *   `locate-data.ts` 第一次用到才讀)——`locatePanel` 找「像詞綴」的行並外擴、`findPanelHits` ≥ 2 行像詞綴且分成 ≥ 2 組
 *   (選項之間有空隙;物品浮窗的連續詞綴不算)才算有面板。2026-10-01 第 13 步:每一簇再過 `panel-veto.ts` 的否決規則
 *   (浮窗的詞綴標頭 / 屬性行 / 組數 > 3 / 一組 > 3 行),被否決的簇不算(使用者回報背包物品的進階詞綴說明被當成面板)。
 * - 送出的行 = 該區域 OCR 的**全部行**(renderer 的 `matchRevealLines` 需要對不上的行來補「中間選項沒認出」的組)。
 * - 有 `ocrRegion` 時**只看區域**(與符文塑形相同):區域內沒找到面板 → 送空結果、設定頁顯示「區域內沒找到面板」,不改找整個畫面
 *   (第 13 步移除「退回自動定位」:面板沒開時改找整個畫面會把背包物品浮窗當成面板);沒框區域才自動定位整個畫面。
 * - **查價面板開著不暫停**(看褻瀆時常同時開著查價);設定 / 框選層開著、遊戲失焦時暫停。
 * 與符文塑形共用同一個 WinOcr(對方忙碌就丟掉這個 tick;兩者同時開著時 main 把第一個 tick 錯開半個間隔)。
 * 事件 `reveal-scan-result`(不進 `PREVIEW_EVENTS`);不送任何鍵盤 / 滑鼠輸入、不上傳。
 * 第 22 步:英文客戶端 —— `textLang()`(main 依設定的客戶端語言,`ocr-lang.ts`)= `en` 時用英文模板索引(`loadLocateIndex(…, 'en')`),
 * 兩種語言的索引各讀一次、各自快取;省略 = 繁中(改版前的行為)。
 */
import type { RevealScanEvent } from '@ipc/types'
import { findPanelHits, linesMissingNumber, locatePanel, mergeReread, type LocateIndex, type PanelHitsDiag } from '../../../poe2/src/desecration/ocr-locate'
import { GROUP_GAP_RATIO, type OcrTextLang, type OcrTextLine } from '../../../poe2/src/desecration/ocr-text'
import { panelAnchorArea, panelAnchorScore } from '../../../poe2/src/desecration/panel-veto'
import { unionRect } from '../../../poe2/src/runeshape/row-format'
import { PanelScan, type PanelClassify, type PanelDetector, type PanelScanDeps } from './panel-scan'

/** 至少這麼多行「像詞綴」才算有面板(與兩段式辨識的 `checkRegion` 同判準) */
export const REVEAL_MIN_HITS = 2
/** 而且要分成至少這麼多組(選項之間的空隙 > GROUP_GAP_RATIO × 行高) */
export const REVEAL_MIN_GROUPS = 2

/**
 * 像詞綴的行依 y 分組:相鄰中心距 > `GROUP_GAP_RATIO`(1.9)× 中位行高就是下一組(與 renderer `matchReveal` 分組同一個門檻)。
 * 持續掃描才需要:揭露面板的選項之間有明顯空隙(樣本組間 ≥ 2.31 × 行高),物品浮窗的詞綴是連續的行(約 1.5 ×)——
 * 只看「≥ 2 行像詞綴」會把游標指著的背包物品當成面板(無頭驗證時發現)。
 */
export function modGroupCount (hits: OcrTextLine[]): number {
  if (!hits.length) return 0
  const hs = hits.map(l => l.h).sort((a, b) => a - b)
  const lineH = hs[Math.floor(hs.length / 2)] || 1
  const ys = hits.map(l => l.y + l.h / 2).sort((a, b) => a - b)
  let groups = 1
  for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] > GROUP_GAP_RATIO * lineH) groups++
  return groups
}

const panelLike = (c: PanelClassify) => c.found || c.confirm != null

/**
 * `load(lang)` 觸發讀取該語言的模板索引(每種語言只讀一次);`textLang()` = 目前的 OCR 文字語言(省略 = 繁中)。
 * `ready()` 讀好目前語言的索引;`locate` / `classify` 用目前語言的索引(還沒讀 / 讀不到 = 沒有面板)。
 */
export function createRevealDetector (
  load: (lang: OcrTextLang) => Promise<LocateIndex | null>,
  textLang: () => OcrTextLang = () => 'zh'
): PanelDetector {
  const indexes = new Map<OcrTextLang, LocateIndex>()
  const current = (): LocateIndex | null => indexes.get(textLang()) ?? null
  const detector: PanelDetector = {
    tag: '[reveal-scan]',
    ready: async () => {
      const lang = textLang()
      if (!indexes.has(lang)) {
        const idx = await load(lang).catch(() => null)
        if (idx) indexes.set(lang, idx)
      }
      return indexes.has(lang)
    },
    locate: (lines, bounds) => {
      const index = current()
      if (!index) return null
      const loc = locatePanel(lines, index, bounds)
      return loc ? { crop: loc.crop, count: loc.hits.length } : null
    },
    classify: (lines) => {
      const index = current()
      const diag: PanelHitsDiag = { vetoes: [] }
      const panel = index ? findPanelHits(lines, index, diag) : null
      const hits = panel?.hits.length ?? 0
      const shaped = hits >= REVEAL_MIN_HITS && modGroupCount(panel!.hits) >= REVEAL_MIN_GROUPS
      // 2026-12-19:還要看得到「靈魂之井」標題或「確認」鈕;×3 有時兩個都讀不到(body-armour-01)→ 以較小倍率另讀一次
      const lang = textLang()
      const anchored = (ls: OcrTextLine[]) => [panel!.hits, ...panel!.groups].some(g => panelAnchorScore(g, ls, lang) > 0)
      const found = shaped && anchored(lines)
      const out: PanelClassify = { found, hits, rows: found ? lines : [] }
      if (shaped) out.key = panel!.hits.map(l => l.text.replace(/\s+/g, '')).join('|')
      if (shaped && !found) {
        out.confirm = { rows: lines, rect: unionRect(panel!.groups.map(panelAnchorArea)), scales: [2, 1], test: anchored, why: '附近沒有「靈魂之井」標題或「確認」' }
      }
      const v = diag.vetoes[0]
      if (!shaped && v) out.veto = `${v.kind}(${v.detail.replace(/\s+/g, '')})`
      return out
    },
    // GitHub issue #121:×3 偶爾漏掉數字(「+34最大能量護盾」→「+最大能量護盾」),×1 讀得到
    reread: (lines) => {
      const index = current()
      const count = index && panelLike(detector.classify(lines)) ? linesMissingNumber(lines, index).length : 0
      return count ? { count, merge: alt => mergeReread(lines, alt, index!) } : null
    },
    activity: '辨識',
    pauseOnPricePanel: false
  }
  return detector
}

export interface RevealScanDeps extends Omit<PanelScanDeps, 'send'> {
  send: (ev: RevealScanEvent) => void
  /** 模板索引(`locate-data.ts` 的 `loadLocateIndex`);參數 = 要哪種語言的索引(第 22 步) */
  locateIndex: (lang: OcrTextLang) => Promise<LocateIndex | null>
  /** 第 22 步:目前的 OCR 文字語言(客戶端語言);省略 = 繁中 */
  textLang?: () => OcrTextLang
}

export class RevealScan extends PanelScan {
  constructor (deps: RevealScanDeps) {
    super(deps, createRevealDetector(deps.locateIndex, deps.textLang))
  }
}

// exile-appraiser: 型別閘門 —— renderer 端手寫的宣告(renderer/src/web/games/poe2-entry.d.ts)必須是實作的「子集」。
// 實作改了簽章而宣告沒跟上,`npm run typecheck --workspace poe2`(vue-tsc -p tsconfig.vue.json)會在這裡紅。
import * as real from './renderer-entry'
import type * as decl from '../../renderer/src/web/games/poe2-entry'

export const conforms: {
  poe2Adapter: typeof decl.poe2Adapter
  browserDataSource: typeof decl.browserDataSource
  setTradeContextProvider: typeof decl.setTradeContextProvider
  setHostOptionsProvider: typeof decl.setHostOptionsProvider
  // 第 24 步
  setPriceSource: typeof decl.setPriceSource
  parseClipboard: typeof decl.parseClipboard
  createPresets: typeof decl.createPresets
  createTradeRequest: typeof decl.createTradeRequest
  // WP-S
  matchRevealLines: typeof decl.matchRevealLines
  revealPoolLabel: typeof decl.revealPoolLabel
  revealRangeLabel: typeof decl.revealRangeLabel
  // WP-R2
  matchRunesRows: typeof decl.matchRunesRows
  matchRunesRowsFor: typeof decl.matchRunesRowsFor
  ensureRuneshapeIndex: typeof decl.ensureRuneshapeIndex
  // 符文塑形自動查市集
  planRuneTradeQuery: typeof decl.planRuneTradeQuery
  runeTradeUnavailable: typeof decl.runeTradeUnavailable
  summarizeRuneTrade: typeof decl.summarizeRuneTrade
  createRuneTradeQueue: typeof decl.createRuneTradeQueue
  withRuneTrade429: typeof decl.withRuneTrade429
  // 2026-10-15 懸浮選單限流點
  poe2TradeSession: typeof decl.poe2TradeSession
  // 2026-11-30 懸浮選單物價追蹤
  itemByRef: typeof decl.itemByRef
} = real

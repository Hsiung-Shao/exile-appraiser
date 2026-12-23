// speedrun 計時器(2026-11-10):遊戲 Client.txt 的「進入區域」行。
// 兩代都寫 `… [DEBUG Client N] Generating level <lv> area "<id>" with seed <n>`;id 與介面語言無關(使用者本機 log 實測)。
// 零依賴:main(esbuild)以相對路徑 import。

// 行首到第一個 `[` 為止都不是聊天:玩家在聊天裡貼一整行也不會中(審查 2026-12-23)
const AREA_RE = /^[^[]*\[(?:DEBUG|INFO) Client \d+\] Generating level (\d+) area "([^"]+)"/

export function parseAreaLine (line: string): { area: string, level: number } | null {
  const m = AREA_RE.exec(line)
  return m ? { area: m[2], level: Number(m[1]) } : null
}

// 2026-11-20:PoE1 打完基塔弗的抗性懲罰訊息(speedrun.com 第 5 / 10 章的終點;比進城早約 20 秒)。
// 系統訊息的名字欄是空的(`] : `),玩家聊天 / NPC 對白不會中;字串取自 GGPK clientstrings(繁中 / 英文),其他語言認不到 → 照舊進城才分段。
// 錨在 `[INFO Client N] : ` 與整句固定開頭:角色名含 Kitava 的升級訊息、聊天內文都不會中(審查 2026-11-20)
const KITAVA_RE = /^[^[]*\[INFO Client \d+\] : (?:你永久性的受到奇塔弗的|You have been permanently weakened by Kitava's )(殘酷|cruel|無情|merciless)/i

/** 基塔弗訊息行 → 等同進入該章的觸發區(第 5 章 `2_6_town`、第 10 章 `2_11_endgame_town`) */
export function parseKitavaLine (line: string): string | null {
  const m = KITAVA_RE.exec(line)
  if (!m) return null
  return /殘酷|cruel/i.test(m[1]) ? '2_6_town' : '2_11_endgame_town'
}

// 2026-12-06 章節助手:升級系統訊息 → 角色名 + 職業(昇華後是昇華名)+ 等級。句型取自 GGPK clientstrings `HUDContactCharacterLevelChanged`
// (英文「{0} is now level {1}」;繁中客戶端實機是「名字（女巫）目前等級： 2」(2026-12-06 使用者 Client.txt;GGPK clientstrings 的「{0} 現在等級 {1}」也收);{0} = 「角色名 (職業)」)。錨在系統訊息的 `] : `,玩家聊天不會中;角色名不含空白與括號。
const LEVEL_RE = /^[^[]*\[INFO Client \d+\] : ([^\s()（）]+) ?[(（]([^()（）]+)[)）] ?(?:is now level|現在等級|目前等級[：:]) ?(\d+)\s*$/

export function parseLevelLine (line: string): { name: string, cls: string, level: number } | null {
  const m = LEVEL_RE.exec(line)
  return m ? { name: m[1], cls: m[2].trim(), level: Number(m[3]) } : null
}

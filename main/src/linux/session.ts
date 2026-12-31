/**
 * Linux 執行環境:一般桌面(X11 / XWayland)或 SteamOS 遊戲模式(gamescope),以及「遊戲在哪個 X 畫面」。
 *
 * 遊戲模式:Steam 與疊加層在 `:0`,遊戲在 `:1`(gamescope 各開一個 Xwayland)。桌面:都在 `$DISPLAY`。
 */
import { readdirSync } from 'node:fs'
import { note } from './status'
import { XConn } from './xcb'

let own: XConn | null | undefined
/** 本程式所在的畫面;連不上 → null */
export function ownDisplay (): XConn | null {
  if (own === undefined) {
    try { own = new XConn(process.env.DISPLAY ?? ':0') } catch (e) { own = null; note('X 畫面', 'fail', (e as Error).message) }
  }
  return own
}

let gamescope: boolean | undefined
/** 是不是 SteamOS 遊戲模式(gamescope 會在自己的畫面留下標記) */
export function isGamescope (): boolean {
  if (gamescope === undefined) {
    const x = process.platform === 'linux' ? ownDisplay() : null
    gamescope = x != null && x.prop(x.root, 'GAMESCOPE_XWAYLAND_SERVER_ID') != null
  }
  return gamescope
}

/** `/tmp/.X11-unix` 的檔名 → 自己以外的畫面名稱 */
export function displayNames (files: readonly string[], mine: string | undefined): string[] {
  const own = /:(\d+)/.exec(mine ?? '')?.[1]
  return files.flatMap(f => /^X(\d+)$/.exec(f)?.[1] ?? [])
    .filter(n => n !== own)
    .sort((a, b) => Number(a) - Number(b))
    .map(n => `:${n}`)
}

const others = new Map<string, XConn>()
/** 找遊戲要看的畫面:遊戲模式連同其他畫面(先看),桌面只有自己的 */
function displays (): XConn[] {
  const mine = ownDisplay()
  if (isGamescope()) {
    const names = displayNames(readdirSync('/tmp/.X11-unix'), mine?.name)
    for (const [name, x] of others) if (!names.includes(name) || !x.alive) { x.close(); others.delete(name) }
    for (const name of names) {
      if (others.has(name)) continue
      try { others.set(name, new XConn(name)) } catch {} // 別人的畫面或已關閉的殘留檔,略過
    }
    const failed = names.filter(n => !others.has(n))
    note('X 畫面', others.size ? 'ok' : 'fail', `自己 ${mine?.name},另外連上 ${[...others.keys()].join('、') || '無'}${failed.length ? `,連不上 ${failed.join('、')}` : ''}`)
  } else if (mine) note('X 畫面', mine.alive ? 'ok' : 'fail', `${mine.name}${mine.alive ? '' : ' 連線已中斷'}`)
  return [...others.values(), ...(mine ? [mine] : [])]
}

/** 各畫面的大小與狀態(記錄用) */
export const displayInfo = (): string[] => displays().map((x) => {
  const g = x.geometry(x.root)
  return `X 畫面 ${x.name}:${g ? `${g.width}x${g.height}` : '讀不到大小'}${x === own ? '(自己)' : ''}`
})

function noteGame (g: GameWin): void {
  const b = g.x.geometry(g.w)
  note('遊戲視窗', 'ok', `在 ${g.x.name},視窗 0x${g.w.toString(16)},${b ? `${b.width}x${b.height} 位置 ${b.x},${b.y}` : '讀不到大小'},Steam 編號 ${g.x.cardinal(g.w, 'STEAM_GAME') ?? '無'}`)
}

let missingAt = 0
/** 找不到遊戲時說明看到了什麼;只列標題像遊戲的,別的視窗只報數量與大小 */
function noteMissing (all: readonly XConn[]): void {
  if (Date.now() - missingAt < 10_000) return
  missingAt = Date.now()
  note('遊戲視窗', 'wait', `還沒看到(遊戲開著卻一直是這樣 = 有問題)。${all.map((x) => {
    const wins = x.topWindows()
    const like = wins.filter(w => /^Path of Exile/i.test(w.title)).map(w => `「${w.title}」${w.size}`)
    // 桌面的視窗隨時在變,只有遊戲模式才列數量
    return `${x.name} ${like.length ? `有相近的 ${like.join('、')}` : isGamescope() ? `有 ${wins.length} 個視窗 ${wins.slice(0, 5).map(w => w.size).join('、')}` : '沒有相近的標題'}`
  }).join(';')}`)
}

export interface GameWin { x: XConn, w: number }
let game: GameWin & { title: string } | null = null

/** 遊戲視窗與它的畫面;記住上次找到的,視窗不在了才重找 */
export function gameWindow (title: string): GameWin | null {
  if (game?.title === title && game.x.alive && game.x.title(game.w) === title) return game
  game = null
  for (const x of displays()) {
    const w = x.findByTitle(title, true)
    if (w) { game = { x, w, title }; noteGame(game); break }
  }
  return game
}

/** 有這些標題的視窗(含最小化) */
export const findTitles = (titles: readonly string[]): string[] => {
  const all = displays()
  const found = titles.filter(t => all.some(x => x.findByTitle(t) != null))
  if (!found.length) noteMissing(all)
  return found
}

/** 剪貼簿在各畫面由誰提供(只有視窗編號,不讀內容):分得出「遊戲沒複製」和「複製了但沒同步到這裡」 */
export const clipboardOwners = (): string => displays().map((x) => {
  const o = x.clipboardOwner()
  return `${x.name} ${o ? `0x${o.toString(16)}` : '無'}`
}).join('、')

/** 送鍵、游標、鍵盤狀態用的畫面 = 遊戲所在的畫面(還沒找到遊戲 → 自己的) */
export const inputDisplay = (): XConn | null => game?.x.alive ? game.x : ownDisplay()

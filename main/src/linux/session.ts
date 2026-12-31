/**
 * Linux 執行環境:一般桌面(X11 / XWayland)或 SteamOS 遊戲模式(gamescope),以及「遊戲在哪個 X 畫面」。
 *
 * 遊戲模式:Steam 與疊加層在 `:0`,遊戲在 `:1`(gamescope 各開一個 Xwayland)。桌面:都在 `$DISPLAY`。
 */
import { readdirSync } from 'node:fs'
import { XConn } from './xcb'

let own: XConn | null | undefined
/** 本程式所在的畫面;連不上 → null */
export function ownDisplay (): XConn | null {
  if (own === undefined) {
    try { own = new XConn(process.env.DISPLAY ?? ':0') } catch (e) { own = null; console.warn('[linux]', (e as Error).message) }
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
  }
  return [...others.values(), ...(mine ? [mine] : [])]
}

export interface GameWin { x: XConn, w: number }
let game: GameWin & { title: string } | null = null

/** 遊戲視窗與它的畫面;記住上次找到的,視窗不在了才重找 */
export function gameWindow (title: string): GameWin | null {
  if (game?.title === title && game.x.alive && game.x.title(game.w) === title) return game
  game = null
  for (const x of displays()) {
    const w = x.findByTitle(title, true)
    if (w) { game = { x, w, title }; break }
  }
  return game
}

/** 有這些標題的視窗(含最小化) */
export const findTitles = (titles: readonly string[]): string[] => {
  const all = displays()
  return titles.filter(t => all.some(x => x.findByTitle(t) != null))
}

/** 送鍵、游標、鍵盤狀態用的畫面 = 遊戲所在的畫面(還沒找到遊戲 → 自己的) */
export const inputDisplay = (): XConn | null => game?.x.alive ? game.x : ownDisplay()

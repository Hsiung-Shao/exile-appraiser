/** overlay 與遊戲視窗的綁定:一般用 electron-overlay-window;SteamOS 遊戲模式用自己的(原因見 gamescope-overlay.ts) */
import { OverlayController as lib } from 'electron-overlay-window'
import { gamescopeOverlay } from '../linux/gamescope-overlay'
import { isGamescope } from '../linux/session'

export const OverlayController = (isGamescope() ? gamescopeOverlay : lib) as typeof lib

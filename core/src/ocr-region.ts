// 手動辨識區域(client 比例)換長寬比時的換算。零依賴:main(esbuild)以相對路徑 import。
// PoE 介面大小跟著 client 高度,面板貼左緣或置中 → 同長寬比換解析度時比例照用;長寬比變了要以高度為單位重算水平位置。
import { stashLeft } from './stash/layout'

/** `a` = 框選當時的長寬比(寬 / 高);舊設定沒有 = 不換算 */
export interface FitRegion { x: number, y: number, w: number, h: number, a?: number }
/** left = 貼遊戲畫面左緣(超寬補黑邊時從黑邊起算);center = 置中 */
export type RegionAnchor = 'left' | 'center'

/** 長寬比差在 1% 內當成一樣(1366×768 之類的取整) */
const SAME_ASPECT = 0.01
const UNIT = 10_000

/** 面板錨點的水平位置(單位 = client 高) */
function anchorX (aspect: number, anchor: RegionAnchor): number {
  return anchor === 'center' ? aspect / 2 : stashLeft(aspect * UNIT, UNIT) / UNIT
}

export function fitRegion<R extends FitRegion> (region: R | null | undefined, client: { width: number, height: number } | null, anchor: RegionAnchor): R | null {
  if (!region) return null
  if (!region.a || !client || !(client.width > 0 && client.height > 0)) return region
  const now = client.width / client.height
  if (Math.abs(now / region.a - 1) <= SAME_ASPECT) return region
  const shift = anchorX(now, anchor) - anchorX(region.a, anchor)
  const at = (x: number) => Math.min(1, Math.max(0, (x * region.a! + shift) / now))
  const x = at(region.x)
  const w = at(region.x + region.w) - x
  return w > 0 ? { ...region, x, w, a: now } : region
}

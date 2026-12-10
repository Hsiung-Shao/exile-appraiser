/**
 * overlay 小視窗的縮放(2026-12-11 使用者要求:計時器與章節助手可以縮放)。
 * 懸浮選單開著(視窗可互動)時,右下角出現縮放把手:拖曳 = 依拖曳量等比例放大 / 縮小,放開才寫設定;雙擊 = 回預設。
 * 縮放的對象是一個數字設定(章節助手 = 字級 px、計時器 = 百分比),整個小視窗用 em 排版所以跟著等比例變。
 * 相對路徑匯入(renderer vitest 不載別名)。
 */
import { shallowRef } from 'vue'

export interface ScaleRange { min: number, max: number, step: number }

/**
 * 拖曳量 → 新的數值:寬、高各自的放大倍率取平均(斜拉最自然),乘上開始時的值,依 step 取整並夾在範圍內。
 * 視窗大小量不到(0)= 原值。
 */
export function scaleByDrag (start: { w: number, h: number }, d: { dx: number, dy: number }, value: number, r: ScaleRange): number {
  if (!(start.w > 0) || !(start.h > 0)) return value
  const ratio = Math.max(0.05, ((start.w + d.dx) / start.w + (start.h + d.dy) / start.h) / 2)
  const v = Math.round(value * ratio / r.step) * r.step
  return Math.min(r.max, Math.max(r.min, v))
}

/**
 * 縮放把手的指標事件(pointer capture;放開才呼叫 `commit`)。`draft` = 拖曳中的值(null = 沒在拖),畫面用 `draft ?? 設定值`。
 */
export function useScaleHandle (o: {
  value: () => number
  commit: (v: number) => void
  size: () => { w: number, h: number }
  range: ScaleRange
}) {
  const draft = shallowRef<number | null>(null)
  let grab = { x: 0, y: 0, id: -1, w: 0, h: 0, v: 0 }
  function onDown (e: PointerEvent) {
    if (e.button !== 0) return
    const s = o.size()
    grab = { x: e.clientX, y: e.clientY, id: e.pointerId, w: s.w, h: s.h, v: o.value() }
    draft.value = grab.v
    try { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId) } catch { /* 合成事件沒有對應的指標 */ }
    e.preventDefault()
    e.stopPropagation()
  }
  function onMove (e: PointerEvent) {
    if (draft.value == null || e.pointerId !== grab.id) return
    draft.value = scaleByDrag({ w: grab.w, h: grab.h }, { dx: e.clientX - grab.x, dy: e.clientY - grab.y }, grab.v, o.range)
  }
  function onUp (e: PointerEvent) {
    if (draft.value == null || e.pointerId !== grab.id) return
    const v = draft.value
    draft.value = null
    if (v !== grab.v) o.commit(v)
  }
  /** 選單收起:中止拖曳、不寫設定 */
  function cancel () { draft.value = null }
  return { draft, onDown, onMove, onUp, cancel }
}

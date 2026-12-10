// 章節助手地名懸停小視窗(AreaPeek.vue)的擺放,純函式(2026-12-11)。

/** 小卡左邊放得下就放左邊,否則右邊;上緣對齊地名、整個夾在畫面內(邊距 8);還沒量到大小先當 280 寬 */
export function peekPlace (anchor: { top: number }, card: { left: number, right: number }, box: { w: number, h: number }, view: { w: number, h: number }): { left: number, top: number } {
  const gap = 8
  const w = box.w || 280
  const left = card.left - gap - w >= gap ? card.left - gap - w : Math.min(card.right + gap, Math.max(gap, view.w - w - gap))
  const top = Math.max(gap, Math.min(anchor.top, view.h - (box.h || 0) - gap))
  return { left: Math.round(left), top: Math.round(top) }
}

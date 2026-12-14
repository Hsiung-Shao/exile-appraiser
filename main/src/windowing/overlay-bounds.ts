/**
 * overlay 視窗的大小 / 位置要一直等於遊戲 client(2026-12-15 使用者錄影:框選區域與符文價格整層往右偏 788 px)。
 *
 * electron-overlay-window 的 `OVERLAY_WINDOW_OPTS` 是 `resizable: true`,無框視窗在 Windows 仍有一圈看不見的縮放邊框;
 * overlay 取得焦點(框選層 / 設定 / 懸浮選單)時,從螢幕最邊緣開始拖曳按到的是邊框 → 整個 overlay 被縮小,
 * 而套件只在遊戲視窗移動時才重設大小 → 一直偏到重開。純函式,不 import electron。
 */
export interface Rect { x: number, y: number, width: number, height: number }

/**
 * Windows 拿掉縮放邊框。實測(WM_NCHITTEST,Electron 45):`resizable: true` 四邊回 HTLEFT / HTRIGHT / HTTOP / HTBOTTOM,
 * `false` 全部是 HTCLIENT;程式呼叫 `setBounds`(跟著遊戲視窗移動 / 縮放)兩者結果相同。其他平台維持套件預設(沒有實測)。
 */
export function overlayBorderOpts (platform: NodeJS.Platform): { resizable?: false } {
  return platform === 'win32' ? { resizable: false } : {}
}

/** 差 2 px 以內算相同(實體像素換 DIP 的取整) */
export function boundsDrifted (now: Rect, want: Rect): boolean {
  return (['x', 'y', 'width', 'height'] as const).some(k => Math.abs(now[k] - want[k]) > 2)
}

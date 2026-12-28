/**
 * PoE2 祭祀面板(恩賜之物)查價:物品圖示的縮小特徵(`data/poe2/ritual/icons.json`,`scripts/sync-ritual-icons.mjs` 產生)。
 * 面板只畫圖示、沒有文字(Client.txt 也不記),所以物品身分靠「畫面上的格子縮成小圖 ↔ 官方圖示縮成的小圖」比對。
 * 做法參考 portlek/scalpel-ritual-ninja(MIT)的說明,程式與資料皆自寫 / 自產;不送任何輸入、不讀遊戲記憶體。
 */

/** 遊戲畫在物品後面的底色;與產生腳本的 `ITEM_BG` 相同 */
export const ITEM_BG: readonly [number, number, number] = [2, 2, 29]

export interface RitualIcon {
  /** 佔幾格 */
  w: number
  h: number
  unique: boolean
  /** 用這張圖的物品(英文 refName);傳奇藥劑有兩張:裝滿的(CDN)與空瓶(祭祀給的是 0 充能,資料檔標 `e`) */
  items: string[]
  /** RGB,(w × n) × (h × n) 像素,n = `cellPx(w, h)` */
  sig: Uint8Array
}

export interface RitualIcons {
  cell1x1: number
  cell: number
  icons: RitualIcon[]
}

/** 每格幾個像素 */
export const cellPx = (f: Pick<RitualIcons, 'cell1x1' | 'cell'>, w: number, h: number): number => w === 1 && h === 1 ? f.cell1x1 : f.cell

function decode (b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

export function parseRitualIcons (doc: unknown): RitualIcons {
  const d = doc as { schema?: number, cell1x1?: number, cell?: number, groups?: Array<{ w: number, h: number, u?: number, items: string[], sig: string }> }
  if (d?.schema !== 1 || !(d.cell1x1! > 0) || !(d.cell! > 0) || !Array.isArray(d.groups)) throw new Error('icons.json 格式不符')
  const f = { cell1x1: d.cell1x1!, cell: d.cell! }
  return {
    ...f,
    icons: d.groups.map((g, i) => {
      const sig = decode(g.sig)
      const n = cellPx(f, g.w, g.h)
      if (sig.length !== g.w * g.h * n * n * 3 || !g.items?.length) throw new Error(`icons.json 第 ${i} 組大小不符`)
      return { w: g.w, h: g.h, unique: g.u === 1, items: g.items, sig }
    })
  }
}

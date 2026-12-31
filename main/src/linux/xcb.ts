/**
 * 直接問 X server(libxcb,經 koffi):視窗標題 / 位置 / 畫面、游標、鍵盤狀態、按鍵攔截。
 * 用 xcb 不用 Xlib:Xlib 遇到「視窗剛關掉」這類錯誤會結束整個程式,xcb 只是回空值。
 * 一個 `XConn` = 一個畫面(`:0`);SteamOS 遊戲模式裡遊戲在另一個畫面(`:1`),要各開一條。
 */
import { koffi } from '../win-native'

type Fn = (...args: any[]) => any
interface Lib { free: Fn, [name: string]: Fn }
let lib: Lib | undefined

/** 複製一塊 C 記憶體。不能用 `koffi.view`:Electron 不准直接引用外部記憶體,會整個當掉 */
function copy (p: unknown, size: number): Buffer {
  const b = Buffer.allocUnsafeSlow(size)
  load().memcpy(b, p, size)
  return b
}

function load (): Lib {
  if (lib) return lib
  const k = koffi()
  const x = k.load('libxcb.so.1')
  k.struct('ScreenIter', { data: 'void*', rem: 'int', index: 'int' })
  // cookie 是只有一個 uint32 的 struct,傳遞方式與 uint32 相同
  const req = (name: string, args: string): Fn => x.func(`uint32_t ${name}(void* c, ${args})`)
  const reply = (name: string): Fn => x.func(`void* ${name}_reply(void* c, uint32_t cookie, void* err)`)
  // 從主程式找(不指名 libc):Electron 換掉了 malloc / free,用 libc 的 free 去放會當掉
  const c = k.load(null)
  const l: Lib = {
    free: c.func('void free(void* p)'),
    memcpy: c.func('void* memcpy(void* dst, void* src, size_t n)'),
    connect: x.func('void* xcb_connect(const char* name, void* screen)'),
    error: x.func('int xcb_connection_has_error(void* c)'),
    disconnect: x.func('void xcb_disconnect(void* c)'),
    setup: x.func('void* xcb_get_setup(void* c)'),
    screens: x.func('ScreenIter xcb_setup_roots_iterator(void* setup)'),
    flush: x.func('int xcb_flush(void* c)'),
    poll: x.func('void* xcb_poll_for_event(void* c)'),
    changeProp: req('xcb_change_property', 'uint8_t mode, uint32_t w, uint32_t prop, uint32_t type, uint8_t format, uint32_t n, void* data'),
    checkRequest: x.func('void* xcb_request_check(void* c, uint32_t cookie)'),
    grabKey: req('xcb_grab_key_checked', 'uint8_t owner, uint32_t w, uint16_t mods, uint8_t key, uint8_t pm, uint8_t km'),
    ungrabKey: req('xcb_ungrab_key', 'uint8_t key, uint32_t w, uint16_t mods'),
    ungrabKeyboard: req('xcb_ungrab_keyboard', 'uint32_t time')
  }
  for (const [name, args] of [
    ['xcb_intern_atom', 'uint8_t only, uint16_t n, const char* name'],
    ['xcb_get_property', 'uint8_t del, uint32_t w, uint32_t prop, uint32_t type, uint32_t off, uint32_t len'],
    ['xcb_query_tree', 'uint32_t w'],
    ['xcb_get_selection_owner', 'uint32_t selection'],
    ['xcb_get_geometry', 'uint32_t w'],
    ['xcb_get_window_attributes', 'uint32_t w'],
    ['xcb_translate_coordinates', 'uint32_t src, uint32_t dst, int16_t x, int16_t y'],
    ['xcb_query_pointer', 'uint32_t w'],
    ['xcb_get_image', 'uint8_t format, uint32_t w, int16_t x, int16_t y, uint16_t width, uint16_t height, uint32_t mask'],
    ['xcb_get_keyboard_mapping', 'uint8_t first, uint8_t count']
  ]) { l[name] = req(name, args); l[`${name}_reply`] = reply(name) }
  // 這個要求沒有參數
  l.xcb_query_keymap = x.func('uint32_t xcb_query_keymap(void* c)')
  l.xcb_query_keymap_reply = reply('xcb_query_keymap')
  return lib = l
}

export interface Rect { x: number, y: number, width: number, height: number }
export interface KeyPress { keycode: number, state: number }

const PROP_MODE_REPLACE = 0
const CARDINAL = 6
const IS_VIEWABLE = 2

export class XConn {
  readonly root: number
  private readonly atoms = new Map<string, number>()
  private closed = false

  /** 連不上丟例外 */
  constructor (readonly name: string) {
    const l = load()
    this.c = l.connect(name, null)
    if (l.error(this.c)) { l.disconnect(this.c); this.closed = true; throw new Error(`連不上 X 畫面 ${name}`) }
    this.root = koffi().decode(l.screens(l.setup(this.c)).data, 'uint32_t') as number
  }

  private readonly c: unknown

  get alive (): boolean { return !this.closed && load().error(this.c) === 0 }

  close (): void {
    if (this.closed) return
    this.closed = true
    load().disconnect(this.c)
  }

  /** 送出要求並等回覆;視窗不在了等錯誤 → null */
  private ask (name: string, ...args: unknown[]): Buffer | null {
    if (!this.alive) return null
    const l = load()
    const p = l[`${name}_reply`](this.c, l[name](this.c, ...args), null)
    if (!p) return null
    try {
      return copy(p, 32 + copy(p, 8).readUInt32LE(4) * 4)
    } finally { l.free(p) }
  }

  atom (name: string): number {
    let a = this.atoms.get(name)
    if (!a) {
      a = this.ask('xcb_intern_atom', 0, Buffer.byteLength(name), name)?.readUInt32LE(8) ?? 0
      this.atoms.set(name, a)
    }
    return a
  }

  prop (w: number, name: string): Buffer | null {
    const r = this.ask('xcb_get_property', 0, w, this.atom(name), 0, 0, 4096)
    if (!r || r[1] === 0) return null
    return r.subarray(32, 32 + r.readUInt32LE(16) * r[1] / 8)
  }

  cardinal (w: number, name: string): number | null {
    const v = this.prop(w, name)
    return v && v.length >= 4 ? v.readUInt32LE() : null
  }

  setCardinal (w: number, name: string, value: number): void {
    const b = Buffer.alloc(4)
    b.writeUInt32LE(value)
    load().changeProp(this.c, PROP_MODE_REPLACE, w, this.atom(name), CARDINAL, 32, 1, b)
    load().flush(this.c)
  }

  title (w: number): string {
    return (this.prop(w, '_NET_WM_NAME') ?? this.prop(w, 'WM_NAME'))?.toString('utf8') ?? ''
  }

  visible (w: number): boolean {
    return this.ask('xcb_get_window_attributes', w)?.[26] === IS_VIEWABLE
  }

  /** 內容區在螢幕上的位置(實體像素);視窗不在了 → null */
  geometry (w: number): Rect | null {
    const g = this.ask('xcb_get_geometry', w)
    const t = g && this.ask('xcb_translate_coordinates', w, this.root, 0, 0)
    return g && t ? { x: t.readInt16LE(12), y: t.readInt16LE(14), width: g.readUInt16LE(16), height: g.readUInt16LE(18) } : null
  }

  private children (w: number): number[] {
    const r = this.ask('xcb_query_tree', w)
    return r ? Array.from({ length: r.readUInt16LE(16) }, (_, i) => r.readUInt32LE(32 + i * 4)) : []
  }

  /** 看得到的最上層視窗(診斷用) */
  topWindows (): Array<{ title: string, size: string }> {
    return this.children(this.root).filter(w => this.visible(w)).map((w) => {
      const g = this.geometry(w)
      return { title: this.title(w), size: `${g?.width}x${g?.height}` }
    })
  }

  /** 標題完全相同的視窗(含最小化;`visibleOnly` 只要看得到的)。視窗管理員會多包一到兩層 */
  findByTitle (title: string, visibleOnly = false): number | null {
    if (!title) return null
    const list = this.prop(this.root, '_NET_CLIENT_LIST')
    if (list) {
      for (let i = 0; i + 4 <= list.length; i += 4) {
        const w = list.readUInt32LE(i)
        if (this.title(w) === title && (!visibleOnly || this.visible(w))) return w
      }
    }
    let level = this.children(this.root)
    for (let depth = 0; depth < 3 && level.length; depth++) {
      for (const w of level) if (this.title(w) === title && (!visibleOnly || this.visible(w))) return w
      level = level.flatMap(w => this.children(w))
    }
    return null
  }

  pointer (): { x: number, y: number } | null {
    const r = this.ask('xcb_query_pointer', this.root)
    return r ? { x: r.readInt16LE(16), y: r.readInt16LE(18) } : null
  }

  /** 視窗內容(BGRA,由上到下)。XWayland 與有合成器的桌面拿到的是視窗自己的畫面,不含蓋在上面的 overlay */
  capture (w: number, width: number, height: number): Buffer {
    const r = this.ask('xcb_get_image', 2 /* ZPixmap */, w, 0, 0, width, height, 0xffffffff)
    if (!r) throw new Error('X server 沒有回傳畫面')
    const px = r.subarray(32)
    if (px.length !== width * height * 4) throw new Error(`畫面大小不對(${px.length} 位元組,色深 ${r[1]})`)
    // 24 位元色深的第四個位元組沒有定義 → 補成不透明
    const words = new Uint32Array(px.buffer, px.byteOffset, width * height)
    for (let i = 0; i < words.length; i++) words[i] |= 0xff000000
    return px
  }

  /** 現在按著的鍵(keycode 是否按著) */
  keysDown (): (keycode: number) => boolean {
    const r = this.ask('xcb_query_keymap')
    return code => r != null && code > 0 && (r[8 + (code >> 3)] & (1 << (code & 7))) !== 0
  }

  /** keysym → keycode(目前鍵盤配置;沒有 → 0) */
  keycodes (): (keysym: number) => number {
    const r = this.ask('xcb_get_keyboard_mapping', 8, 248)
    const per = r?.[1] ?? 0
    const map = new Map<number, number>()
    for (let i = 0; r && i < 248 * per; i++) {
      const sym = r.readUInt32LE(32 + i * 4)
      if (sym && !map.has(sym)) map.set(sym, 8 + Math.floor(i / per))
    }
    return sym => map.get(sym) ?? 0
  }

  /** 攔截一個組合鍵;被別的程式佔用 → false */
  grabKey (keycode: number, mods: number): boolean {
    const l = load()
    const err = l.checkRequest(this.c, l.grabKey(this.c, 1, this.root, mods, keycode, 1, 1))
    if (err) l.free(err)
    return !err
  }

  /** 剪貼簿現在由哪個視窗提供(0 = 沒有);診斷「遊戲有沒有複製」用 */
  clipboardOwner (): number { return this.ask('xcb_get_selection_owner', this.atom('CLIPBOARD'))?.readUInt32LE(8) ?? 0 }

  ungrabKey (keycode: number, mods: number): void { load().ungrabKey(this.c, keycode, this.root, mods) }
  flush (): void { load().flush(this.c) }

  /**
   * 放開鍵盤:攔到的組合鍵在實體按鍵放開前,所有按鍵(含 XTest 送的)都只會送到攔截的這條連線,遊戲收不到。
   * 等一次回覆才返回,確保之後從別條連線送的鍵已經不受影響。不影響已登記的組合鍵。
   */
  ungrabKeyboard (): void {
    if (!this.alive) return
    load().ungrabKeyboard(this.c, 0)
    this.ask('xcb_query_keymap')
  }

  /** 收走等著的事件,只回按下的鍵 */
  keyPresses (): KeyPress[] {
    const out: KeyPress[] = []
    const l = load()
    for (let p = this.alive ? l.poll(this.c) : null; p; p = l.poll(this.c)) {
      const e = copy(p, 32)
      if ((e[0] & 0x7f) === 2) out.push({ keycode: e[1], state: e.readUInt16LE(28) })
      l.free(p)
    }
    return out
  }
}

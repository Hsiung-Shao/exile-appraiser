/**
 * 直接呼叫 Windows(user32 / gdi32 / kernel32,經 koffi):Ctrl 狀態、已安裝字體、遊戲程式路徑。
 *
 * 2026-12-29 使用者裁定:程式任何地方都不准啟動 PowerShell(被防毒擋、被改掉模組路徑、系統檔案損壞時整批功能失效;
 * 守門 `test/no-powershell.test.ts`)。這裡全部只讀:不裝掛鉤、不送輸入。載入不了會丟例外,由呼叫端當成「用不了」。
 */
import { createRequire } from 'node:module'

type Koffi = typeof import('koffi')
let koffiMod: Koffi | undefined
export const koffi = (): Koffi => koffiMod ??= createRequire(__filename)('koffi') as Koffi

/** CPU 有沒有 AVX2;問不到當成有(絕大多數電腦) */
export function hasAvx2 (): boolean {
  try {
    return koffi().load('kernel32.dll').func('int __stdcall IsProcessorFeaturePresent(uint32_t f)')(40 /* PF_AVX2_INSTRUCTIONS_AVAILABLE */) !== 0
  } catch (e) {
    console.warn('[ocr] 查不到 CPU 指令集', e)
    return true
  }
}

const VK_CONTROL = 0x11
/** 回傳「現在有沒有按著 Ctrl」的函式(`GetAsyncKeyState`) */
export function isCtrlDown (): () => boolean {
  const f = koffi().load('user32.dll').func('int16_t __stdcall GetAsyncKeyState(int vk)')
  return () => (f(VK_CONTROL) & 0x8000) !== 0
}

/** 已安裝字體的 family 名稱(目前系統語系的名稱;不含點陣 / 向量舊字型與直排 `@` 字型) */
export function listFontFamilies (): string[] {
  const k = koffi()
  const user = k.load('user32.dll')
  const gdi = k.load('gdi32.dll')
  const proto = k.proto('int __stdcall PpzFontProc(void* lf, void* tm, uint32_t type, intptr_t lparam)')
  const getDC = user.func('void* __stdcall GetDC(void* hwnd)')
  const releaseDC = user.func('int __stdcall ReleaseDC(void* hwnd, void* dc)')
  const enumFonts = gdi.func('EnumFontFamiliesExW', 'int', ['void*', 'void*', k.pointer(proto), 'intptr_t', 'uint32_t'])
  const lf = Buffer.alloc(92)
  lf[23] = 1 // DEFAULT_CHARSET = 每種字集都列
  const names = new Set<string>()
  const dc = getDC(null)
  try {
    enumFonts(dc, lf, (font: unknown, _tm: unknown, type: number) => {
      const charset = k.decode(font, 23, 'uint8_t') as number
      const name = String.fromCharCode(...k.decode(font, 28, k.array('uint16_t', 32, 'Array')) as number[]).split('\0')[0]
      if (type !== 1 && charset !== 255 && !name.startsWith('@')) names.add(name)
      return 1
    }, 0, 0)
  } finally { releaseDC(null, dc) }
  return [...names]
}

/** 視窗標題完全相同的程式路徑;沒有才找執行檔名稱符合的 */
export function findGameExePaths (title: string, matchName: (exe: string) => boolean): { byTitle: boolean, paths: string[] } {
  const k = koffi()
  const user = k.load('user32.dll')
  const kernel = k.load('kernel32.dll')
  const open = kernel.func('intptr_t __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)')
  const close = kernel.func('int __stdcall CloseHandle(intptr_t h)')
  const image = kernel.func('int __stdcall QueryFullProcessImageNameW(intptr_t h, uint32_t flags, void* buf, void* size)')
  const pathOf = (pid: number): string | null => {
    const h = open(0x1000 /* PROCESS_QUERY_LIMITED_INFORMATION */, 0, pid)
    if (!h) return null
    try {
      const buf = Buffer.alloc(65536)
      const size = Buffer.alloc(4)
      size.writeUInt32LE(buf.length / 2)
      return image(h, 0, buf, size) ? buf.toString('utf16le', 0, size.readUInt32LE() * 2) : null
    } finally { close(h) }
  }
  const pids = new Set<number>()
  const find = user.func('void* __stdcall FindWindowExW(void* parent, void* after, str16 cls, str16 title)')
  const text = user.func('int __stdcall GetWindowTextW(void* hwnd, void* buf, int max)')
  const owner = user.func('uint32_t __stdcall GetWindowThreadProcessId(void* hwnd, void* pid)')
  const buf = Buffer.alloc(1024)
  const id = Buffer.alloc(4)
  let hwnd: unknown = null
  for (let i = 0; title !== '' && i < 64 && (hwnd = find(null, hwnd, null, title)); i++) {
    if (buf.toString('utf16le', 0, text(hwnd, buf, 512) * 2) === title && owner(hwnd, id)) pids.add(id.readUInt32LE())
  }
  const paths = (): string[] => [...pids].map(pathOf).filter((p): p is string => p != null)
  const byTitle = paths()
  if (byTitle.length) return { byTitle: true, paths: byTitle }
  pids.clear()
  const snap = kernel.func('intptr_t __stdcall CreateToolhelp32Snapshot(uint32_t flags, uint32_t pid)')(2, 0)
  if (Number(snap) === -1) return { byTitle: false, paths: [] }
  try {
    // PROCESSENTRY32W(x64):大小 568、pid 在 8、執行檔名在 44
    const e = Buffer.alloc(568)
    e.writeUInt32LE(e.length)
    const next = kernel.func('int __stdcall Process32NextW(intptr_t h, void* e)')
    for (let ok = kernel.func('int __stdcall Process32FirstW(intptr_t h, void* e)')(snap, e); ok; ok = next(snap, e)) {
      if (matchName(e.toString('utf16le', 44).split('\0')[0])) pids.add(e.readUInt32LE(8))
    }
  } finally { close(snap) }
  return { byTitle: false, paths: paths() }
}

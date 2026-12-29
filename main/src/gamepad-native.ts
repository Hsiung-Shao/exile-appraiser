/**
 * 讀手把(XInput + Sony HID,經 koffi);在 `gamepad-worker.ts` 子行程裡跑。只讀:不裝掛鉤、不送輸入、不寫裝置。
 * 輸出的行見 `gamepad.ts` `parseGamepadLine`。
 *
 * Sony 手把用重疊讀取:送出 ReadFile 後每次輪詢看完成了沒(OVERLAPPED 的第一個欄位),不佔執行緒;
 * 系統替每支手把留最近 32 份報告,30 ms 輪詢讀得完。
 */
import { sonyButtonOffset, sonyKind, TRIGGER_THRESHOLD } from './gamepad'
import { koffi } from './win-native'

const RESCAN_MS = 2000
const OPEN_RETRY_MS = 30_000
const STATUS_PENDING = 0x103
const ERROR_IO_PENDING = 997
/** 一次輪詢每支最多讀幾份(防呆) */
const MAX_REPORTS = 64
/** 共用讀寫:不影響遊戲、Steam 讀同一支手把 */
const SHARE_READ_WRITE = 3
const FILE_FLAG_OVERLAPPED = 0x40000000

interface Dev { id: number, path: string, h: number | bigint, dualsense: boolean, bluetooth: boolean, buf: Buffer, ov: Buffer, last: number }

/** XInput 狀態(`XINPUT_STATE`,16 位元組)→ 遮罩;板機與搖桿超過門檻當成按下 */
export function xinputMask (s: Buffer): number {
  let m = s.readUInt16LE(4)
  if (s[6] > TRIGGER_THRESHOLD) m |= 0x10000
  if (s[7] > TRIGGER_THRESHOLD) m |= 0x20000
  const lx = s.readInt16LE(8); const ly = s.readInt16LE(10); const ry = s.readInt16LE(14)
  if (ly > 16000) m |= 0x40000
  if (ly < -16000) m |= 0x80000
  if (lx < -16000) m |= 0x100000
  if (lx > 16000) m |= 0x200000
  if (ry > 16000) m |= 0x400000
  if (ry < -16000) m |= 0x800000
  return m
}

/** Sony 輸入報告 → 按鍵兩個位元組 + 搖桿方向(第 16–21 位;`sonyMask` 的輸入);不是按鍵報告 → null */
export function sonyKey (b: Buffer, n: number, dualsense: boolean, bluetooth: boolean): number | null {
  const off = sonyButtonOffset(dualsense, bluetooth, b[0])
  if (off < 0 || off + 2 > n) return null
  const s = b[0] === 0x11 ? 3 : b[0] === 0x31 ? 2 : 1
  let st = 0
  if (s + 3 < n) {
    if (b[s + 1] < 64) st |= 1
    if (b[s + 1] > 192) st |= 2
    if (b[s] < 64) st |= 4
    if (b[s] > 192) st |= 8
    if (b[s + 3] < 64) st |= 16
    if (b[s + 3] > 192) st |= 32
  }
  return b[off] | (b[off + 1] << 8) | (st << 16)
}

export function createPadReader (out: (line: string) => void, now: () => number = Date.now): { tick: () => void, close: () => void } {
  const k = koffi()
  const xinput = (() => { try { return k.load('xinput1_4.dll') } catch { return k.load('xinput9_1_0.dll') } })()
  const getState = xinput.func('uint32_t __stdcall XInputGetState(uint32_t i, void* state)')
  const kernel = k.load('kernel32.dll')
  const setup = k.load('setupapi.dll')
  const hidGuid = k.load('hid.dll').func('void __stdcall HidD_GetHidGuid(void* guid)')
  const classDevs = setup.func('intptr_t __stdcall SetupDiGetClassDevsW(void* guid, void* e, void* parent, uint32_t flags)')
  const enumIf = setup.func('int __stdcall SetupDiEnumDeviceInterfaces(intptr_t set, void* dev, void* guid, uint32_t i, void* data)')
  const detail = setup.func('int __stdcall SetupDiGetDeviceInterfaceDetailW(intptr_t set, void* data, void* detail, uint32_t size, void* req, void* dev)')
  const destroy = setup.func('int __stdcall SetupDiDestroyDeviceInfoList(intptr_t set)')
  const createFile = kernel.func('intptr_t __stdcall CreateFileW(str16 path, uint32_t access, uint32_t share, void* sa, uint32_t disp, uint32_t flags, intptr_t t)')
  const readFile = kernel.func('int __stdcall ReadFile(intptr_t h, void* buf, uint32_t n, void* read, void* ov)')
  const lastError = kernel.func('uint32_t __stdcall GetLastError()')
  const cancel = kernel.func('int __stdcall CancelIoEx(intptr_t h, void* ov)')
  const closeHandle = kernel.func('int __stdcall CloseHandle(intptr_t h)')

  const guid = Buffer.alloc(16)
  hidGuid(guid)
  const devs = new Map<string, Dev>()
  const retryAt = new Map<string, number>()
  const state = Buffer.alloc(16)
  const connected = [false, false, false, false]
  const nextTry = [0, 0, 0, 0]
  let nextId = 0
  let nextScan = 0
  let last = -1

  function hidPaths (): string[] {
    const list: string[] = []
    const set = classDevs(guid, null, null, 0x12 /* PRESENT | DEVICEINTERFACE */)
    if (Number(set) === -1) return list
    try {
      for (let i = 0; ; i++) {
        const data = Buffer.alloc(32)
        data.writeUInt32LE(32)
        if (!enumIf(set, null, guid, i, data)) break
        const req = Buffer.alloc(4)
        detail(set, data, null, 0, req, null)
        const size = req.readUInt32LE()
        if (size <= 4) continue
        const buf = Buffer.alloc(size)
        buf.writeUInt32LE(8)
        if (detail(set, data, buf, size, req, null)) list.push(buf.toString('utf16le', 4).split('\0')[0].toLowerCase())
      }
    } finally { destroy(set) }
    return list
  }

  function drop (d: Dev, tell: boolean): void {
    devs.delete(d.path)
    cancel(d.h, null)
    closeHandle(d.h)
    // 取消是非同步的:系統還可能寫這兩塊記憶體,晚一點才讓它們被回收
    setTimeout(() => { d.buf.fill(0); d.ov.fill(0) }, 1000).unref()
    if (tell) out(`g${d.id}`)
  }

  /** 送出下一次讀取;裝置不在了 → false */
  function request (d: Dev): boolean {
    d.ov.fill(0)
    return readFile(d.h, d.buf, d.buf.length, null, d.ov) !== 0 || lastError() === ERROR_IO_PENDING
  }

  function scan (t: number): void {
    const paths = hidPaths()
    for (const d of [...devs.values()]) if (!paths.includes(d.path)) drop(d, true)
    for (const p of paths) {
      const kind = sonyKind(p)
      if (!kind || devs.has(p) || t < (retryAt.get(p) ?? 0)) continue
      const open = (access: number) => createFile(p, access, SHARE_READ_WRITE, null, 3, FILE_FLAG_OVERLAPPED, 0)
      let h = open(0xC0000000)
      if (Number(h) === -1) h = open(0x80000000)
      if (Number(h) === -1) {
        retryAt.set(p, t + OPEN_RETRY_MS)
        out(`e${kind.kind}`)
        continue
      }
      const d: Dev = { id: nextId++, path: p, h, dualsense: kind.kind === 'dualsense', bluetooth: kind.bluetooth, buf: Buffer.alloc(1024), ov: Buffer.alloc(32), last: -1 }
      devs.set(p, d)
      out(`o${d.id} ${kind.kind} ${kind.bluetooth ? 'bt' : 'usb'}`)
      if (!request(d)) drop(d, true)
    }
  }

  function readReports (d: Dev): void {
    for (let i = 0; i < MAX_REPORTS; i++) {
      const status = d.ov.readUInt32LE(0)
      if (status === STATUS_PENDING) return
      if (status !== 0) { drop(d, true); return }
      const key = sonyKey(d.buf, d.ov.readUInt32LE(8), d.dualsense, d.bluetooth)
      if (key != null && key !== d.last) { d.last = key; out(`h${d.id} ${key}`) }
      if (!request(d)) { drop(d, true); return }
    }
  }

  return {
    tick () {
      const t = now()
      if (t >= nextScan) { nextScan = t + RESCAN_MS; scan(t) }
      for (const d of [...devs.values()]) readReports(d)
      let mask = 0
      for (let i = 0; i < 4; i++) {
        // 沒插手把的槽位查一次很慢 → 每 2 秒才查
        if (!connected[i] && t < nextTry[i]) continue
        connected[i] = getState(i, state) === 0
        if (connected[i]) mask |= xinputMask(state)
        else nextTry[i] = t + RESCAN_MS
      }
      if (mask !== last) { last = mask; out(`x${mask}`) }
    },
    close () {
      for (const d of [...devs.values()]) drop(d, false)
      last = -1
      nextScan = 0
    }
  }
}

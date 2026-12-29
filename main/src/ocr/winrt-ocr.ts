/**
 * 直接呼叫 Windows 內建 OCR(WinRT `Windows.Media.Ocr`,經 koffi),不經過 PowerShell。
 * 2026-12-29:有使用者的電腦不准本程式啟動 PowerShell(`spawn EPERM`),或 PowerShell 本身壞掉;結果與 `win-ocr.ps1` 逐字相同
 * (比對:`scripts/ocr-native-check.mjs`,改這個檔一定要重跑)。
 *
 * WinRT 物件 = COM 指標:方法照介面順序放在函式表,前 6 格是 IInspectable,自己的方法從第 6 格起。
 * 下面的介面代號與格數取自系統中繼資料(PowerShell 5.1 `[型別].GetInterfaces()` 的 GUID 與 GetMethods 順序),是公開不變的介面。
 * 只在子行程用(`ocr-worker.ts`)。只能用可抹除的 TS 語法(比對腳本以 Node 直接匯入)。
 */
import { createRequire } from 'node:module'
import type { OcrOpened } from './ocr-serve'
import type { OcrLine, OcrWord } from './WinOcr'

type Ptr = unknown
const POLL_MS = 1

const IID = {
  ocrStatics: '5bffa85a-3384-3540-9940-699120d428a8',
  languageFactory: '9b0252ac-0c27-44f8-b792-9793fb66c63e',
  decoderStatics: '438ccb26-bcef-4e95-bad6-23a822e58d01',
  frameWithSoftwareBitmap: 'fe287c9a-420c-4963-87ad-691436e08383',
  softwareBitmap: '689e0708-7eef-483f-963f-da938818e073',
  randomAccessStream: '905a0fe1-bc53-11df-8c49-001e4fc686da',
  asyncInfo: '00000036-0000-0000-c000-000000000046',
  closable: '30d5a829-7fa4-4026-83bb-d75bae4ea99e'
} as const

function guid (s: string): Buffer {
  const b = Buffer.from(s.replace(/-/g, ''), 'hex')
  b.subarray(0, 4).reverse(); b.subarray(4, 6).reverse(); b.subarray(6, 8).reverse()
  return b
}

function bind (requireFrom: string) {
  const koffi = createRequire(requireFrom)('koffi') as typeof import('koffi')
  const combase = koffi.load('combase.dll')
  const roInitialize = combase.func('long __stdcall RoInitialize(int type)')
  const createString = combase.func('long __stdcall WindowsCreateString(const char16_t *s, uint32_t n, _Out_ void **h)')
  const deleteString = combase.func('long __stdcall WindowsDeleteString(void *h)')
  const rawBuffer = combase.func('const char16_t * __stdcall WindowsGetStringRawBuffer(void *h, void *len)')
  const activationFactory = combase.func('long __stdcall RoGetActivationFactory(void *cls, const uint8_t *iid, _Out_ void **f)')
  const memStream = koffi.load('shlwapi.dll').func('void * __stdcall SHCreateMemStream(const uint8_t *p, uint32_t n)')
  const rasOverStream = koffi.load('shcore.dll').func('long __stdcall CreateRandomAccessStreamOverStream(void *s, int opt, const uint8_t *iid, _Out_ void **out)')
  koffi.struct('PpzRect', { x: 'float', y: 'float', w: 'float', h: 'float' })
  const proto = {
    void: koffi.proto('long __stdcall PpzVoid(void *self)'),
    outPtr: koffi.proto('long __stdcall PpzOutPtr(void *self, _Out_ void **o)'),
    outInt: koffi.proto('long __stdcall PpzOutInt(void *self, _Out_ int32_t *o)'),
    outRect: koffi.proto('long __stdcall PpzOutRect(void *self, _Out_ PpzRect *o)'),
    ptrPtr: koffi.proto('long __stdcall PpzPtrPtr(void *self, void *a, _Out_ void **o)'),
    ptrBool: koffi.proto('long __stdcall PpzPtrBool(void *self, void *a, _Out_ uint8_t *o)'),
    iidPtr: koffi.proto('long __stdcall PpzIidPtr(void *self, const uint8_t *iid, _Out_ void **o)'),
    idxPtr: koffi.proto('long __stdcall PpzIdxPtr(void *self, uint32_t i, _Out_ void **o)')
  }
  const check = (hr: number, what: string): void => { if (hr < 0) throw new Error(`${what} 0x${(hr >>> 0).toString(16)}`) }
  const method = (o: Ptr, slot: number): Ptr => koffi.decode(koffi.decode(o as never, 'void *'), slot * 8, 'void *')
  const invoke = (o: Ptr, slot: number, kind: keyof typeof proto, ...args: unknown[]): number => koffi.call(method(o, slot) as never, proto[kind], o, ...args)
  /** 呼叫後取回最後一個輸出參數 */
  const get = (o: Ptr, slot: number, kind: Exclude<keyof typeof proto, 'void'>, ...args: unknown[]): any => {
    const out: unknown[] = [null]
    check(invoke(o, slot, kind, ...args, out), `${kind}#${slot}`)
    return out[0]
  }
  const release = (o: Ptr): void => { if (o) invoke(o, 2, 'void') }
  const withString = <T>(s: string, fn: (h: Ptr) => T): T => {
    const out: Ptr[] = [null]
    check(createString(s, s.length, out), 'WindowsCreateString')
    try { return fn(out[0]) } finally { deleteString(out[0]) }
  }
  return {
    init: () => { check(roInitialize(1), 'RoInitialize') },
    get,
    release,
    query: (o: Ptr, iid: string): Ptr => get(o, 0, 'iidPtr', guid(iid)),
    close: (o: Ptr): void => { invoke(o, 6, 'void') },
    withString,
    text: (h: Ptr): string => { if (!h) return ''; try { return rawBuffer(h, null) } finally { deleteString(h) } },
    factory: (cls: string, iid: string): Ptr => withString(cls, (h) => {
      const out: Ptr[] = [null]
      check(activationFactory(h, guid(iid), out), cls)
      return out[0]
    }),
    /** 內容會複製一份 → 回傳的串流與 `buf` 無關 */
    stream: (buf: Buffer, keep: <T>(o: T) => T): Ptr => {
      const s = keep(memStream(buf, buf.length))
      if (!s) throw new Error('SHCreateMemStream')
      const out: Ptr[] = [null]
      check(rasOverStream(s, 0, guid(IID.randomAccessStream), out), 'CreateRandomAccessStreamOverStream')
      return keep(out[0])
    }
  }
}

type Api = ReturnType<typeof bind>
/** koffi 的型別名稱整個行程只能註冊一次 */
let bound: Api | null = null
type Keep = <T>(o: T) => T

/** `keep(x)` 登記的物件在結束時(含出錯)反序釋放 */
function scope (api: Api): { keep: Keep, done: () => void } {
  const held: Ptr[] = []
  return { keep: (o) => { held.push(o); return o }, done: () => { while (held.length) api.release(held.pop()) } }
}

/** IVectorView:GetAt 6、Size 7 */
const items = (api: Api, view: Ptr, keep: Keep): Ptr[] =>
  Array.from({ length: api.get(view, 7, 'outInt') }, (_, i) => keep(api.get(view, 6, 'idxPtr', i)))

/** IAsyncOperation:GetResults 8;IAsyncInfo:Status 7(0 進行中、1 完成)、ErrorCode 8 */
async function finish (api: Api, op: Ptr, keep: Keep): Promise<Ptr> {
  keep(op)
  const info = keep(api.query(op, IID.asyncInfo))
  for (;;) {
    const s = api.get(info, 7, 'outInt')
    if (s === 1) return keep(api.get(op, 8, 'outPtr'))
    if (s !== 0) throw new Error(`Windows OCR 0x${(api.get(info, 8, 'outInt') >>> 0).toString(16)}`)
    await new Promise(resolve => setTimeout(resolve, POLL_MS))
  }
}

/** 同 win-ocr.ps1 的 `0.##` */
const num = (v: number): number => Number(v.toFixed(2))

async function recognize (api: Api, decoder: Ptr, engine: Ptr, image: Buffer, withWords: boolean): Promise<{ w: number, h: number, lines: OcrLine[] }> {
  const { keep, done } = scope(api)
  let closable: Ptr = null
  try {
    // IBitmapDecoderStatics.CreateAsync(stream) 14 → GetSoftwareBitmapAsync() 6 → IOcrEngine.RecognizeAsync 6
    const dec = await finish(api, api.get(decoder, 14, 'ptrPtr', api.stream(image, keep)), keep)
    const bmp = await finish(api, api.get(keep(api.query(dec, IID.frameWithSoftwareBitmap)), 6, 'outPtr'), keep)
    closable = keep(api.query(bmp, IID.closable))
    const result = await finish(api, api.get(engine, 6, 'ptrPtr', bmp), keep)
    const info = keep(api.query(bmp, IID.softwareBitmap))
    const lines: OcrLine[] = []
    // IOcrResult.Lines 6;IOcrLine:Words 6、Text 7;IOcrWord:BoundingRect 6、Text 7
    for (const line of items(api, keep(api.get(result, 6, 'outPtr')), keep)) {
      let x0 = Infinity; let y0 = Infinity; let x1 = 0; let y1 = 0
      const words: OcrWord[] = []
      const ws = items(api, keep(api.get(line, 6, 'outPtr')), keep)
      if (!ws.length) continue
      for (const w of ws) {
        const r = api.get(w, 6, 'outRect') as { x: number, y: number, w: number, h: number }
        x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h)
        if (withWords) words.push({ text: api.text(api.get(w, 7, 'outPtr')), x: num(r.x), y: num(r.y), w: num(r.w), h: num(r.h) })
      }
      lines.push({ text: api.text(api.get(line, 7, 'outPtr')), x: num(x0), y: num(y0), w: num(x1 - x0), h: num(y1 - y0), ...(withWords ? { words } : {}) })
    }
    return { w: api.get(info, 8, 'outInt'), h: api.get(info, 9, 'outInt'), lines }
  } finally {
    // 整張畫面放大後有幾十 MB:先關掉再釋放,不等系統回收
    if (closable) api.close(closable)
    done()
  }
}

export function openWinrtOcr (wanted: string, requireFrom: string = __filename): OcrOpened {
  const api = bound ??= bind(requireFrom)
  api.init()
  const { keep, done } = scope(api)
  try {
    // IOcrEngineStatics:MaxImageDimension 6、AvailableRecognizerLanguages 7、IsLanguageSupported 8、TryCreateFromLanguage 9;ILanguage.LanguageTag 6
    const ocr = keep(api.factory('Windows.Media.Ocr.OcrEngine', IID.ocrStatics))
    const languages = keep(api.factory('Windows.Globalization.Language', IID.languageFactory))
    const tagOf = (l: Ptr): string => api.text(api.get(l, 6, 'outPtr'))
    const langs = items(api, keep(api.get(ocr, 7, 'outPtr')), keep).map(tagOf)
    const create = (tag: string): Ptr => {
      const l = keep(api.withString(tag, h => api.get(languages, 6, 'ptrPtr', h)))
      return api.get(ocr, 8, 'ptrBool', l) ? api.get(ocr, 9, 'ptrPtr', l) : null
    }
    // 要英文而系統只裝別的英文地區 → 用那個;中文不退(同 win-ocr.ps1)
    const isEn = (t: string): boolean => /^en(-|$)/i.test(t)
    const alt = isEn(wanted) ? langs.find(isEn) : undefined
    const engine = create(wanted) ?? (alt ? create(alt) : null)
    const maxDim = api.get(ocr, 6, 'outInt') as number
    if (!engine) return { langs, maxDim, engine: null }
    const decoder = api.factory('Windows.Graphics.Imaging.BitmapDecoder', IID.decoderStatics)
    return {
      langs,
      maxDim,
      engine: { lang: tagOf(keep(api.get(engine, 7, 'outPtr'))), recognize: (image, words) => recognize(api, decoder, engine, image, words) }
    }
  } finally {
    done()
  }
}

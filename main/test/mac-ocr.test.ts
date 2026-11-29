// macOS OCR(mac-ocr.jxa + Vision)。
// - `MacOcr` 繼承 `WinOcr`,在 darwin 啟動 osascript(子程序用假的);`WinOcr` 在 darwin 仍是 unsupported-platform(同改版前)。
// - `macClientPhysBounds`:overlay 的 targetBounds(含標題列、point)→ client 實體像素。
// - mac-ocr.jxa 本身:以假的 ObjC 橋(`$` / `ObjC` / `Ref`)在 Node 跑同一份腳本,驗協定(就緒行、請求 / 回應、座標翻轉、排序、words:false、語言對應、不支援的語言、EOF 結束)。
// 不驗 Vision 的辨識品質。
import { readFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import path from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const spawnMock = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ spawn: spawnMock }))

import { WinOcr } from '../src/ocr/WinOcr'
import { MacOcr } from '../src/ocr/MacOcr'
import { macClientPhysBounds } from '../src/windowing/mac-bounds'

const here = path.dirname(fileURLToPath(import.meta.url))
const JXA = readFileSync(path.join(here, '../src/ocr/mac-ocr.jxa'), 'utf8')

describe('macClientPhysBounds', () => {
  const retina = { bounds: { x: 0, y: 0, width: 1512, height: 982 }, scaleFactor: 2 }
  it('視窗模式:扣標題列(point)再 × scaleFactor', () => {
    expect(macClientPhysBounds({ x: 100, y: 50, width: 1280, height: 748 }, 28, retina))
      .toEqual({ x: 200, y: 156, width: 2560, height: 1440 })
  })
  it('全螢幕(外框 = 整個螢幕)不扣標題列', () => {
    expect(macClientPhysBounds({ x: 0, y: 0, width: 1512, height: 982 }, 28, retina))
      .toEqual({ x: 0, y: 0, width: 3024, height: 1964 })
  })
  it('副螢幕(負座標、×1)', () => {
    const ext = { bounds: { x: -1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }
    expect(macClientPhysBounds({ x: -1800, y: 100, width: 1600, height: 928 }, 28, ext))
      .toEqual({ x: -1800, y: 128, width: 1600, height: 900 })
  })
})

// ---------------- WinOcr 在 darwin ----------------

class FakeProc extends EventEmitter {
  stdout = new PassThrough()
  stderr = new PassThrough()
  written: string[] = []
  stdin = new Writable({ write: (c, _e, cb) => { this.written.push(c.toString()); cb() } })
  kill = vi.fn(() => { setImmediate(() => this.emit('exit', null)); return true })
  reply (obj: unknown) { this.stdout.write(JSON.stringify(obj) + '\n') }
}

describe('WinOcr:darwin', () => {
  let platformDesc: PropertyDescriptor | undefined
  beforeAll(() => {
    platformDesc = Object.getOwnPropertyDescriptor(process, 'platform')
    Object.defineProperty(process, 'platform', { value: 'darwin' })
  })
  afterAll(() => { if (platformDesc) Object.defineProperty(process, 'platform', platformDesc) })
  beforeEach(() => { spawnMock.mockReset() })

  it('啟動 osascript 跑 mac 腳本,語言照樣走 EXILE_OCR_LANG;請求 / 回應協定與 Windows 相同', async () => {
    const proc = new FakeProc()
    spawnMock.mockImplementation(() => {
      setImmediate(() => proc.reply({ ready: true, lang: 'en-US', langs: ['en-US', 'zh-Hant'], maxDim: 16384 }))
      return proc
    })
    const ocr = new MacOcr('// jxa', { lang: 'en-US', log: () => {} })
    expect(await ocr.available()).toEqual({ ok: true, lang: 'en-US', langs: ['en-US', 'zh-Hant'] })
    const [cmd, args, opts] = spawnMock.mock.calls[0]
    expect(cmd).toBe('/usr/bin/osascript')
    expect(args).toEqual(['-l', 'JavaScript', '-e', '// jxa'])
    expect(opts.env.EXILE_OCR_LANG).toBe('en-US')
    const p = ocr.recognizeFile('/tmp/x.img', { words: false })
    await new Promise(r => setImmediate(r))
    expect(JSON.parse(proc.written[0])).toEqual({ id: '1', path: '/tmp/x.img', words: false })
    proc.reply({ id: '1', ms: 5, w: 10, h: 10, lines: [{ text: 'A', x: 0, y: 0, w: 1, h: 1 }] })
    expect(await p).toEqual({ ms: 5, w: 10, h: 10, lines: [{ text: 'A', x: 0, y: 0, w: 1, h: 1 }] })
    ocr.close()
  })

  it('WinOcr 在 darwin(改版前的行為)→ unsupported-platform,不 spawn', async () => {
    const ocr = new WinOcr('# ps', { log: () => {} })
    await expect(ocr.start()).rejects.toMatchObject({ kind: 'unsupported-platform' })
    expect(spawnMock).not.toHaveBeenCalled()
  })

  it('Vision 不支援的語言 → spawn-failed(不是 lang-missing:不顯示 Windows 語言包步驟),訊息原樣', async () => {
    const proc = new FakeProc()
    spawnMock.mockImplementation(() => {
      setImmediate(() => proc.reply({ error: 'lang-unsupported: no zh-Hant', lang: 'zh-Hant-TW', langs: ['en-US'] }))
      return proc
    })
    const ocr = new MacOcr('// jxa', { log: () => {} })
    const r = await ocr.available()
    expect(r).toMatchObject({ ok: false, error: 'spawn-failed', message: 'lang-unsupported: no zh-Hant' })
    ocr.close()
  })
})

// ---------------- mac-ocr.jxa(假的 ObjC 橋) ----------------

interface FakeObservation { text: string, box: { x: number, y: number, w: number, h: number } }

class ExitSignal extends Error { constructor (readonly code: number) { super(`exit ${code}`) } }

/** 包一個「ObjC 物件」:isNil() 固定 false,其他屬性照給 */
const obj = <T extends object>(o: T) => Object.assign({ isNil: () => false }, o)
const NIL = { isNil: () => true }

function runJxa (opts: {
  env?: Record<string, string>
  stdinChunks: Buffer[]
  observations?: FakeObservation[]
  image?: { w: number, h: number }
  supported?: string[] | null
  noVision?: boolean
}) {
  const out: string[] = []
  const requests: Array<{ languages: string[], correction: boolean, level: number }> = []
  const files: string[] = []
  const chunks = [...opts.stdinChunks]
  const env = opts.env ?? {}
  const img = opts.image ?? { w: 1000, h: 500 }

  const nsData = (buf: Buffer) => obj({ length: buf.length, buf })
  const mutable = () => {
    const d = obj({ length: 0, buf: Buffer.alloc(0), appendData (c: { buf: Buffer }) { d.buf = Buffer.concat([d.buf, c.buf]); d.length = d.buf.length } })
    return d
  }
  const rangeBox = (ob: FakeObservation, loc: number, len: number) => {
    const n = ob.text.length
    return { x: ob.box.x + ob.box.w * loc / n, y: ob.box.y, w: ob.box.w * len / n, h: ob.box.h }
  }
  const visBox = (b: { x: number, y: number, w: number, h: number }) => ({ origin: { x: b.x, y: b.y }, size: { width: b.w, height: b.h } })
  const nsArray = <T>(items: T[]) => obj({ count: items.length, objectAtIndex: (i: number) => items[i] })

  const VNRecognizeTextRequest = {
    alloc: {
      get init () {
        const r: any = obj({
          recognitionLevel: -1,
          usesLanguageCorrection: false,
          recognitionLanguages: null as unknown,
          results: NIL as unknown,
          supportedRecognitionLanguagesAndReturnError: () => opts.supported ? { js: opts.supported, isNil: () => false } : NIL
        })
        return r
      }
    },
    supportedRecognitionLanguagesForTextRecognitionLevelRevisionError: () => NIL
  }

  const $: any = (v: unknown) => ({ js: v, isNil: () => false })
  Object.assign($, {
    NSProcessInfo: { processInfo: { environment: { objectForKey: (k: string) => k in env ? { js: env[k], isNil: () => false } : NIL } } },
    NSFileHandle: {
      fileHandleWithStandardOutput: { writeData: (d: { js: string }) => { out.push(d.js) } },
      fileHandleWithStandardInput: { get availableData () { const c = chunks.shift(); return nsData(c ?? Buffer.alloc(0)) } }
    },
    NSUTF8StringEncoding: 4,
    NSMutableData: { get data () { return mutable() } },
    NSString: {
      alloc: {
        initWithDataEncoding: (d: { buf: Buffer }) => {
          const s = new TextDecoder('utf-8', { fatal: true })
          try { return { js: s.decode(d.buf), isNil: () => false } } catch { return NIL }
        }
      }
    },
    NSData: {
      dataWithContentsOfFile: (p: string) => { files.push(p); return p.endsWith('.missing') ? NIL : nsData(Buffer.from('img')) },
      alloc: { initWithBase64EncodedStringOptions: (s: string) => nsData(Buffer.from(s, 'base64')) }
    },
    NSBitmapImageRep: { imageRepWithData: () => obj({ pixelsWide: img.w, pixelsHigh: img.h }) },
    VNRecognizeTextRequest: opts.noVision ? undefined : VNRecognizeTextRequest,
    VNImageRequestHandler: {
      alloc: {
        initWithDataOptions: () => obj({
          performRequestsError: (reqs: { js: any[] }) => {
            const r = reqs.js[0]
            requests.push({ languages: r.recognitionLanguages.js, correction: r.usesLanguageCorrection, level: r.recognitionLevel })
            r.results = nsArray((opts.observations ?? []).map(ob => obj({
              boundingBox: visBox(ob.box),
              topCandidates: () => nsArray([obj({
                string: { js: ob.text },
                boundingBoxForRangeError: (range: { loc: number, len: number }) => obj({ boundingBox: visBox(rangeBox(ob, range.loc, range.len)) })
              })])
            })))
            return true
          }
        })
      }
    },
    NSMakeRange: (loc: number, len: number) => ({ loc, len }),
    exit: (code: number) => { throw new ExitSignal(code) }
  })
  // 「NSString」等字串型別:`$(s).dataUsingEncoding()` → 給 writeData 的 { js }
  const wrapString = (v: unknown) => {
    const w: any = { js: v, isNil: () => false, dataUsingEncoding: () => ({ js: v }) }
    return w
  }
  const $fn: any = (v: unknown) => typeof v === 'string' ? wrapString(v) : ({ js: v, isNil: () => false })
  Object.assign($fn, $)
  const ObjC = {
    import: () => {},
    unwrap: (v: any) => v?.js ?? v,
    deepUnwrap: (v: any) => v?.js ?? v
  }
  const Ref = () => []
  let exitCode: number | null = null
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function('ObjC', '$', 'Ref', JXA)(ObjC, $fn, Ref)
  } catch (e) {
    if (!(e instanceof ExitSignal)) throw e
    exitCode = e.code
  }
  return { out: out.join('').split('\n').filter(Boolean).map(l => JSON.parse(l)), raw: out.join(''), requests, files, exitCode }
}

const line = (o: unknown) => Buffer.from(JSON.stringify(o) + '\n')

describe('mac-ocr.jxa(協定)', () => {
  it('就緒行 → 請求(path)→ 回應:座標翻成左上原點像素、依 y 排序、words 由子字串框推出;EOF exit 0', () => {
    const r = runJxa({
      env: { EXILE_OCR_LANG: 'zh-Hant-TW' },
      supported: ['en-US', 'zh-Hans', 'zh-Hant'],
      // Vision:左下原點、0–1;下面那行先給(驗排序)
      observations: [
        { text: '+86 護甲值', box: { x: 0.1, y: 0.1, w: 0.5, h: 0.1 } },
        { text: 'Top line', box: { x: 0.2, y: 0.8, w: 0.4, h: 0.1 } }
      ],
      stdinChunks: [line({ id: '7', path: '/tmp/a.img' })]
    })
    expect(r.exitCode).toBe(0)
    expect(r.out[0]).toEqual({ ready: true, lang: 'zh-Hant-TW', langs: ['en-US', 'zh-Hans', 'zh-Hant'], maxDim: 16384 })
    expect(r.requests[0]).toEqual({ languages: ['zh-Hant', 'en-US'], correction: true, level: 0 })
    expect(r.files).toEqual(['/tmp/a.img'])
    const resp = r.out[1]
    expect(resp).toMatchObject({ id: '7', w: 1000, h: 500 })
    expect(typeof resp.ms).toBe('number')
    expect(resp.lines.map((l: any) => l.text)).toEqual(['Top line', '+86 護甲值'])
    expect(resp.lines[0]).toMatchObject({ x: 200, y: 50, w: 400, h: 50 })
    expect(resp.lines[1]).toMatchObject({ x: 100, y: 400, w: 500, h: 50 })
    expect(resp.lines[0].words.map((w: any) => w.text)).toEqual(['Top', 'line'])
    expect(resp.lines[0].words[0]).toMatchObject({ x: 200, y: 50, h: 50 })
    expect(resp.lines[1].words.map((w: any) => w.text)).toEqual(['+86', '護甲值'])
    // 輸出只有 ASCII(非 ASCII 以 \uXXXX 跳脫,同 win-ocr.ps1)
    expect(/^[\x00-\x7f]*$/.test(r.raw)).toBe(true)
  })

  it('words:false 不帶 words;base64 影像也收;多位元組字元被 chunk 切斷照樣解得出', () => {
    const req = line({ id: '1', image: Buffer.from('x').toString('base64'), words: false })
    const zh = line({ id: '2', path: '/tmp/繁中.img', words: false })
    const r = runJxa({
      env: { EXILE_OCR_LANG: 'en-US' },
      supported: ['en-US'],
      observations: [{ text: 'Life', box: { x: 0, y: 0, w: 1, h: 1 } }],
      stdinChunks: [req.subarray(0, 5), req.subarray(5), zh.subarray(0, 24), zh.subarray(24)]
    })
    expect(r.requests[0].languages).toEqual(['en-US'])
    expect(r.out[1]).toMatchObject({ id: '1', lines: [{ text: 'Life', x: 0, y: 0, w: 1000, h: 500 }] })
    expect(r.out[1].lines[0].words).toBeUndefined()
    expect(r.files).toEqual(['/tmp/繁中.img'])
    expect(r.out[2]).toMatchObject({ id: '2' })
  })

  it('讀不到檔 / 壞請求 → 該 id 回 error,行程繼續', () => {
    const r = runJxa({
      supported: null,
      stdinChunks: [line({ id: '1', path: '/tmp/a.missing' }), Buffer.from('not json\n'), line({ id: '3' })]
    })
    expect(r.out[0].ready).toBe(true)
    expect(r.out[1]).toEqual({ id: '1', error: 'could not read image' })
    expect(r.out[2].error).toBeTruthy()
    expect(r.out[3]).toEqual({ id: '3', error: 'request has neither image nor path' })
    expect(r.exitCode).toBe(0)
  })

  it('Vision 不支援主要語言 → lang-unsupported 後 exit 3;次要語言(en-US)不支援只拿掉', () => {
    const bad = runJxa({ env: { EXILE_OCR_LANG: 'zh-Hant-TW' }, supported: ['en-US', 'fr-FR'], stdinChunks: [] })
    expect(bad.exitCode).toBe(3)
    expect(bad.out[0].error).toMatch(/^lang-unsupported: /)
    expect(bad.out[0].langs).toEqual(['en-US', 'fr-FR'])

    const ok = runJxa({ env: { EXILE_OCR_LANG: 'zh-Hant-TW' }, supported: ['zh-Hant'], stdinChunks: [line({ id: '1', path: '/a' })] })
    expect(ok.requests[0].languages).toEqual(['zh-Hant'])
  })

  it('沒有 Vision 文字辨識(macOS < 10.15)→ unsupported-os,exit 3', () => {
    const r = runJxa({ noVision: true, stdinChunks: [] })
    expect(r.exitCode).toBe(3)
    expect(r.out[0].error).toMatch(/^unsupported-os/)
  })

  it('EXILE_OCR_LANG_CORRECTION=0 關掉語言校正', () => {
    const r = runJxa({ env: { EXILE_OCR_LANG_CORRECTION: '0' }, supported: null, stdinChunks: [line({ id: '1', path: '/a' })] })
    expect(r.requests[0].correction).toBe(false)
  })
})


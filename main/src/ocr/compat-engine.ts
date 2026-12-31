/**
 * 沒有 AVX2 的 CPU(約 2013 年以前)用的辨識引擎。
 *
 * 安裝檔裡的引擎(`exile-ocr.node`)一載入就需要 AVX2 / BMI2,舊 CPU 只會看到「DLL 初始化失敗」(issue #286)。
 * 這種電腦第一次要辨識時,下載微軟官方 ONNX Runtime 版(會依 CPU 選指令)到 `userData/ocr-compat/<版本>/`;其他電腦完全不碰。
 * 檔案清單與雜湊在 `native/ocr/compat.json`(`scripts/build-ocr-compat.mjs` 產生、隨程式出貨);雜湊不符一律不用。
 */
import { createHash } from 'node:crypto'
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { brotliDecompress } from 'node:zlib'
import type { OcrStartReason } from './WinOcr'

const unbrotli = promisify(brotliDecompress)

export interface CompatManifest { id: string, base: string, files: Array<{ name: string, size: number, sha256: string }> }
/** 引擎還不能用;`reason` 給設定頁說明 */
export class CompatNotReady extends Error {
  constructor (readonly reason: Extract<OcrStartReason, 'compat-download' | 'compat-failed'>, message: string) { super(message) }
}

/** VC++ 執行階段:沿用安裝檔附的(舊 CPU 也能用) */
const CRT = ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll', 'msvcp140_1.dll']
/** 剛失敗過這段時間內只回報失敗,不重新下載 */
export const COMPAT_RETRY_MS = 10_000

export interface CompatEngineDeps {
  manifest: CompatManifest
  /** `userData/ocr-compat` */
  root: string
  /** 安裝檔的 `ocr` 資料夾(拿 VC++ 執行階段) */
  bundled: string
  fetch: (url: string) => Promise<Buffer>
  /** 可以用了 → 馬上再試一次辨識 */
  onReady: () => void
  log?: (m: string) => void
}

export class CompatEngine {
  readonly dir: string
  private state: 'idle' | 'busy' | 'ready' = 'idle'
  private failure: { at: number, message: string } | null = null
  private job: Promise<void> | null = null

  constructor (private readonly d: CompatEngineDeps) {
    this.dir = path.join(d.root, d.manifest.id)
  }

  /** 可用 → 資料夾;還不能用 → 開始準備並丟 `CompatNotReady` */
  require (): string {
    if (this.state === 'ready') return this.dir
    if (this.failure && Date.now() - this.failure.at < COMPAT_RETRY_MS) throw new CompatNotReady('compat-failed', this.failure.message)
    void this.prepare()
    throw new CompatNotReady('compat-download', '正在準備舊 CPU 用的辨識引擎')
  }

  /** 之前下載過 → 開程式時先核對好,不必等到第一次辨識 */
  resume (): void { if (existsSync(this.dir)) void this.prepare() }

  prepare (): Promise<void> {
    if (this.job) return this.job
    this.state = 'busy'
    this.failure = null
    return this.job = this.run().then(() => {
      this.state = 'ready'
      this.job = null
      this.d.onReady()
    }, (e: Error) => {
      this.state = 'idle'
      this.job = null
      this.failure = { at: Date.now(), message: e.message }
      this.log(`[ocr-compat] 失敗:${e.message}`)
    })
  }

  private log (m: string): void { (this.d.log ?? console.log)(m) }

  private async run (): Promise<void> {
    const { manifest, bundled } = this.d
    await fsp.mkdir(this.dir, { recursive: true })
    for (const f of manifest.files) {
      const file = path.join(this.dir, f.name)
      if (matches(await fsp.readFile(file).catch(() => null), f)) continue
      const url = `${manifest.base}/${f.name}.br`
      this.log(`[ocr-compat] 這顆 CPU 沒有 AVX2,下載 ${url}`)
      const data = await unbrotli(await this.d.fetch(url), { maxOutputLength: f.size + 1 })
      if (!matches(data, f)) throw new Error(`${f.name} 的內容與預期不同`)
      const tmp = `${file}.${process.pid}.tmp`
      await fsp.writeFile(tmp, data)
      await fsp.rename(tmp, file)
    }
    for (const name of CRT) {
      const [from, to] = [path.join(bundled, name), path.join(this.dir, name)]
      const size = async (f: string): Promise<number> => (await fsp.stat(f)).size
      // 已經有就不動:另一個程式正在用時蓋不過去
      if (await size(from) !== await size(to).catch(() => -1)) await fsp.copyFile(from, to)
    }
    this.log(`[ocr-compat] 可以使用(${manifest.id})`)
  }
}

function matches (data: Buffer | null, f: { size: number, sha256: string }): boolean {
  return data != null && data.length === f.size && createHash('sha256').update(data).digest('hex') === f.sha256
}

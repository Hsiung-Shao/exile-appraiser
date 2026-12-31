// 沒有 AVX2 的舊 CPU 用的辨識引擎(說明見 main/src/ocr/compat-engine.ts;issue #286)。
// 用法:node scripts/build-ocr-compat.mjs → native/ocr/target/compat-dist/*.br(要上傳的檔)+ native/ocr/compat.json(隨程式出貨的清單)。
// 只有改了 native/ocr 的程式或相依版本才要重跑:先把 ID 加一,重跑後把 *.br 上傳到同名的 Release(見 docs/release-flow.md)。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants } from 'node:zlib'

const ID = 'ocr-compat-1'
// 版本要與 Cargo.lock 的 ort 對應的 ONNX Runtime 相同(ort 2.0.0-rc.15 = 1.31)
const ORT = {
  dir: 'onnxruntime-win-x64-1.31.1',
  url: 'https://github.com/microsoft/onnxruntime/releases/download/v1.31.1/onnxruntime-win-x64-1.31.1.zip',
  sha256: '5869e26bb25314375f2d5ef1877e3ea06b1543d6c710e6e4a1ec2f7177ab4b2c'
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const crate = path.join(root, 'native/ocr')
const target = path.join(crate, 'target/compat')
const dist = path.join(crate, 'target/compat-dist')
const sha = b => createHash('sha256').update(b).digest('hex')

/** 引擎原始碼的雜湊:改了程式卻忘了重建時,測試會擋(行尾不算) */
export const sourceHash = () => sha(['src/lib.rs', 'Cargo.toml', 'Cargo.lock'].map(f => readFileSync(path.join(crate, f), 'utf8').replace(/\r\n/g, '\n')).join('\0'))

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(target, { recursive: true })
  rmSync(dist, { recursive: true, force: true })
  mkdirSync(dist, { recursive: true })
  const zip = path.join(target, 'onnxruntime.zip')
  let data
  try { data = readFileSync(zip) } catch {} // 還沒下載過
  if (!data || sha(data) !== ORT.sha256) {
    console.log(`[build-ocr-compat] 下載 ${ORT.url}`)
    const r = await fetch(ORT.url)
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    data = Buffer.from(await r.arrayBuffer())
    if (sha(data) !== ORT.sha256) throw new Error('ONNX Runtime 的 sha256 不符')
    writeFileSync(zip, data)
  }
  // Windows 內建的 bsdtar 看得懂 zip
  const tar = path.join(process.env.SystemRoot, 'System32/tar.exe')
  const inner = ['lib/onnxruntime.dll', 'LICENSE', 'ThirdPartyNotices.txt'].map(f => `${ORT.dir}/${f}`)
  execFileSync(tar, ['-xf', zip, '-C', target, ...inner])
  execFileSync('cargo', ['build', '--release', '--locked', '--no-default-features', '--features', 'compat', '--target-dir', target], { cwd: crate, stdio: 'inherit' })

  const from = f => readFileSync(path.join(target, ORT.dir, f))
  const files = [
    ['exile-ocr.node', readFileSync(path.join(target, 'release/exile_ocr.dll'))],
    ['onnxruntime.dll', from('lib/onnxruntime.dll')],
    ['onnxruntime-LICENSES.txt', Buffer.concat([from('LICENSE'), Buffer.from('\n\n'), from('ThirdPartyNotices.txt')])]
  ].map(([name, b]) => {
    const br = brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } })
    writeFileSync(path.join(dist, `${name}.br`), br)
    console.log(`[build-ocr-compat] ${name} ${b.length} → ${br.length}`)
    return { name, size: b.length, sha256: sha(b) }
  })
  const manifest = { id: ID, base: `https://github.com/Hsiung-Shao/exile-appraiser/releases/download/${ID}`, source: sourceHash(), files }
  writeFileSync(path.join(crate, 'compat.json'), JSON.stringify(manifest, null, 2) + '\n')
}

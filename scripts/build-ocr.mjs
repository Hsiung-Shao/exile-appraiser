// 內建辨識模組:下載模型(核對 sha256)→ 編譯 Rust(native/ocr)→ 放到 main/dist/ocr/(打包時整個資料夾放進 resources/ocr)。
// 用法:node scripts/build-ocr.mjs(Windows 需要 Rust 1.95 與 Visual Studio C++ 工具;Linux 需要 Rust 1.95 與 clang)。npm run package 會先跑這支。
// Linux 版的 ONNX Runtime 用微軟官方的動態函式庫:編進模組的那份需要較新的 glibc 與 AVX2。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const linux = process.platform === 'linux'
if (process.platform !== 'win32' && !linux) {
  console.log('[build-ocr] 只有 Windows / Linux 需要,略過')
  process.exit(0)
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const crate = path.join(root, 'native/ocr')
const models = path.join(crate, 'models')
const out = path.join(root, 'main/dist/ocr')
const { files } = JSON.parse(readFileSync(path.join(crate, 'models.json'), 'utf8'))
// 版本要與 Cargo.lock 的 ort 對應的 ONNX Runtime 相同(同 build-ocr-compat.mjs)
const ORT = 'onnxruntime-linux-x64-1.31.1'
const ORT_SHA256 = 'c849e36a1ef3e22d4ff217b9d1ce4a3cf5b9467b975610913ae959ad5b16bdc9'
const sha = b => createHash('sha256').update(b).digest('hex')

/** 下載到 `p`(已有且 sha256 相同就不再下載) */
async function download (url, p, sha256) {
  if (existsSync(p) && sha(readFileSync(p)) === sha256) return
  console.log(`[build-ocr] 下載 ${url}`)
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}:HTTP ${r.status}`)
  const b = Buffer.from(await r.arrayBuffer())
  if (sha(b) !== sha256) throw new Error(`${path.basename(p)} 的 sha256 不符`)
  writeFileSync(p, b)
}

mkdirSync(models, { recursive: true })
mkdirSync(out, { recursive: true })
for (const f of files) {
  const p = path.join(models, f.name)
  await download(f.url, p, f.sha256)
  copyFileSync(p, path.join(out, f.name))
}

execFileSync('cargo', ['build', '--release', '--locked', ...(linux ? ['--no-default-features', '--features', 'compat'] : [])], { cwd: crate, stdio: 'inherit' })
copyFileSync(path.join(crate, 'target/release', linux ? 'libexile_ocr.so' : 'exile_ocr.dll'), path.join(out, 'exile-ocr.node'))

if (linux) {
  const target = path.join(crate, 'target')
  const tgz = path.join(target, `${ORT}.tgz`)
  await download(`https://github.com/microsoft/onnxruntime/releases/download/v1.31.1/${ORT}.tgz`, tgz, ORT_SHA256)
  execFileSync('tar', ['-xzf', tgz, '-C', target])
  copyFileSync(path.join(target, ORT, 'lib/libonnxruntime.so.1.31.1'), path.join(out, 'libonnxruntime.so'))
  writeFileSync(path.join(out, 'onnxruntime-LICENSES.txt'), ['LICENSE', 'ThirdPartyNotices.txt'].map(f => readFileSync(path.join(target, ORT, f), 'utf8')).join('\n\n'))
} else {
  // 沒裝 VC++ 執行階段的電腦也要能載入 → 附微軟允許隨附的四個檔
  const vswhere = path.join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio/Installer/vswhere.exe')
  const vs = execFileSync(vswhere, ['-latest', '-products', '*', '-find', 'VC\\Redist\\MSVC\\*\\x64\\Microsoft.VC*.CRT\\msvcp140.dll'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
  if (!vs.length) throw new Error('找不到 VC++ 執行階段(Visual Studio 的 C++ 可轉散發元件)')
  const crt = path.dirname(vs.at(-1))
  for (const f of ['msvcp140.dll', 'msvcp140_1.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']) copyFileSync(path.join(crt, f), path.join(out, f))
}
// 編進去的 Rust 套件的授權全文(MIT / BSD 等要求隨副本附上)
const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', linux ? 'x86_64-unknown-linux-gnu' : 'x86_64-pc-windows-msvc'], { cwd: crate, encoding: 'utf8', maxBuffer: 1 << 28 }))
const used = new Set(meta.resolve.nodes.map(n => n.id))
const texts = meta.packages.filter(p => used.has(p.id) && p.source).sort((a, b) => a.name.localeCompare(b.name)).map(p => {
  const dir = path.dirname(p.manifest_path)
  const found = readdirSync(dir, { withFileTypes: true }).filter(f => f.isFile() && /^(licen[cs]e|copying|notice)/i.test(f.name))
  return `===== ${p.name} ${p.version} (${p.license ?? '見下文'}) ${p.repository ?? ''}\n` + found.map(f => readFileSync(path.join(dir, f.name), 'utf8').trim()).join('\n\n')
})
writeFileSync(path.join(out, 'THIRD-PARTY-LICENSES.txt'), texts.join('\n\n') + '\n')
console.log(`[build-ocr] 完成:${readdirSync(out).join('、')}`)

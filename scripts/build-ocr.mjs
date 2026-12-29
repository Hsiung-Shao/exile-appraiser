// 內建辨識模組:下載模型(核對 sha256)→ 編譯 Rust(native/ocr)→ 放到 main/dist/ocr/(打包時整個資料夾放進 resources/ocr)。
// 用法:node scripts/build-ocr.mjs(只在 Windows;需要 Rust 1.95 與 Visual Studio C++ 工具)。npm run package 會先跑這支。
// 沒跑過也能開發:程式會改用 Windows OCR。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'win32') {
  console.log('[build-ocr] 只有 Windows 需要,略過')
  process.exit(0)
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const crate = path.join(root, 'native/ocr')
const models = path.join(crate, 'models')
const out = path.join(root, 'main/dist/ocr')
const { files } = JSON.parse(readFileSync(path.join(crate, 'models.json'), 'utf8'))
const sha = b => createHash('sha256').update(b).digest('hex')

mkdirSync(models, { recursive: true })
mkdirSync(out, { recursive: true })
for (const f of files) {
  const p = path.join(models, f.name)
  if (!existsSync(p) || sha(readFileSync(p)) !== f.sha256) {
    console.log(`[build-ocr] 下載 ${f.url}`)
    const r = await fetch(f.url)
    if (!r.ok) throw new Error(`${f.name}:HTTP ${r.status}`)
    const b = Buffer.from(await r.arrayBuffer())
    if (sha(b) !== f.sha256) throw new Error(`${f.name} 的 sha256 與 models.json 不同`)
    writeFileSync(p, b)
  }
  copyFileSync(p, path.join(out, f.name))
}

execFileSync('cargo', ['build', '--release', '--locked'], { cwd: crate, stdio: 'inherit' })
copyFileSync(path.join(crate, 'target/release/exile_ocr.dll'), path.join(out, 'exile-ocr.node'))

// 沒裝 VC++ 執行階段的電腦也要能載入 → 附微軟允許隨附的四個檔
const vswhere = path.join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio/Installer/vswhere.exe')
const vs = execFileSync(vswhere, ['-latest', '-products', '*', '-find', 'VC\\Redist\\MSVC\\*\\x64\\Microsoft.VC*.CRT\\msvcp140.dll'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
if (!vs.length) throw new Error('找不到 VC++ 執行階段(Visual Studio 的 C++ 可轉散發元件)')
const crt = path.dirname(vs.at(-1))
for (const f of ['msvcp140.dll', 'msvcp140_1.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']) copyFileSync(path.join(crt, f), path.join(out, f))
// 編進去的 Rust 套件的授權全文(MIT / BSD 等要求隨副本附上)
const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-pc-windows-msvc'], { cwd: crate, encoding: 'utf8', maxBuffer: 1 << 28 }))
const used = new Set(meta.resolve.nodes.map(n => n.id))
const texts = meta.packages.filter(p => used.has(p.id) && p.source).sort((a, b) => a.name.localeCompare(b.name)).map(p => {
  const dir = path.dirname(p.manifest_path)
  const found = readdirSync(dir, { withFileTypes: true }).filter(f => f.isFile() && /^(licen[cs]e|copying|notice)/i.test(f.name))
  return `===== ${p.name} ${p.version} (${p.license ?? '見下文'}) ${p.repository ?? ''}\n` + found.map(f => readFileSync(path.join(dir, f.name), 'utf8').trim()).join('\n\n')
})
writeFileSync(path.join(out, 'THIRD-PARTY-LICENSES.txt'), texts.join('\n\n') + '\n')
console.log(`[build-ocr] 完成:${readdirSync(out).join('、')}`)

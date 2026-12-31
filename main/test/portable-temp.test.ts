// 可攜版:每次解壓到自己的暫存目錄(執行中再點一次 exe 不會刪到正在用的檔案)、清掉關機留下的、重新啟動走可攜 exe 本體。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { STALE_AFTER_MS, stalePortableDirs } from '../src/portable-temp'

const T = 'C:\\Users\\u\\AppData\\Local\\Temp'
const base = {
  env: { PORTABLE_EXECUTABLE_FILE: 'C:\\Tools\\ExileAppraiser-0.8.6-portable.exe' },
  execPath: `${T}\\nsA1.tmp\\app\\ExileAppraiser.exe`,
  tempDir: T,
  now: 10 * STALE_AFTER_MS,
  list: () => ['nsA1.tmp', 'nsB2.tmp', 'nsC3.tmp', 'nsD4.tmp', 'other', 'ns.txt'],
  exists: (p: string) => !p.includes('nsC3'),
  mtimeMs: (p: string) => (p.includes('nsD4') ? 10 * STALE_AFTER_MS - 1000 : 0)
}

describe('stalePortableDirs', () => {
  it('只列舊的、裡面是本程式的;不含自己、別的安裝程式、剛建立的', () => {
    expect(stalePortableDirs(base)).toEqual([`${T}\\nsB2.tmp`])
  })
  it('不是可攜版就不做', () => {
    expect(stalePortableDirs({ ...base, env: {} })).toEqual([])
  })
})

it('打包設定與重新啟動接線', () => {
  const root = path.resolve(__dirname, '..')
  expect(readFileSync(path.join(root, 'electron-builder.yml'), 'utf8')).toMatch(/^ {2}unpackDirName: true/m)
  expect(readFileSync(path.join(root, 'src/main.ts'), 'utf8')).toMatch(/appFile = process\.env\.PORTABLE_EXECUTABLE_FILE \?\? process\.env\.APPIMAGE[\s\S]*app\.relaunch\(\{ args, \.\.\.\(appFile \? \{ execPath: appFile \}/)
})

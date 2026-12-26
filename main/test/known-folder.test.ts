import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { knownFolder } from '../src/known-folder'

describe('knownFolder', () => {
  it('讀得到 → 原樣', () => {
    expect(knownFolder('documents', () => 'E:\\Docs', 'C:\\Users\\u')).toBe('E:\\Docs')
  })
  it('讀不到 → 使用者資料夾底下的預設位置,不丟例外', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fail = (n: string) => { throw new Error(`Failed to get '${n}' path`) }
    expect(knownFolder('documents', fail, 'home')).toBe(path.join('home', 'Documents'))
    expect(knownFolder('desktop', fail, 'home')).toBe(path.join('home', 'Desktop'))
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })
})

describe('啟動流程守門', () => {
  const dir = new URL('../src/', import.meta.url)
  const read = (f: string) => readFileSync(new URL(f.replace(/\\/g, '/'), dir), 'utf8')
  it("main 不直接呼叫 app.getPath('documents' | 'desktop')", () => {
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter(f => f.endsWith('.ts') && !f.endsWith('known-folder.ts'))
    expect(files.length).toBeGreaterThan(20)
    expect(files.filter(f => /getPath\(\s*['"](documents|desktop)['"]/.test(read(f)))).toEqual([])
  })
  it('過濾器同步用到時才讀「文件」(啟動時不讀)', () => {
    expect(read('main.ts')).toContain("documentsDir: () => systemFolder('documents')")
  })
  it('啟動流程出錯會說明並結束,不留下沒反應的系統匣圖示', () => {
    expect(read('main.ts')).toMatch(/\}\)\.catch\(async \(e: unknown\) => \{[\s\S]*?\[main\] 啟動失敗[\s\S]*?showMessageBox[\s\S]*?app\.quit\(\)/)
  })
})

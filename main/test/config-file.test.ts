// 設定檔防呆(main/src/config-file.ts):用真的檔案系統(暫存資料夾)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfigFile, writeFileAtomic } from '../src/config-file'

let dir: string
let file: string
const read = (name: string) => fs.readFileSync(path.join(dir, name), 'utf8')
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ea-config-'))
  file = path.join(dir, 'config.json')
})
afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('ConfigFile 啟動檢查', () => {
  it('完好 → 內容不動,另存備份', () => {
    fs.writeFileSync(file, '{"game":"poe2"}')
    expect(new ConfigFile(file).openSync()).toBe('ok')
    expect(read('config.json')).toBe('{"game":"poe2"}')
    expect(read('config.json.bak')).toBe('{"game":"poe2"}')
  })

  it.each([
    ['寫到一半', '{"game":"poe2","hot'],
    ['空檔', ''],
    ['斷電後全是 0', '\0\0\0\0'],
    ['不是物件', '[]']
  ])('壞掉(%s)→ 從備份還原,壞檔留著,備份不被壞檔蓋掉', (_n, bad) => {
    fs.writeFileSync(file, bad)
    fs.writeFileSync(`${file}.bak`, '{"game":"poe1"}')
    const c = new ConfigFile(file)
    expect(c.openSync()).toBe('restored')
    expect(c.readSync()).toBe('{"game":"poe1"}')
    expect(read('config.json')).toBe('{"game":"poe1"}')
    expect(read('config.json.bak')).toBe('{"game":"poe1"}')
    expect(read('config.broken.json')).toBe(bad)
  })

  it('壞掉又沒有備份 → 當成沒有設定,壞檔留著', () => {
    fs.writeFileSync(file, '{')
    const c = new ConfigFile(file)
    expect(c.openSync()).toBe('broken')
    expect(c.readSync()).toBeNull()
    expect(read('config.broken.json')).toBe('{')
  })

  it('使用者自己刪掉設定檔要重設 → 不從備份救回來', () => {
    fs.writeFileSync(`${file}.bak`, '{"game":"poe1"}')
    const c = new ConfigFile(file)
    expect(c.openSync()).toBe('missing')
    expect(c.readSync()).toBeNull()
  })
})

describe('ConfigFile 讀寫', () => {
  /** 讓 config.json 暫時讀不到(防毒軟體鎖住) */
  const lockReads = () => {
    const orig = fs.readFileSync
    vi.spyOn(fs, 'readFileSync').mockImplementation(((p: fs.PathOrFileDescriptor, o?: unknown) => {
      if (p === file) throw Object.assign(new Error('locked'), { code: 'EBUSY' })
      return orig(p, o as BufferEncoding)
    }) as typeof fs.readFileSync)
  }

  it('暫時讀不到 → 沿用最後一次好的內容,不是 null(null = 用預設值再蓋掉使用者設定)', () => {
    fs.writeFileSync(file, '{"theme":"slate"}')
    const c = new ConfigFile(file)
    c.openSync()
    lockReads()
    expect(c.readSync()).toBe('{"theme":"slate"}')
  })

  it('讀不到時改 game → 其他設定還在', () => {
    fs.writeFileSync(file, '{"theme":"slate","game":"poe1"}')
    const c = new ConfigFile(file)
    c.openSync()
    lockReads()
    expect(c.setFieldSync('game', 'poe2')).toBe(true)
    vi.restoreAllMocks()
    expect(JSON.parse(read('config.json'))).toEqual({ theme: 'slate', game: 'poe2' })
  })

  it('setFieldSync:值相同不寫檔;沒有設定檔就只寫這一欄', () => {
    const c = new ConfigFile(file)
    expect(c.setFieldSync('game', 'poe2')).toBe(true)
    expect(read('config.json')).toBe('{\n  "game": "poe2"\n}')
    expect(c.setFieldSync('game', 'poe2')).toBe(false)
  })

  it('啟動時讀不到、又沒有備份 → 這次執行不存檔(畫面上是預設值,不可以蓋掉真的設定)', async () => {
    fs.mkdirSync(file) // 讀取會失敗但不是「不存在」
    const c = new ConfigFile(file)
    expect(c.openSync()).toBe('unreadable')
    fs.rmdirSync(file)
    fs.writeFileSync(file, '{"real":1}')
    await expect(c.save('{"default":1}')).rejects.toThrow(/不蓋掉/)
    expect(read('config.json')).toBe('{"real":1}')
  })

  it('啟動時讀不到、renderer 載入時已經讀得到 → 照常存檔', async () => {
    fs.mkdirSync(file)
    const c = new ConfigFile(file)
    c.openSync()
    fs.rmdirSync(file)
    fs.writeFileSync(file, '{"real":1}')
    expect(c.load()).toBe('{"real":1}')
    await c.save('{"real":2}')
    expect(read('config.json')).toBe('{"real":2}')
  })

  it('啟動時讀不到、renderer 拿到的是空的 → 之後讀得到也不准蓋掉', async () => {
    fs.mkdirSync(file)
    const c = new ConfigFile(file)
    c.openSync()
    expect(c.load()).toBeNull()
    fs.rmdirSync(file)
    fs.writeFileSync(file, '{"real":1}')
    c.load() // 例如瀏覽器預覽另外載入一次
    await expect(c.save('{"default":1}')).rejects.toThrow(/不蓋掉/)
    expect(read('config.json')).toBe('{"real":1}')
  })

  it('啟動時讀不到、先用備份 → 存檔前把磁碟上較新的那份另存 config.previous.json', async () => {
    fs.writeFileSync(`${file}.bak`, '{"theme":"old"}')
    fs.mkdirSync(file)
    const c = new ConfigFile(file)
    c.openSync()
    expect(c.load()).toBe('{"theme":"old"}')
    fs.rmdirSync(file)
    fs.writeFileSync(file, '{"theme":"new"}')
    await c.save('{"theme":"old","x":1}')
    expect(read('config.previous.json')).toBe('{"theme":"new"}')
    expect(read('config.json')).toBe('{"theme":"old","x":1}')
  })

  it('換遊戲同步寫檔:改名被短暫鎖住會再試;讀不到又沒有內容 → 丟錯誤、不寫入', () => {
    fs.writeFileSync(file, '{"game":"poe1"}')
    const c = new ConfigFile(file)
    c.openSync()
    const orig = fs.renameSync
    let n = 0
    vi.spyOn(fs, 'renameSync').mockImplementation((a, b) => {
      if (n++ < 2) throw Object.assign(new Error('locked'), { code: 'EPERM' })
      orig(a, b)
    })
    expect(c.setFieldSync('game', 'poe2')).toBe(true)
    expect(JSON.parse(read('config.json'))).toEqual({ game: 'poe2' })
    vi.restoreAllMocks()
    fs.rmSync(file); fs.rmSync(`${file}.bak`)
    fs.mkdirSync(file)
    const d = new ConfigFile(file)
    d.openSync()
    expect(() => d.setFieldSync('game', 'poe1')).toThrow(/讀不到設定檔/)
  })

  it('連續存檔依序寫入,最後一次為準,不留暫存檔', async () => {
    const c = new ConfigFile(file)
    await Promise.all([1, 2, 3, 4, 5].map(n => c.save(JSON.stringify({ n }))))
    expect(read('config.json')).toBe('{"n":5}')
    expect(fs.readdirSync(dir)).toEqual(['config.json'])
  })

  it('內容不是 JSON 物件 → 拒絕,原檔不動', async () => {
    fs.writeFileSync(file, '{"a":1}')
    const c = new ConfigFile(file)
    await expect(c.save('')).rejects.toThrow()
    await expect(c.save('undefined')).rejects.toThrow()
    expect(read('config.json')).toBe('{"a":1}')
  })
})

describe('writeFileAtomic', () => {
  it('改名失敗 → 丟出錯誤、原檔不動、不留暫存檔', async () => {
    fs.mkdirSync(path.join(dir, 'target'))
    fs.writeFileSync(path.join(dir, 'target', 'x'), '')
    await expect(writeFileAtomic(path.join(dir, 'target'), 'new')).rejects.toThrow()
    expect(fs.readdirSync(dir)).toEqual(['target'])
  })
})

describe('接線', () => {
  const main = fs.readFileSync(fileURLToPath(new URL('../src/main.ts', import.meta.url)), 'utf8')
  it('config.json 只經 ConfigFile 讀寫', () => {
    expect(main).toMatch(/configFile\.openSync\(\)/)
    expect(main).not.toMatch(/(readFile|writeFile)(Sync)?\(CONFIG_PATH\(\)/)
  })
  it('狀態檔一律用 writeFileAtomic,不再各寫一份暫存檔 → 改名', () => {
    expect(main).not.toMatch(/fs\.rename\(tmp/)
  })
})

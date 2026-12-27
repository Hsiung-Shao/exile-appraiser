import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { setupTests } from './vitest.setup'

// GitHub issue #222:英文客戶端的救贖(Redemption),兩行詞綴整條未解析(資料第二行開頭多一個空白)
it('#222 救贖:「Gain 1 Explosive Rhythm every 2 times…」兩行認得同一條', async () => {
  setupTests({ language: 'en' })
  await init('en')
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'docs/issue-222.en.txt')
  const item = parseClipboard(fs.readFileSync(file, 'utf8'))._unsafeUnwrap()
  expect(item.unknownModifiers).toEqual([])
  const row = item.statsByType.find(s => s.stat.trade.ids?.explicit?.includes('explicit.stat_4128965096'))
  expect(row?.sources[0].stat.roll?.value).toBe(2)
})

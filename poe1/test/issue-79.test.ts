import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { init, loadForLang } from '@/assets/data'
import { parseClipboard } from '@/parser'

const HERE = path.dirname(fileURLToPath(import.meta.url))

beforeAll(async () => {
  await init('cmn-Hant')
  await loadForLang('cmn-Hant')
})

describe('GitHub issue #79', () => {
  it('獎勵段是「追憶之物」的命運卡照常解析、不當成追憶物品', () => {
    const r = parseClipboard(fs.readFileSync(path.join(HERE, 'docs/issue-79.cmn-Hant.txt'), 'utf8'))
    if (r.isErr()) throw new Error(r.error)
    expect(r.value.info.refName).toBe('Chasing Risk')
    expect(r.value.isSynthesised).toBeFalsy()
  })
})

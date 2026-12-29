/** PoE2 祭祀面板查價:讀圖示特徵(約 1 MB;第一次找到面板才讀,之後留著)。檔案位置規則同 `stash-layout-data.ts` */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseRitualIcons } from '../../core/src/ritual/icons'
import { RitualMatcher } from '../../core/src/ritual/read'

const REL = 'data/poe2/ritual/icons.json'
let cached: RitualMatcher | null | undefined

export function loadRitualMatcher (baseDir: string = __dirname, log: (m: string) => void = console.log): RitualMatcher | null {
  if (cached !== undefined) return cached
  cached = null
  for (const file of [path.join(baseDir, REL), path.resolve(baseDir, '../..', REL), path.resolve(baseDir, '../../renderer/dist', REL)]) {
    let text: string
    try { text = readFileSync(file, 'utf8') } catch { continue }
    try {
      cached = new RitualMatcher(parseRitualIcons(JSON.parse(text)))
    } catch (e) {
      log(`[ritual] ${file} 解析失敗:${e instanceof Error ? e.message : String(e)}`)
    }
    return cached
  }
  log(`[ritual] 找不到 ${REL}(${baseDir}),不辨識祭祀面板`)
  return cached
}

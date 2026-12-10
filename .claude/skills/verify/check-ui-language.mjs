// 介面語言旅程(features/ui-language.md;2026-12-08 PR #95 簡體中文)的斷言:
// 讀 <證據目錄>/state-ui-language.json(dump-ui-language.js 依序切 简体中文 → 繁體中文 → English → 简体中文 的結果),寫 run.log / exit_code.txt。
// 用法:node .claude/skills/verify/check-ui-language.mjs <證據目錄>
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
if (!dir) { console.error('用法:node check-ui-language.mjs <證據目錄>'); process.exit(2) }
const lines = []
let failed = 0
const check = (label, ok, detail = '') => { if (!ok) failed++; lines.push(`${ok ? 'PASS' : 'FAIL'} ${label}${ok || !detail ? '' : ` — ${detail}`}`) }
let s = null
try { s = JSON.parse(readFileSync(join(dir, 'state-ui-language.json'), 'utf8')) } catch (e) { check('讀 state-ui-language.json', false, e.message) }
if (s) {
  check('依序切了四次', JSON.stringify(s.steps?.map(x => x.clicked)) === JSON.stringify(['cmn-Hans', 'cmn-Hant', 'en', 'cmn-Hans']), JSON.stringify(s.steps?.map(x => x.clicked)))
  const [hans, hant, en, hans2] = s.steps ?? []
  check('介面語言按鈕三顆:繁體中文 / 简体中文 / English', JSON.stringify(hans?.buttons.map(b => b.text)) === JSON.stringify(['繁體中文', '简体中文', 'English']), JSON.stringify(hans?.buttons))
  for (const st of s.steps ?? []) {
    check(`${st.clicked}:只有點的那顆亮、<html lang>、存檔都跟著變`,
      st.buttons.filter(b => b.on).map(b => b.value).join() === st.clicked && st.htmlLang === st.clicked && st.saved === st.clicked,
      JSON.stringify({ on: st.buttons.filter(b => b.on).map(b => b.value), htmlLang: st.htmlLang, saved: st.saved }))
  }
  const navOf = (st) => (st?.nav ?? []).filter(Boolean)
  check('簡中:左選單是簡體 + 大陸用詞(设置 / 游戏与窗口 / 热键 / 记录与性能)',
    ['设置', '游戏与窗口', '热键', '记录与性能'].every(x => navOf(hans).includes(x)), JSON.stringify(navOf(hans)))
  check('簡中:一般頁頁首說明是簡中', hans?.general.lead === '界面外观与背景图,改了立即应用', JSON.stringify(hans?.general))
  check('簡中:左選單沒有殘留繁中字形(設定 / 視窗 / 熱鍵)', !navOf(hans).some(x => /設定|視窗|熱鍵|記錄/.test(x)), JSON.stringify(navOf(hans)))
  check('簡中:語言列下方說明「查價不支援簡中」,繁中 / English 不顯示',
    /查价仍只支持繁体中文/.test(hans?.note ?? '') && /查价仍只支持繁体中文/.test(hans2?.note ?? '') && hant?.note === null && en?.note === null,
    JSON.stringify(s.steps?.map(x => x.note)))
  check('簡中缺鍵(章節助手)退回繁中、不是英文', hans?.guide.title?.startsWith('章節助手') && hans?.guide.lead === '在遊戲畫面上提示這一區要做什麼', JSON.stringify(hans?.guide))
  check('繁中:左選單與頁首照舊', navOf(hant).includes('設定') && navOf(hant).includes('遊戲與視窗') && hant?.general.lead === '介面外觀與背景圖,改了立即套用', JSON.stringify({ nav: navOf(hant), general: hant?.general }))
  check('English:左選單與章節助手是英文', navOf(en).includes('Settings') && en?.guide.title?.startsWith('Campaign guide'), JSON.stringify({ nav: navOf(en), guide: en?.guide }))
  check('切回簡中與第一次相同(來回切換不殘留)', JSON.stringify(navOf(hans2)) === JSON.stringify(navOf(hans)) && JSON.stringify(hans2?.guide) === JSON.stringify(hans?.guide), JSON.stringify({ first: navOf(hans), again: navOf(hans2) }))
}
writeFileSync(join(dir, 'run.log'), lines.join('\n') + '\n')
writeFileSync(join(dir, 'exit_code.txt'), String(failed ? 1 : 0))
console.log(lines.join('\n'))
process.exit(failed ? 1 : 0)

// 簡中介面字串(scripts/gen-cmn-hans.mjs 產生):詞表套用、沒有殘留台灣用詞、與繁中同鍵。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error 腳本是純 JS,沒有型別宣告
import { applyPhrases } from '../../scripts/gen-cmn-hans.mjs'

const ROOT = join(__dirname, '..', '..')
const PAIRS = [
  ['renderer/src/i18n/cmn-Hant.json', 'renderer/src/i18n/cmn-Hans.json'],
  ['data/poe1/cmn-Hant/app_i18n.json', 'renderer/src/i18n/cmn-Hans.poe1.json'],
  ['data/poe2/cmn-Hant/app_i18n.json', 'renderer/src/i18n/cmn-Hans.poe2.json']
] as const

const read = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'))

function strings (o: unknown, out: string[] = []): string[] {
  if (typeof o === 'string') out.push(o)
  else if (o && typeof o === 'object') for (const v of Object.values(o)) strings(v, out)
  return out
}

function keyPaths (o: unknown, prefix = ''): string[] {
  if (!o || typeof o !== 'object') return [prefix]
  return Object.entries(o).flatMap(([k, v]) => keyPaths(v, prefix ? `${prefix}.${k}` : k))
}

describe('applyPhrases', () => {
  it('換成大陸用詞', () => {
    expect(applyPhrases('设定视窗')).toBe('设置窗口')
    expect(applyPhrases('开启设定资料夹')).toBe('开启设置文件夹')
    expect(applyPhrases('剪贴簿解析、资料档')).toBe('剪贴板解析、数据文件')
    expect(applyPhrases('复制并贴进搜寻列')).toBe('复制并粘贴到搜索栏')
    expect(applyPhrases('结束程式时自动套用')).toBe('退出程序时自动应用')
    expect(applyPhrases('{n} 笔挂单')).toBe('{n} 条挂单')
  })

  it('不動遊戲名詞與不該換的字', () => {
    expect(applyPhrases('品质 {0}%')).toBe('品质 {0}%')
    expect(applyPhrases('怪物效能: +{0}%')).toBe('怪物效能: +{0}%')
    expect(applyPhrases('汇率')).toBe('汇率')
    expect(applyPhrases('在这里输入你的笔记…')).toBe('在这里输入你的笔记…')
    expect(applyPhrases('6 连结')).toBe('6 连结')
  })

  it('冪等:套兩次與一次相同', () => {
    for (const [, hans] of PAIRS) {
      for (const s of strings(read(hans))) expect(applyPhrases(s)).toBe(s)
    }
  })
})

describe('cmn-Hans 字串檔', () => {
  it('鍵與繁中來源相同', () => {
    for (const [hant, hans] of PAIRS) expect(keyPaths(read(hans))).toEqual(keyPaths(read(hant)))
  })

  it('沒有殘留台灣用詞', () => {
    const TW = ['设定', '资料', '搜寻', '视窗', '载入', '预设', '程式', '支援', '介面', '选单', '自订', '撷取',
      '剪贴簿', '滑鼠', '卷动', '汇入', '汇出', '捷径', '伺服器', '萤幕', '档案', '讯息', '帐号', '回报', '套用',
      '辨识', '字串', '拖曳', '内建']
    for (const [, hans] of PAIRS) {
      const text = strings(read(hans)).join('\n')
      for (const w of TW) expect(text.includes(w), `${hans} 還有「${w}」`).toBe(false)
    }
  })
})

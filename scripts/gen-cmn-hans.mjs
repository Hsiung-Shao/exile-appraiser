// 由繁中介面字串產生簡中介面字串(`renderer/src/i18n/cmn-Hans*.json`)。
//
//   node scripts/gen-cmn-hans.mjs                 繁中來源 → OpenCC tw→cn 轉字形 → PHRASES 換成大陸用詞 → 寫檔
//   node scripts/gen-cmn-hans.mjs --phrases-only  只對現有的 cmn-Hans 檔套 PHRASES(不需要 OpenCC)
//   加 --check:只檢查,有差異就 exit 1,不寫檔
//
// OpenCC 不是 repo 的依賴,要轉字形時先 `npm i --no-save opencc-js`。
// 用 `tw → cn`(只轉字)而不是 `twp → cn`:OpenCC 的詞庫會連遊戲名詞一起改,
// 這裡改用下面的 PHRASES 明確列出要換的介面用詞;物品 / 詞綴 / 通貨等遊戲名詞一律沿用台服譯名
// (客戶端資料只有台服,要與遊戲裡顯示的一致)。
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const FILES = [
  { from: 'renderer/src/i18n/cmn-Hant.json', to: 'renderer/src/i18n/cmn-Hans.json' },
  { from: 'data/poe1/cmn-Hant/app_i18n.json', to: 'renderer/src/i18n/cmn-Hans.poe1.json' },
  { from: 'data/poe2/cmn-Hant/app_i18n.json', to: 'renderer/src/i18n/cmn-Hans.poe2.json' }
]

/**
 * 台灣用詞 → 大陸用詞(套在轉字形之後,所以左邊是簡體字形)。依序套用:長的、特例放前面。
 * 不換的:品质(遊戲屬性名,國服同名)、连结(插槽連結)、清单、开启、汇率、笔记。
 */
const PHRASES = [
  // 特例(要在通用規則之前)
  ['组名旁的连结', '组名旁的链接'],
  ['本工具建立在以下专案之上', '本工具基于以下项目'],
  ['光学字元辨识', '光学字符识别'],
  ['钉选到工作列', '固定到任务栏'],
  ['工作列', '任务栏'],
  ['钉选', '固定'],
  ['恶意程式码', '恶意代码'],
  ['程式码', '代码'],
  ['应用程式', '应用程序'],
  ['程式', '程序'],
  ['资料夹', '文件夹'],
  ['资料档', '数据文件'],
  ['设定档', '配置文件'],
  ['记录档', '日志文件'],
  ['档案', '文件'],
  ['资料', '数据'],
  ['设定', '设置'],
  ['全萤幕', '全屏'],
  ['萤幕', '屏幕'],
  ['视窗', '窗口'],
  ['搜寻列', '搜索栏'],
  ['搜寻框', '搜索框'],
  ['搜寻', '搜索'],
  ['预设', '默认'],
  ['载入', '加载'],
  ['支援', '支持'],
  ['介面', '界面'],
  ['选单', '菜单'],
  ['自订', '自定义'],
  ['范本', '模板'],
  ['撷取', '截取'],
  ['剪贴簿', '剪贴板'],
  ['滑鼠', '鼠标'],
  ['卷动', '滚动'],
  ['卷回', '滚回'],
  ['往上卷', '往上滚'],
  ['汇入', '导入'],
  ['汇出', '导出'],
  ['捷径', '快捷方式'],
  ['伺服器', '服务器'],
  ['私讯', '私聊'],
  ['讯息', '消息'],
  ['资讯', '信息'],
  ['帐号', '账号'],
  ['登入', '登录'],
  ['记忆体', '内存'],
  ['主行程', '主进程'],
  ['行程', '进程'],
  ['逾时', '超时'],
  ['字型', '字体'],
  ['字级', '字号'],
  ['游标', '光标'],
  ['重新整理', '刷新'],
  ['回报', '反馈'],
  ['套用', '应用'],
  ['侦错', '调试'],
  ['侦测', '检测'],
  ['辨识', '识别'],
  ['硬体', '硬件'],
  ['专案', '项目'],
  ['演算法', '算法'],
  ['已建立', '已创建'],
  ['建立失败', '创建失败'],
  ['不建立', '不创建'],
  ['建立桌面', '创建桌面'],
  ['储存', '保存'],
  ['变更', '更改'],
  ['背景执行', '后台运行'],
  ['在背景下载', '在后台下载'],
  ['背景下载', '后台下载'],
  ['全域', '全局'],
  ['挂钩', '钩子'],
  ['本机', '本地'],
  ['透过', '通过'],
  ['社群', '社区'],
  ['图示', '图标'],
  ['页签', '标签页'],
  ['释出', '发布'],
  ['栏位', '输入框'],
  ['结束程序', '退出程序'],
  ['复制贴上', '复制粘贴'],
  [/(?<!粘)贴上/g, '粘贴'],
  [/(?<!粘)贴进/g, '粘贴到'],
  [/(?<!粘)贴到/g, '粘贴到'],
  [/笔(?!记)/g, '条'],
  ['字串', '字符串'],
  [/(?<!怪物)效能/g, '性能'],
  ['内建', '内置'],
  ['拖曳', '拖动'],
  ['收合', '折叠'],
  ['前景', '前台'],
  ['滑杆', '滑块'],
  ['金钥', '密钥'],
  ['浏览器分页', '浏览器标签页'],
  ['联络', '联系'],
  ['正规表示式', '正则表达式'],
  ['(含堆叠)', '(含堆栈)'],
  ['纪录', '记录'],
  // 台灣「列」= 橫列(row),大陸「列」= 直欄:只改明確是一橫條的
  ['标题列', '标题栏'],
  ['按钮列', '按钮栏'],
  ['书签列', '书签栏'],
  ['物品列', '物品行'],
  ['每一列', '每一行'],
  ['该列', '该行'],
  ['结果列', '结果行'],
  ['显示几列', '显示几行'],
  ['污染列', '污染行']
]

export function applyPhrases (s) {
  for (const [from, to] of PHRASES) {
    s = typeof from === 'string' ? s.replaceAll(from, to) : s.replace(from, to)
  }
  return s
}

function mapStrings (o, fn) {
  if (typeof o === 'string') return fn(o)
  if (Array.isArray(o)) return o.map(v => mapStrings(v, fn))
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, mapStrings(v, fn)]))
  return o
}

/** 保留來源檔的換行(上游檔是 CRLF) */
function serialize (obj, likeText) {
  const text = JSON.stringify(obj, null, 2) + '\n'
  return likeText.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text
}

async function main () {
  const args = new Set(process.argv.slice(2))
  const phrasesOnly = args.has('--phrases-only')
  const check = args.has('--check')

  let toCn = s => s
  if (!phrasesOnly) {
    let OpenCC
    try {
      OpenCC = await import('opencc-js')
    } catch {
      console.error('找不到 opencc-js:先執行 `npm i --no-save opencc-js`,或用 --phrases-only 只套用詞表。')
      process.exit(2)
    }
    toCn = (OpenCC.default ?? OpenCC).Converter({ from: 'tw', to: 'cn' })
  }

  let changed = 0
  for (const f of FILES) {
    const srcPath = join(ROOT, phrasesOnly ? f.to : f.from)
    const outPath = join(ROOT, f.to)
    const srcText = readFileSync(srcPath, 'utf8')
    const out = serialize(mapStrings(JSON.parse(srcText), s => applyPhrases(toCn(s))), srcText)
    const prev = readFileSync(outPath, 'utf8')
    if (prev === out) continue
    changed++
    if (check) console.log(`需要更新:${f.to}`)
    else { writeFileSync(outPath, out); console.log(`已寫入:${f.to}`) }
  }
  if (check && changed) process.exit(1)
  if (!changed) console.log('沒有變更')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main()

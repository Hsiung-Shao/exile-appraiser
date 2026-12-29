/** OCR 子行程(Electron utilityProcess;由 `create-ocr.ts` 啟動)。放在獨立行程:原生程式出錯會整個行程當掉,不能拖垮主程式。 */
import { serveOcr } from './ocr-serve'
import { openRustOcr } from './rust-ocr'
import { openWinrtOcr } from './winrt-ocr'

const port = process.parentPort
/** 有給資料夾 = 用內建模型,否則直接呼叫 Windows OCR */
const dir = process.env.EXILE_OCR_DIR
const handle = serveOcr(process.env.EXILE_OCR_LANG || 'zh-Hant-TW', l => dir ? openRustOcr(l, dir) : openWinrtOcr(l), (m) => { port.postMessage(m) })
// 起不來:訊息已送出;由主行程結束這個行程(自己立刻 exit 訊息可能還沒送到)
if (handle) port.on('message', (e) => { void handle(e.data) })

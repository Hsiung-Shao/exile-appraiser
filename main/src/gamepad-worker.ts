/** 手把輪詢子行程(Electron utilityProcess;由 `gamepad-proc.ts` 啟動)。獨立行程:驅動卡住或出錯不能拖垮主程式。收 `1` / `0` = 開始 / 停止輪詢,`g1` / `g0` = 獨占 / 放開手把(Linux)。 */
import { GAMEPAD_POLL_MS } from './gamepad'
import { createPadReader } from './gamepad-native'
import { createEvdevReader } from './linux/evdev'

const port = process.parentPort
const post = (line: string) => { port.postMessage(line) }
const pads = process.platform === 'linux' ? createEvdevReader(post) : null
const reader = pads ?? createPadReader(post)
let timer: NodeJS.Timeout | undefined
port.on('message', (e) => {
  if (e.data === 'g1' || e.data === 'g0') { pads?.setGrab(e.data === 'g1'); return }
  clearInterval(timer)
  if (e.data === '1') {
    reader.tick()
    timer = setInterval(() => { reader.tick() }, GAMEPAD_POLL_MS)
  } else reader.close()
})
port.postMessage('ready')

/** 手把輪詢子行程(Electron utilityProcess;由 `gamepad-proc.ts` 啟動)。獨立行程:驅動卡住或出錯不能拖垮主程式。收 `1` / `0` = 開始 / 停止輪詢。 */
import { GAMEPAD_POLL_MS } from './gamepad'
import { createPadReader } from './gamepad-native'

const port = process.parentPort
const reader = createPadReader((line) => { port.postMessage(line) })
let timer: NodeJS.Timeout | undefined
port.on('message', (e) => {
  clearInterval(timer)
  if (e.data === '1') {
    reader.tick()
    timer = setInterval(() => { reader.tick() }, GAMEPAD_POLL_MS)
  } else reader.close()
})
port.postMessage('ready')

// macOS OCR 服務(JXA + Vision),內嵌進 main.js(esbuild loader)。Windows 用內建模型(rust-ocr.ts),不經這裡。
import macScript from './mac-ocr.jxa'

export const MAC_OCR_SCRIPT: string = macScript

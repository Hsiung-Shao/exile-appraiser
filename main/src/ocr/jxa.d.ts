// esbuild text loader 匯入的 macOS OCR 服務腳本(JXA;見 main/build/script.mjs、ocr/mac-ocr.jxa)。
declare module '*.jxa' {
  const content: string
  export default content
}

// electron-updater 自帶的簽章驗證會啟動 PowerShell(使用者 2026-12-29 裁定程式不准有)→ 打包時換掉。
// 只有 app-update.yml 有 publisherName(= 有程式碼簽章)才會呼叫;現在沒有簽章,更新照舊比對 latest.yml 的 sha512。
// 換上的一律回報失敗:以後加了簽章而忘記補驗證,更新會被擋下,而不是不驗就放行。
export const VERIFIER_STUB = `
exports.verifySignature = async () => 'signature verification is not implemented (main/build/updater-verifier.mjs)'
`
export const updaterVerifierPlugin = {
  name: 'updater-verifier',
  setup (build) {
    build.onLoad({ filter: /[\\/]electron-updater[\\/]out[\\/]windowsExecutableCodeSignatureVerifier\.js$/ }, () => ({ contents: VERIFIER_STUB, loader: 'js' }))
  }
}

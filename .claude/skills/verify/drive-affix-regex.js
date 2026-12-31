// 貼進 javascript_tool(已在「正則」分頁、PoE2):換界石「詞綴數量」條件,回傳各種填法的輸出字串。
(async () => {
  const w = ms => new Promise(resolve => setTimeout(resolve, ms))
  const q = s => document.querySelector(s)
  const btn = t => [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === t).at(-1)
  const val = () => q('[data-regex="query"]').value
  btn('PoE2').click(); await w(400); btn('繁中').click(); await w(200)
  const page = q('select[data-regex="page"]'); page.value = 'waystone_mods'; page.dispatchEvent(new Event('change', { bubbles: true })); await w(400)
  const put = async (k, v) => { const el = q(`[data-regex="algo-${k}-affix_count"]`); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); await w(200) }
  const set = async (op, min, max) => {
    q(`[data-regex="algo-op-affix_count"] [data-value="${op}"]`).click(); await w(300)
    if (min) await put('min', min)
    if (max) await put('max', max)
    await w(200); return val()
  }
  const out = { only5: await set('range', '5', '5'), max3: await set('le', '', '3') }
  out.min6 = await set('ge', '6', '')
  q('[data-regex="algo-op-affix_count"]').scrollIntoView({ block: 'center' })
  btn('English').click(); await w(300); out.en = val(); btn('繁中').click()
  return JSON.stringify(out)
})()

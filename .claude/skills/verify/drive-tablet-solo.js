// 貼進 javascript_tool(已在「正則」分頁、PoE2):碑牌「單條就亮」與碑牌種類,回傳畫面狀態。
// 先停在換界石頁再套既有範本「碑牌 高價值」,順便驗「套用後自動切到碑牌頁」。
(async () => {
  const w = ms => new Promise(resolve => setTimeout(resolve, ms))
  const q = s => document.querySelector(s)
  const btn = t => [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === t).at(-1)
  const fire = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })) }
  const val = () => q('[data-regex="query"]').value
  const out = { templateIds: [], types: {}, solo: {}, saved: null }
  btn('繁中').click(); await w(200)
  out.templateIds = [...q('[data-regex="template"]').options].map(o => o.value).filter(Boolean)
  fire(q('select[data-regex="page"]'), 'waystone_mods'); await w(200)
  fire(q('[data-regex="template"]'), 'poe2_tablet_value'); await w(200)
  btn('套用').click(); await w(600)
  out.page = q('select[data-regex="page"]').value
  out.applied = val()
  btn('單頁清單').click(); await w(400)
  const solo = () => q('[data-regex="solo-TowerMapAdditionalModifier"]')
  fire(q('[data-regex="need"]'), '1'); await w(300)
  out.soloShownAtOne = !!solo()
  fire(q('[data-regex="need"]'), '2'); await w(300)
  out.solo.before = val(); solo().click(); await w(300)
  out.solo.on = val(); solo().click(); await w(300)
  out.solo.off = val(); solo().click(); await w(300)
  const type = () => q('[data-regex="algo-choice-tablet_type"]')
  for (const o of [...type().options].map(x => x.value).reverse()) { fire(type(), o); await w(200); out.types[o] = val() }
  await w(1200)
  out.last = val()
  out.saved = Object.values(localStorage).filter(v => v.includes('tablet_type'))
  return JSON.stringify(out)
})()

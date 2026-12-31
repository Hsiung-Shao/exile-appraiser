// 貼進 javascript_tool(已在「正則」分頁):逐一套用八組高價碑牌範本,回傳畫面狀態。
// 每次都先切到換界石頁,順便驗「套用後自動切到碑牌頁」。
(async () => {
  const w = ms => new Promise(resolve => setTimeout(resolve, ms))
  const q = s => document.querySelector(s)
  const btn = t => [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === t).at(-1)
  const fire = (el, v, type = 'change') => { el.value = v; el.dispatchEvent(new Event(type, { bubbles: true })) }
  const val = () => q('[data-regex="query"]').value
  const out = { templates: {}, solo: {}, saved: null }
  for (const lang of ['繁中', 'English']) {
    btn(lang).click(); await w(300)
    for (const o of [...q('[data-regex="template"]').options].map(x => x.value).filter(x => /^poe2_tablet_(?!value)/.test(x))) {
      fire(q('select[data-regex="page"]'), 'waystone_mods'); await w(150)
      fire(q('[data-regex="template"]'), o); await w(150)
      btn('套用').click(); await w(450)
      out.templates[`${o}|${lang}`] = { page: q('select[data-regex="page"]').value, query: val(), bad: !!q('.rx-conflict-line') }
    }
  }
  btn('繁中').click(); await w(200)
  fire(q('[data-regex="template"]'), 'poe2_tablet_delirium'); await w(150); btn('套用').click(); await w(450)
  btn('單頁清單').click(); await w(400)
  const s = () => q('[data-regex="solo-TowerDeliriumBossChance"]')
  out.solo.before = val(); s().click(); await w(300); out.solo.on = val(); s().click(); await w(300); out.solo.off = val()
  await w(1200)
  out.saved = Object.entries(localStorage).filter(([, v]) => v.includes('tablet_type')).map(([k, v]) => [k, v])
  return JSON.stringify(out)
})()

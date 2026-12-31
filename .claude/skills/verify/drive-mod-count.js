// 貼進 javascript_tool(假宿主頁 zz-verify.html?realm=intl&game=poe1|poe2):送一件稀有物品,操作「詞綴數量」,回傳每一步畫面與送出的查詢。
(async () => {
  const w = ms => new Promise(resolve => setTimeout(resolve, ms))
  const game = new URLSearchParams(location.search).get('game')
  const text = await (await fetch(`/zz-verify/item${game === 'poe2' ? 2 : 1}.txt`)).text()
  window.__cbs.onItemText({ clipboard: text, position: { x: 100, y: 100 }, focusOverlay: true })
  await w(5000)
  const seg = () => document.querySelector('[data-action="mod-count"]')
  const row = () => { let e = seg(); while (e && !e.querySelector('input[type=number]')) e = e.parentElement; return e }
  const inputs = () => [...row().querySelectorAll('input[type=number]')]
  const sw = () => row().querySelector('[role=switch],button')
  const on = () => sw().getAttribute('aria-checked') ?? sw().getAttribute('aria-pressed')
  const snap = () => ({ text: row().innerText.replace(/\s+/g, ' ').trim(), on: on(), values: inputs().map(i => i.value), picked: seg().querySelector('[aria-pressed=true]').textContent.trim() })
  const search = async () => {
    const n = (window.__bodies ?? []).length
    const b = [...document.querySelectorAll('button')].find(x => /^(搜尋|查詢|查價)/.test(x.textContent.trim()) && x.offsetParent)
    b?.click()
    for (let i = 0; i < 60 && (window.__bodies ?? []).length === n; i++) await w(200) // 限流會排隊
    const all = window.__bodies ?? []
    return { button: b?.textContent.trim(), fresh: all.length > n, sent: all.length ? JSON.parse(all.at(-1)).query.stats.flatMap(g => g.filters).filter(f => /number_of_(affix|prefix|suffix)/.test(f.id)) : null }
  }
  const type = async (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); await w(200) }
  const out = { game, affixes: (text.match(/^\{ (前綴|後綴)/gm) ?? []).length, count: document.querySelectorAll('[data-action="mod-count"]').length }
  if (!seg()) return JSON.stringify({ ...out, body: document.body.innerText.slice(0, 1500) })
  seg().scrollIntoView({ block: 'center' })
  out.initial = snap(); out.initialSent = await search()
  const pick = async k => { seg().querySelector(`[data-choice=${k}]`).click(); await w(300) }
  await pick('prefix'); out.prefix = snap(); out.prefixSent = await search()
  await pick('all'); await type(inputs()[1], '7'); out.all = snap(); out.allSent = await search()
  return JSON.stringify(out)
})()

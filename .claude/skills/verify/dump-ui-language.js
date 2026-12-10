// 介面語言旅程(features/ui-language.md):設定視窗開著時貼進 javascript_tool。
// 依序點 設定 › 一般 › 介面語言的 简体中文 → 繁體中文 → English → 简体中文(頁面內 DOM click,只作用在內建瀏覽器這個分頁),
// 每次收集 <html lang>、左選單文字、一般頁頁首、選中的按鈕、localStorage 存的 uiLanguage;簡中時另看章節助手頁(缺鍵退回繁中)。
// 最後切回一開始的語言。回傳值原樣存成 state-ui-language.json。
(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  const win = document.querySelector('[data-settings="window"]')
  if (!win) return { error: '設定視窗沒開' }
  const tab = async (id) => { win.querySelector(`.sw-nav-item[data-tab="${id}"]`)?.click(); await sleep(700) }
  const page = () => {
    const body = win.querySelector('.settings-body')
    return { title: body?.querySelector('.sw-page-title')?.textContent.trim() ?? null, lead: body?.querySelector('.sw-page-lead')?.textContent.trim() ?? null }
  }
  const saved = () => { try { return JSON.parse(localStorage.getItem('exile-appraiser.config') ?? '{}').uiLanguage ?? null } catch { return null } }
  const snap = async (lang) => {
    await tab('general')
    win.querySelector(`[data-setting="ui-language"] [data-value="${lang}"]`)?.click()
    await sleep(1200)
    const out = {
      clicked: lang,
      htmlLang: document.documentElement.lang,
      buttons: [...win.querySelectorAll('[data-setting="ui-language"] button')].map(b => ({ value: b.dataset.value, text: b.textContent.trim(), on: b.classList.contains('on') })),
      nav: [...win.querySelectorAll('.sw-nav > *')].map(e => e.textContent.trim()),
      general: page(),
      note: win.querySelector('[data-setting="ui-language-hans-note"]')?.textContent.trim() ?? null,
      saved: saved()
    }
    await tab('guide')
    out.guide = page()
    await tab('general')
    return out
  }
  const initial = saved() ?? document.documentElement.lang
  const steps = []
  for (const l of ['cmn-Hans', 'cmn-Hant', 'en', 'cmn-Hans']) steps.push(await snap(l))
  const resources = performance.getEntriesByType('resource').map(e => e.name).filter(n => /i18n|app_i18n/.test(n)).map(n => n.replace(location.origin, ''))
  if (initial !== 'cmn-Hans') await snap(initial)
  return { at: new Date().toISOString(), initial, steps, resources }
})()

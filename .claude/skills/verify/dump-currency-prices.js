// 貼進 javascript_tool:通貨價格卡每一列兩個來源的數字、字級、顏色與圖示
(() => {
  const card = document.querySelector('[data-currency-prices]')
  if (!card) return JSON.stringify({ card: null })
  const cell = td => {
    const n = td.querySelector('.cp-num')
    if (!n) return null
    const s = getComputedStyle(n)
    return { text: n.innerText.trim(), size: s.fontSize, weight: s.fontWeight, color: s.color, icon: (n.querySelector('img')?.src ?? '').split('/').pop() }
  }
  const rows = [...card.querySelectorAll('[data-price-row], [data-stack-have], [data-stack-max]')]
    .map(r => ({ row: r.dataset.priceRow ?? (r.dataset.stackHave != null ? 'have' : 'max'), cells: [...r.querySelectorAll('td')].map(cell) }))
  return JSON.stringify({
    sources: [...card.querySelectorAll('[data-source]')].map(e => ({ id: e.dataset.source, width: Math.round(e.getBoundingClientRect().width), text: e.innerText })),
    rows,
    tag: card.querySelector('[data-exchange-not-live]')?.innerText,
    note: card.querySelector('[data-exchange-note]')?.innerText,
    overflow: card.scrollWidth > card.clientWidth
  })
})()

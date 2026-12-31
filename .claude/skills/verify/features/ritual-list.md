# 祭祀價格清單(排序、拖曳)

1. 把 `../harness/ritual-host.html` 複製成 `renderer/zz-verify-ritual.html`(**不 commit**,收尾刪掉);`preview_start { name: "renderer" }`,開 `/zz-verify-ritual.html`。
2. `localStorage['zz.config']` 設 `{"configVersion":999,"ritualPricesEnabled":true,"game":"poe2","realm":"intl","language":"cmn-Hant","uiLanguage":"cmn-Hant","leagueId":"Standard","overlayMode":true}` 後重新整理。
3. `__ritual()`:清單由貴到便宜,`[data-ritual-layer]` 底下只有 `.rt-list`;`__ritual({hover:1})` 標出一列。
4. `__cbs.onFocusChange({overlay:true,game:false,usingHotkey:true})` 叫出選單 → 用 computer 拖曳清單 → 約 1 秒後存檔有 `ritualListPos`。
5. 拖到格子上、收起選單,`__ritual({peek:true})` 整張不見,`__ritual()` 回來;選單「還原位置」回到面板旁邊。

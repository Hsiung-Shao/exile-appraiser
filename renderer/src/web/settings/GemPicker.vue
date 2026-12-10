<!--
  流派計畫的寶石選單(2026-12-06,使用者要求「下拉選單需要設計過」,取代原本的 <datalist>)。
  按鈕(+ 主動技能 / + 輔助)→ 浮出選單:搜尋框(中英文)、技能 / 輔助分頁、顏色篩選、清單(顏色點 + 名稱 + 英文 + 需求等級)。
  鍵盤:↑↓ 移動、Enter 加入(選單不關,可連續加)、Esc 關閉;點選單外關閉。已在這串的寶石灰掉。
  不 Teleport:畫在按鈕下方(設定視窗內容區會捲動)。篩選邏輯在 gem-picker.ts。
-->
<template>
  <div ref="root" class="gpk" :class="{ open }" data-guide="gem-picker">
    <button type="button" class="btn sm gpk-trigger" :disabled="full" data-action="gem-picker-open" :aria-expanded="open" @click="toggle">
      + {{ t(defaultKindNow === 'skill' ? 'ppz.guide.plan.add_skill' : 'ppz.guide.plan.add_support') }}
    </button>
    <div v-if="open" ref="pop" class="gpk-pop" :class="{ up }" :style="{ left: shift + 'px' }" role="dialog" :aria-label="t('ppz.guide.plan.pick_gem')" @keydown="onKey">
      <input ref="search" v-model="q" class="input sm gpk-q" :placeholder="t('ppz.guide.plan.search_gem')" data-setting="gem-search" spellcheck="false">
      <div class="gpk-filters">
        <div class="seg" role="tablist">
          <button v-for="k in kinds" :key="k" type="button" role="tab" :class="{ on: kind === k }" :aria-selected="kind === k" :data-kind="k" @click="setKind(k)">{{ t(`ppz.guide.plan.kind_${k}`) }}</button>
        </div>
        <div class="gpk-attrs">
          <button v-for="a in attrs" :key="a" type="button" class="attr" :class="[a, { on: attr === a }]" :data-attr="a" :title="t(`ppz.guide.plan.attr_${a}`)" @click="attr = a; cursor = 0">
            <span v-if="a !== 'all'" class="dot" :class="a" aria-hidden="true" />{{ a === 'all' ? t('ppz.guide.plan.attr_all') : '' }}
          </button>
        </div>
      </div>
      <ul ref="list" class="gpk-list" role="listbox">
        <li v-for="(r, i) in result.rows" :key="r.key" role="option" :aria-selected="i === cursor" :aria-disabled="r.taken"
          :class="{ cur: i === cursor, taken: r.taken }" :data-gem="r.key" @pointerenter="!r.taken && (cursor = i)" @click="pick(r)">
          <span class="dot" :class="r.attr ?? 'none'" aria-hidden="true" />
          <span class="nm">{{ r.name }}<span v-if="r.alt" class="alt">{{ r.alt }}</span></span>
          <span v-if="r.transfigured && transfigLabel" class="tag tf" :title="t('ppz.guide.plan.transfig_tip', { font: fontLabel })">{{ transfigLabel }}</span>
          <span v-if="r.taken" class="tag">{{ t('ppz.guide.plan.in_link') }}</span>
          <!-- PoE2(2026-12-11):沒有需求等級,改顯示寶石階級(0 = 沒有階級,不顯示) -->
          <span v-if="tier" class="lv">{{ r.lv ? t('ppz.guide.plan.tier', { n: r.lv }) : '' }}</span>
          <span v-else class="lv">{{ t('ppz.guide.plan.lv', { n: r.lv }) }}</span>
        </li>
        <li v-if="!result.rows.length" class="empty">{{ t('ppz.guide.plan.no_gem') }}</li>
      </ul>
      <div v-if="result.more" class="gpk-more">{{ t('ppz.guide.plan.more_gems', { n: result.more }) }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { pickText, type GuideData, type GuideGem, type GuideLang } from '../../../../core/src/campaign/guide'
import { defaultKind, filterGems, moveCursor, type GemAttr, type GemKind, type GemRow } from './gem-picker'

const props = defineProps<{ gems: Record<string, GuideGem>, link: string[], lang: GuideLang, full: boolean, labels?: GuideData['gemLabels'], tier?: boolean }>()
const emit = defineEmits<{ pick: [key: string] }>()
const { t } = useI18n()

const kinds: GemKind[] = ['skill', 'support']
const attrs: GemAttr[] = ['all', 'str', 'dex', 'int']
const open = shallowRef(false)
const q = shallowRef('')
const kind = shallowRef<GemKind>('skill')
const attr = shallowRef<GemAttr>('all')
const cursor = shallowRef(0)
const root = ref<HTMLElement | null>(null)
const search = ref<HTMLInputElement | null>(null)
const list = ref<HTMLElement | null>(null)
const pop = ref<HTMLElement | null>(null)
const up = shallowRef(false)
const shift = shallowRef(0)

const transfigLabel = computed(() => props.labels ? pickText(props.labels.transfigured, props.lang) : '')
const fontLabel = computed(() => props.labels ? pickText(props.labels.divineFont, props.lang) : '')
const defaultKindNow = computed(() => defaultKind(props.gems, props.link))
const result = computed(() => filterGems(props.gems, { q: q.value, kind: kind.value, attr: attr.value, taken: props.link }, props.lang))
watch(result, (r) => { if (r.rows[cursor.value]?.taken !== false) cursor.value = Math.max(0, moveCursor(r.rows, -1, 1)) })

function setKind (k: GemKind) { kind.value = k; cursor.value = 0 }
function toggle () { if (open.value) close(); else void show() }
async function show () {
  kind.value = defaultKindNow.value
  q.value = ''
  attr.value = 'all'
  cursor.value = 0
  open.value = true
  document.addEventListener('pointerdown', onOutside, true)
  up.value = false
  shift.value = 0
  await nextTick()
  placePop()
  search.value?.focus({ preventScroll: true })
}
/** 下方放不下(設定視窗內容區的捲動範圍)而上方比較寬 → 往上開;右邊放不下 → 往左挪 */
function placePop () {
  const el = pop.value
  const btn = root.value
  if (!el || !btn) return
  let box: HTMLElement | null = btn.parentElement
  while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement
  const area = box ? box.getBoundingClientRect() : { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth }
  const r = btn.getBoundingClientRect()
  // 右邊超出捲動範圍 → 往左挪(最多挪到範圍左緣)
  const over = r.left + el.offsetWidth - (area.right - 14)
  shift.value = over > 0 ? -Math.min(over, r.left - area.left) : 0
  const below = area.bottom - r.bottom
  const above = r.top - area.top
  up.value = below < el.offsetHeight + 8 && above > below
}
function close () {
  open.value = false
  document.removeEventListener('pointerdown', onOutside, true)
}
function onOutside (e: Event) {
  if (root.value && !root.value.contains(e.target as Node)) close()
}
onBeforeUnmount(close)

function pick (r: GemRow | undefined) {
  if (!r || r.taken) return
  emit('pick', r.key)
  // 加完主動技能 → 自動換到輔助分頁(接著挑輔助);選單不關
  if (!r.support) setKind('support')
  q.value = ''
  search.value?.focus()
}
function onKey (e: KeyboardEvent) {
  const rows = result.value.rows
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const n = moveCursor(rows, cursor.value, e.key === 'ArrowDown' ? 1 : -1)
    if (n >= 0) { cursor.value = n; void nextTick(() => list.value?.querySelector('.cur')?.scrollIntoView({ block: 'nearest' })) }
  } else if (e.key === 'Enter') {
    e.preventDefault()
    pick(rows[cursor.value])
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation() // 不要連設定視窗一起關
    close()
  } else if (e.key === 'Tab' && !e.shiftKey && document.activeElement === search.value) {
    e.preventDefault()
    setKind(kind.value === 'skill' ? 'support' : 'skill')
  }
}
</script>

<style scoped>
.gpk { position: relative; display: inline-block; }
.gpk-trigger { border-style: dashed; }
.gpk-pop {
  position: absolute; z-index: 30; top: calc(100% + 0.3em); left: 0; width: min(24em, 70vw);
  display: flex; flex-direction: column; gap: 0.35em; padding: 0.5em;
  border: 1px solid var(--edge-1, rgb(128 128 128 / 0.45)); border-radius: 0.5em;
  background: var(--surface-1-c, var(--surface-1, #15181d)); box-shadow: 0 0.6em 1.6em rgb(0 0 0 / 0.45);
}
.gpk-pop.up { top: auto; bottom: calc(100% + 0.3em); }
.gpk-q { width: 100%; }
.gpk-filters { display: flex; align-items: center; justify-content: space-between; gap: 0.4em; }
.seg { display: inline-flex; border: 1px solid var(--edge-1, rgb(128 128 128 / 0.4)); border-radius: 0.35em; overflow: hidden; }
.seg button { padding: 0.15em 0.8em; font-size: var(--fs-xs); color: var(--ink-2); background: none; }
.seg button.on { background: color-mix(in srgb, var(--gold) 22%, transparent); color: var(--gold); }
.gpk-attrs { display: inline-flex; gap: 0.2em; }
.attr { min-width: 1.8em; height: 1.7em; padding: 0 0.4em; border-radius: 0.35em; border: 1px solid transparent; font-size: var(--fs-2xs); color: var(--ink-2); background: none; display: inline-flex; align-items: center; justify-content: center; }
.attr.on { border-color: var(--gold); color: var(--gold); }
.dot { flex: none; width: 0.7em; height: 0.7em; border-radius: 50%; background: #888; box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.35); }
.dot.str { background: #d9534f; }
.dot.dex { background: #4caf50; }
.dot.int { background: #4a8fe0; }
.dot.none { background: #c8c8c8; }
.gpk-list { list-style: none; margin: 0; padding: 0; max-height: 15em; overflow-y: auto; }
.gpk-list li { display: flex; align-items: center; gap: 0.5em; padding: 0.28em 0.45em; border-radius: 0.3em; cursor: pointer; font-size: var(--fs-sm); }
.gpk-list li.cur { background: color-mix(in srgb, var(--gold) 16%, transparent); }
.gpk-list li.taken { opacity: 0.4; cursor: default; }
.gpk-list .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-0); }
.gpk-list .alt { margin-left: 0.5em; font-size: var(--fs-2xs); color: var(--ink-3); }
.gpk-list .lv { flex: none; font-size: var(--fs-2xs); color: var(--ink-3); font-variant-numeric: tabular-nums; }
.gpk-list .tag { flex: none; font-size: var(--fs-2xs); color: var(--ink-3); }
.gpk-list .tag.tf { padding: 0 0.35em; border-radius: 0.25em; color: #c8b8ff; background: rgb(200 184 255 / 0.12); }
.gpk-list li.empty { cursor: default; color: var(--ink-3); font-size: var(--fs-xs); }
.gpk-more { font-size: var(--fs-2xs); color: var(--ink-3); padding: 0 0.3em; }
</style>

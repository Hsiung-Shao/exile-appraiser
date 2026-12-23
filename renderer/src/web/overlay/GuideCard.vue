<!--
  章節助手小卡(2026-12-06;資料 data/<遊戲>/campaign/guide.json。PoE1:步驟順序來自 exile-leveling(MIT)、名稱與獎勵來自 GGPK;
  PoE2:使用者提供的繁中攻略(scripts/poe2-campaign/route.txt)、區域名 / 章名來自 GGPK,沒有任務獎勵 / 流派計畫 / 職業列)。
  - 顯示目前區域塊的步驟(Client.txt 進入區域自動換;guide-state.ts),交付任務的步驟下方列獎勵(天賦點 / 洗點 / 屬性 / 依職業的寶石)。
  - 平常點擊穿透;懸浮選單開著(prop `interactive`)時可拖曳、出現 上一區 / 下一區 / 章節選單。做法同 TimerWidget.vue。
  - 位置 `campaignGuide.pos`(overlay 比例;放開才寫);null = 畫面右上。顯示中寫 `overlayLayers.guide`(30.4 閒置隱藏)、回報 OCR 遮罩(來源 guide)。
  - 2026-12-11:懸浮選單開著時右下角有縮放把手(overlay-scale.ts;拖曳 = 改 `fontSize`,整張小卡用 em 排版所以等比例縮放;雙擊回預設)。
    PoE2 有區域等級資料(第 1–4 章)時,標題下一行顯示區域等級 / 建議等級(角色等級低於建議 / 最低時變色),下一站也帶建議等級。
  - 2026-12-11:「➞ 前往 X」的區域名與下一站加底線,懸浮選單開著時滑上去顯示區域小視窗(AreaPeek.vue;1 / 2 代都有)。
  - 2026-12-23 三種樣子:完整(原本的內容 + 每步前面的勾選框)、簡易(`campaignGuide.mode` = 'simple':這一區的待辦清單 + 建議等級)、
    縮成一行(`collapsed`,熱鍵或右上「－」;擋到倉庫 / 背包時用)。打勾由 Client.txt 自動判斷(guide-todo.ts),懸浮選單開著時可手動點。
  - 不送任何輸入。
-->
<template>
  <div v-if="visible" ref="el" class="gd" :class="{ movable: interactive, dragging, mono: !config.campaignGuide.colored, mini: collapsed }" :style="{ left: place.left + 'px', top: place.top + 'px', fontSize: fontPx + 'px' }"
    data-guide="card" :title="interactive ? t('ppz.guide.drag') : undefined"
    @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp">
    <div class="gd-head">
      <span class="gd-act">{{ actText(act) }}</span>
      <span class="gd-area" data-guide="area">{{ areaName }}</span>
      <span v-if="todos.length" class="gd-count" data-guide="todo-count">{{ todos.filter(x => x.done).length }}/{{ todos.length }}</span>
      <button v-if="interactive" type="button" class="gd-fold" data-action="guide-toggle" :aria-expanded="!collapsed" :aria-label="t(collapsed ? 'ppz.guide.expand' : 'ppz.guide.collapse')" :title="t(collapsed ? 'ppz.guide.expand' : 'ppz.guide.collapse')"
        @pointerdown.stop @click="guideAction('toggle')"><i class="fas" :class="collapsed ? 'fa-plus' : 'fa-minus'" aria-hidden="true"></i></button>
    </div>
    <!-- 兩個角色以上才標:進度與打勾是哪一隻的(自動認,認錯可在這裡改) -->
    <div v-if="guideChars.length > 1 && charLabel && !collapsed" class="gd-who" data-guide="char">
      <select v-if="interactive" :value="guideChar?.id" data-action="guide-char" :aria-label="t('ppz.guide.char')" @pointerdown.stop @change="pickGuideChar(($event.target as HTMLSelectElement).value)">
        <option v-for="c in guideChars" :key="c.id" :value="c.id">{{ charText(c) }}</option>
      </select>
      <template v-else>{{ charLabel }}</template>
    </div>
    <template v-if="!collapsed">
    <div v-if="lvLine" class="gd-lv" :class="lvLine.tone" data-guide="area-level" :data-tone="lvLine.tone">{{ lvLine.text }}</div>
    <div v-if="offRoute" class="gd-off" data-guide="off-route">{{ t('ppz.guide.off_route', { area: offRoute }) }}</div>
    <template v-if="simple">
      <ul v-if="todos.length" class="gd-todos" data-guide="todos">
        <li v-for="x in todos" :key="x.key" class="gd-todo" :class="[x.k, { done: x.done }]" :data-todo="x.key">
          <button type="button" class="gd-box" role="checkbox" :aria-checked="x.done" :aria-label="x.label" :tabindex="interactive ? 0 : -1" data-action="guide-todo"
            @pointerdown.stop @click="setGuideTodo([x.key], !x.done)" />
          <span class="gd-todo-text" :class="{ 'gd-todo-click': interactive }" @pointerdown.stop @click="interactive && setGuideTodo([x.key], !x.done)"><span v-if="x.k === 'perm'" class="gd-star" :title="t('ppz.guide.todo_perm')">★ </span><span
            v-for="(y, n) in x.parts" :key="n" :class="y.k ? `k-${y.k}` : undefined">{{ y.k === 'waypoint' ? `【${y.text}】` : y.text }}</span><span v-if="x.k === 'opt'" class="gd-opt"> {{ t('ppz.guide.todo_opt') }}</span></span>
        </li>
      </ul>
      <div v-else class="gd-text gd-none" data-guide="no-todo">{{ t('ppz.guide.todo_none') }}</div>
    </template>
    <template v-else>
    <ol class="gd-steps">
      <li v-for="s in rows" :key="`${s.act}-${s.i}`" class="gd-step" :class="{ done: s.done }" :data-step="`${s.act}-${s.i}`">
        <button v-if="s.todoKeys.length" type="button" class="gd-box in-step" role="checkbox" :aria-checked="s.done" :aria-label="[s.parts, ...s.list].map(l => l.map(x => x.text).join('')).join(' ')" :tabindex="interactive ? 0 : -1" data-action="guide-step-done"
          @pointerdown.stop @click="setGuideTodo(s.todoKeys, !s.done)" />
        <div v-if="s.parts.some(x => x.text)" class="gd-text" :class="{ move: s.move, warn: s.warn }" :data-warn="s.warn ? '' : undefined"><span v-if="s.warn" class="gd-warn-icon" aria-hidden="true">⚠ </span><span v-for="(x, n) in s.parts" :key="n" :class="[x.k ? `k-${x.k}` : undefined, { 'gd-place': x.area }]" :data-kind="x.k" :data-area="x.area"
          @mouseenter="x.area && peekAt(x.area, $event)" @mouseleave="x.area && peekOff()">{{ x.k === 'waypoint' ? `【${x.text}】` : x.text }}</span></div>
        <!-- 2026-12-11 PoE2 1.0 第 5、6 章還沒有攻略:空白步驟顯示「目前暫無攻略」 -->
        <div v-else class="gd-text gd-none" data-guide="no-guide">{{ t('ppz.guide.no_guide') }}</div>
        <!-- 要選一個 / 要找齊幾樣的:一項一行(2026-12-23 使用者要求) -->
        <ul v-if="s.list.length" class="gd-list" :class="{ warn: s.warn }" data-guide="list">
          <li v-for="(l, k) in s.list" :key="k"><span v-for="(x, n) in l" :key="n" :class="x.k ? `k-${x.k}` : undefined">{{ x.text }}</span></li>
        </ul>
        <div v-if="s.reward" class="gd-reward" data-guide="reward">
          <span v-if="s.reward.skill" class="gd-pill gold">{{ t('ppz.guide.skill_points', { n: s.reward.skill }) }}</span>
          <span v-if="s.reward.respec" class="gd-pill">{{ t('ppz.guide.respec_points', { n: s.reward.respec }) }}</span>
          <span v-for="st in s.reward.stats" :key="st" class="gd-pill">{{ st }}</span>
          <div v-if="s.gems && s.gems.take.length" class="gd-items gd-take" data-guide="gem-take">{{ t('ppz.guide.gem_take', { name: s.gems.take.join(t('ppz.guide.sep')) }) }}</div>
          <div v-else-if="s.reward.items === null && s.hasItems" class="gd-items muted">{{ t('ppz.guide.class_unknown') }}</div>
          <div v-else-if="s.reward.items && s.reward.items.length" class="gd-items" data-guide="items">
            {{ t('ppz.guide.pick_one') }}{{ s.reward.items.map(x => x.name).join(t('ppz.guide.sep')) }}
          </div>
        </div>
        <!-- 寶石計畫:交完任務向商人買(懸浮選單開著時可複製商人搜尋框用的字串) -->
        <div v-for="b in s.gems?.buy ?? []" :key="b.npc" class="gd-buy" data-guide="gem-buy">
          <span>{{ t('ppz.guide.gem_buy', { npc: b.npc, list: b.names.join(t('ppz.guide.sep')) }) }}</span>
          <template v-if="interactive">
            <button v-for="(q, n) in b.search" :key="n" type="button" class="gd-copy" data-action="guide-gem-copy" :title="q"
              @pointerdown.stop @click="copy(q)">{{ copied === q ? t('ppz.guide.gem_copied') : t('ppz.guide.gem_copy') }}{{ b.search.length > 1 ? ` ${n + 1}` : '' }}</button>
          </template>
        </div>
        <!-- 社群提示(exile-leveling #sub;繁中句型在 scripts/sync-campaign-guide.mjs HINT_TEMPLATES) -->
        <ul v-if="config.campaignGuide.hints && s.sub" class="gd-sub" data-guide="hints">
          <li v-for="(h, k) in s.sub" :key="k" :class="{ dir: h.dir }" :title="h.dir ? t('ppz.guide.dir_note') : undefined"
            :data-dir="h.dir ? '' : undefined"><span v-if="h.dir" class="gd-approx" aria-hidden="true">≈ </span>{{ pickText(h, lang) }}</li>
        </ul>
      </li>
    </ol>
    <!-- 拓荒流派計畫:換技能提示(進到階段的那一區塊顯示)/ 目前技能 / 下次換技能 -->
    <div v-if="planView" class="gd-plan" :class="{ change: planView.change }" data-guide="plan">
      <div class="gd-plan-head">{{ planView.change ? t('ppz.guide.plan.change') : t('ppz.guide.plan.current') }}<span v-if="planView.title">:{{ planView.title }}</span></div>
      <!-- 2026-12-06 使用者要求:技能以串法為單位顯示 —— 每串一塊:名稱 + 孔數 / 主動技能 / 輔助 -->
      <div v-for="(l, n) in planView.links" :key="n" class="gd-link" :class="{ fresh: l.fresh }" data-guide="plan-link">
        <div class="gd-link-head">
          <span class="gd-link-lbl">{{ l.label || t('ppz.guide.plan.link_n', { n: n + 1 }) }}</span>
          <span class="gd-link-n">{{ t('ppz.guide.plan.link_sockets', { n: l.size }) }}</span>
          <span v-if="l.fresh" class="gd-link-new">{{ t('ppz.guide.plan.new_link') }}</span>
        </div>
        <div v-if="l.main" class="gd-link-main"><span class="gd-dot" :class="l.main.attr" aria-hidden="true" /><span class="gd-gem main" :class="{ added: l.main.added }">{{ l.main.name }}</span></div>
        <div v-if="l.sup.length" class="gd-link-sup">
          <span v-for="(x, m) in l.sup" :key="m" class="gd-gem" :class="{ added: x.added }"><span class="gd-dot" :class="x.attr" aria-hidden="true" />{{ x.name }}</span>
        </div>
      </div>
      <div v-for="x in planView.transfig" :key="x.gem" class="gd-transfig" data-guide="plan-transfig">{{ t('ppz.guide.plan.transfig_line', { font: x.font, from: x.from, to: x.to }) }}</div>
      <div v-if="planView.removed.length" class="gd-removed" data-guide="plan-removed">{{ t('ppz.guide.plan.remove') }}:{{ planView.removed.join(t('ppz.guide.sep')) }}</div>
      <div v-for="(nt, n) in planView.notes" :key="'n' + n" class="gd-note" :class="{ warn: nt.warn }" data-guide="plan-note">{{ nt.warn ? '⚠ ' : '' }}{{ nt.text }}</div>
    </div>
    <!-- 迷你地圖(2026-12-09;PoE2 2026-12-23 起):目前區域與下一站放大顯示 -->
    <div v-if="mini" class="gd-mini" data-guide="mini-map">
      <act-map :map="mini.map" :panel="mini.panel" :marks="mini.marks" :view="mini.view" :lang="lang" :order="mini.order" :current="mini.cur" :next="mini.next" labels="marked" />
    </div>
    <div v-if="nextChange" class="gd-next-change" data-guide="plan-next">{{ t('ppz.guide.plan.next_change', { where: nextChange }) }}</div>
    <div v-if="nextName" class="gd-next" data-guide="next-stop">{{ nextLine[0] }}<span class="gd-place" data-guide="next-place" :data-area="guideNextStop?.area"
      @mouseenter="guideNextStop && peekAt(guideNextStop.area, $event)" @mouseleave="peekOff()">{{ nextRec ? nextName.slice(0, -nextRec.length) : nextName }}</span>{{ nextRec }}{{ nextLine[1] }}</div>
    </template>
    <area-peek v-if="peek && interactive" :area="peek.area" :lang="lang" :anchor="peek.anchor" :card="peek.card" />
    <div v-if="!poe2 && !simple" class="gd-foot">
      <span data-guide="class">{{ classLine }}</span>
    </div>
    <div v-if="interactive" class="gd-ctrl">
      <button type="button" class="gd-btn" data-action="guide-prev" :aria-label="t('ppz.guide.prev')" :title="t('ppz.guide.prev')"
        @pointerdown.stop @click="guideAction('prev')"><i class="fas fa-chevron-left" aria-hidden="true"></i></button>
      <select class="gd-sel" data-action="guide-act" :aria-label="t('ppz.guide.jump_act')" :value="act" @pointerdown.stop
        @change="guideJumpAct(Number(($event.target as HTMLSelectElement).value))">
        <option v-for="n in actList" :key="n" :value="n">{{ actText(n) }}</option>
      </select>
      <button type="button" class="gd-btn" data-action="guide-next" :aria-label="t('ppz.guide.next')" :title="t('ppz.guide.next')"
        @pointerdown.stop @click="guideAction('next')"><i class="fas fa-chevron-right" aria-hidden="true"></i></button>
      <button type="button" class="gd-btn gd-mode" data-action="guide-mode" @pointerdown.stop @click="config.campaignGuide.mode = simple ? 'full' : 'simple'">{{ t(simple ? 'ppz.guide.mode_full' : 'ppz.guide.mode_simple') }}</button>
    </div>
    </template>
    <div v-if="interactive && !collapsed" class="ov-resize" data-action="guide-resize" :title="t('ppz.overlay_resize')" :aria-label="t('ppz.overlay_resize')"
      @pointerdown="rs.onDown" @pointermove="rs.onMove" @pointerup="rs.onUp" @pointercancel="rs.onUp" @dblclick.stop="config.campaignGuide.fontSize = GUIDE_FONT_DEFAULT"></div>
    <div v-if="rs.draft.value != null" class="ov-scale-tip" data-guide="scale-tip">{{ fontPx }} px</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '../Config'
import { overlayLayers } from './overlay-content'
import { overlayPlace, overlayPosOf } from './float-menu-geom'
import { Host } from '../background/IPC'
import { actName, areaLabel, areaLevel, areaParamId, filterReward, gemLabel, gemSearchStrings, levelTone, pickText, questReward, stepKey, stepList, stepParts } from '../../../../core/src/campaign/guide'
import { GUIDE_FONT_DEFAULT, GUIDE_FONT_MAX, GUIDE_FONT_MIN } from './guide-config'
import { useScaleHandle } from './overlay-scale'
import { isPoe2Guide, guideAction, guideActive, guideBlock, guideData, guideGemPlan, guideJumpAct, guideLang, guideNextStop, guideOffRoute, guidePlan, guidePlanStage, guideStageBanner, guideSteps, loadGuideData, campaignMaps, loadCampaignMaps } from './guide-state'
import { guideBlockTodos, guideChar, guideChars, pickGuideChar, setGuideTodo } from './guide-todo'
import type { GuideChar } from '../../../../core/src/campaign/chars'
import { fitView, pinOfArea, pinOrder, zoomOpt } from '../../../../core/src/campaign/map'
import ActMap from './ActMap.vue'
import AreaPeek from './AreaPeek.vue'
import { stageDiff } from '../../../../core/src/campaign/plan'

const props = defineProps<{ interactive: boolean }>()
const { t } = useI18n()
const config = AppConfig()

const active = computed(() => guideActive())
watch(active, (on) => { if (on) void loadGuideData() }, { immediate: true })

const lang = computed(() => guideLang())
const block = computed(() => guideBlock.value)
const act = computed(() => block.value[0]?.act ?? 1)
const poe2 = computed(() => guideData.value != null && isPoe2Guide())
/** 章名:資料有 GGPK 章名(PoE2)就用,否則「第 N 章」 */
const actText = (n: number) => actName(guideData.value, n, lang.value) ?? t('ppz.guide.act', { n })
const actList = computed(() => guideData.value?.acts.map(a => a.act) ?? [])
const areaName = computed(() => {
  const g = guideData.value
  const a = block.value[0]?.step.area
  return g && a ? areaLabel(g, a, lang.value) : ''
})
const nextName = computed(() => {
  const g = guideData.value
  const n = guideNextStop.value
  if (!g || !n || !config.campaignGuide.nextStop) return ''
  const name = areaLabel(g, n.area, lang.value)
  // 下一站的建議等級(有資料才加)
  const lv = config.campaignGuide.areaLevel ? areaLevel(g, n.area) : null
  const rec = lv?.rec != null ? t('ppz.guide.rec_short', { n: lv.rec }) : ''
  return (n.act !== act.value ? `${actText(n.act)} ${name}` : name) + rec
})
/** 下一站要加底線的只有地名(建議等級不算) */
const nextRec = computed(() => {
  const g = guideData.value
  const n = guideNextStop.value
  const lv = g && n && config.campaignGuide.areaLevel ? areaLevel(g, n.area) : null
  return lv?.rec != null ? t('ppz.guide.rec_short', { n: lv.rec }) : ''
})
/** 目前區域的等級列(PoE1 只有區域等級;PoE2 建議 / 最低等級只有第 1–4 章;沒有資料 / 關掉 = null) */
const lvLine = computed(() => {
  const g = guideData.value
  const a = block.value[0]?.step.area
  if (!g || !a || !config.campaignGuide.areaLevel) return null
  const lv = areaLevel(g, a)
  if (!lv) return null
  const parts = [t('ppz.guide.area_level', { n: lv.lv })]
  if (lv.rec != null) parts.push(t('ppz.guide.rec_level', { n: lv.rec }))
  if (lv.min != null && lv.min !== lv.rec) parts.push(t('ppz.guide.min_level', { n: lv.min }))
  return { text: parts.join(' · '), tone: levelTone(lv, config.campaignGuide.charLevel) }
})
const offRoute = computed(() => {
  const g = guideData.value
  const a = guideOffRoute.value
  return g && a ? areaLabel(g, a, lang.value) : ''
})

// 迷你地圖:設定開著;以目前區域為中心,下一站在同一章就一起框進來
// 地名懸停小視窗也要用(2026-12-11):一律載入,迷你地圖關著也一樣
watch(() => active.value && config.game, (on) => { if (on) void loadCampaignMaps() }, { immediate: true })
const mini = computed(() => {
  const m = campaignMaps.value
  if (!m || !config.campaignGuide.miniMap) return null
  const a = act.value
  const map = m.acts[a]
  const cur = pinOfArea(map, block.value[0]?.step.area)
  if (!map || !cur) return null
  const n = guideNextStop.value
  const next = n && n.act === a ? pinOfArea(map, n.area) : null
  const pts = next && next !== cur ? [cur, next] : [cur]
  return {
    map,
    panel: m.panel,
    marks: isPoe2Guide(),
    view: fitView(pts, m.panel, { aspect: 2, ...zoomOpt(m, 'mini') }),
    order: pinOrder(map, guideSteps.value, a),
    cur: cur.id,
    next: next && next !== cur ? next.id : null
  }
})

const simple = computed(() => config.campaignGuide.mode === 'simple')
const collapsed = computed(() => config.campaignGuide.collapsed)
const charText = (c: GuideChar) => [c.name ?? t(c.fresh ? 'ppz.guide.char_new' : 'ppz.guide.char_unknown'), c.level ? `Lv ${c.level}` : ''].filter(Boolean).join(' · ')
const charLabel = computed(() => guideChar.value ? charText(guideChar.value) : '')
/** 這一區的待辦(簡易版清單、標題的完成數);PoE1 沒有短句 = 步驟本身 */
const todos = computed(() => {
  const g = guideData.value
  if (!g) return []
  return guideBlockTodos.value.map(it => {
    const s = guideSteps.value[it.idx]
    const parts: Array<{ text: string, k?: string }> = it.text ? [{ text: pickText(it.text, lang.value) }] : stepParts(g, s.step, lang.value)
    return { ...it, parts, label: parts.map(x => x.text).join('') }
  })
})

const rows = computed(() => {
  const g = guideData.value
  if (!g) return []
  const c = config.campaignGuide
  return block.value.map(s => {
    const hasItems = !!(s.step.q && g.quests[s.step.q.id]?.offers)
    const reward = c.rewards && s.step.q ? filterReward(questReward(g, s.step.q, c.cls, lang.value), c.rewardKinds, hasItems) : null
    const plan = guideGemPlan.value?.steps.get(stepKey(s))
    const gems = plan && {
      take: plan.take.map(k => gemLabel(g, k, lang.value)),
      buy: plan.buy.map(b => {
        const names = b.gems.map(k => gemLabel(g, k, lang.value))
        return { npc: g.npcs[b.npc] ? pickText(g.npcs[b.npc], lang.value) : b.npc, names, search: gemSearchStrings(names) }
      })
    }
    const mine = guideBlockTodos.value.filter(x => guideSteps.value[x.idx] === s)
    return {
      act: s.act,
      i: s.i,
      todoKeys: mine.map(x => x.key),
      done: mine.length > 0 && mine.every(x => x.done),
      parts: placeParts(g, s),
      list: stepList(g, s.step, lang.value),
      move: s.step.t.startsWith('➞') || s.step.t === '{waypoint}' || s.step.t === '{logout}',
      warn: s.step.warn === true,
      reward,
      hasItems,
      gems,
      sub: c.dirHints ? s.step.sub : s.step.sub?.filter(h => !h.dir)
    }
  })
})

/** 步驟文字切段;區域參數(PoE1「➞ 前往 X」)帶區域 id = 底線 + 懸停小視窗 */
function placeParts (g: NonNullable<typeof guideData.value>, s: (typeof block.value)[number]) {
  const parts: Array<{ text: string, k?: string, area?: string }> = stepParts(g, s.step, lang.value)
  const areaParams = s.step.p.filter(p => p.k === 'area')
  if (!areaParams.length) return parts
  const steps = guideSteps.value
  const idx = steps.findIndex(x => x.act === s.act && x.i === s.i)
  for (const x of parts) {
    if (x.k !== 'area') continue
    const p = areaParams.find(q => pickText(q, lang.value) === x.text)
    const id = p ? areaParamId(g, steps, idx, p) : null
    if (id) x.area = id
  }
  return parts
}

// 地名懸停小視窗(2026-12-11):只有小卡可互動(懸浮選單開著)時收得到滑鼠
const peek = shallowRef<{ area: string, anchor: { top: number, bottom: number }, card: { left: number, right: number } } | null>(null)
function peekAt (area: string, e: MouseEvent) {
  if (!props.interactive || dragging.value) return
  const a = (e.currentTarget as HTMLElement).getBoundingClientRect?.()
  const c = el.value?.getBoundingClientRect?.()
  if (!a || !c) return
  peek.value = { area, anchor: { top: a.top, bottom: a.bottom }, card: { left: c.left, right: c.right } }
}
function peekOff () { peek.value = null }
watch(() => props.interactive, (on) => { if (!on) peek.value = null })
watch(() => block.value[0], () => { peek.value = null })
/** 「下一站:{area}」切成前後兩段,地名另外畫(要加底線) */
const nextLine = computed(() => {
  const marker = '\u0000'
  const [a, b = ''] = t('ppz.guide.next_stop', { area: marker }).split(marker)
  return [a, b]
})

const planView = computed(() => {
  const g = guideData.value
  const plan = guidePlan.value
  const st = guidePlanStage.value
  if (!g || !plan || !st || st.cur < 0) return null
  const stage = plan.stages[st.cur]
  const change = guideStageBanner.value != null
  if (!change && !config.campaignGuide.planShowCurrent) return null
  const diff = stageDiff(plan, st.cur)
  const name = (k: string) => gemLabel(g, k, lang.value)
  const gem = (k: string) => ({ name: name(k), attr: g.gems[k]?.attr ?? 'none', added: change && diff.add.includes(k) })
  const L = lang.value
  return {
    change,
    title: stage.title,
    links: stage.links.filter(l => l.gems.length).map(l => {
      // 主動技能 = 第一顆不是輔助的;其餘依序當輔助(編輯器會把主動技能放第一個,舊資料也照這個規則)
      const mi = l.gems.findIndex(k => !g.gems[k]?.support)
      const gs = l.gems.map(gem)
      return {
        label: l.label,
        size: l.gems.length,
        main: mi >= 0 ? gs[mi] : null,
        sup: gs.filter((_, i) => i !== mi),
        fresh: change && gs.every(x => x.added)
      }
    }),
    // 這一階段新加的變異寶石:先拿原本那顆,到神聖之泉變異
    transfig: change && g.gemLabels
      ? diff.add.filter(k => g.gems[k]?.alt).map(k => ({ gem: k, font: pickText(g.gemLabels!.divineFont, L), from: name(g.gems[k].alt!), to: name(k) }))
      : [],
    // 拿去變異的原本寶石不算「拿掉」(上面的神聖之泉那行已經寫了)
    removed: change ? diff.remove.filter(k => !diff.add.some(a => g.gems[a]?.alt === k)).map(name) : [],
    notes: change ? stage.notes : []
  }
})
const nextChange = computed(() => {
  const g = guideData.value
  const plan = guidePlan.value
  const st = guidePlanStage.value
  if (!g || !plan || !st || st.next < 0) return ''
  const s = plan.stages[st.next]
  const parts: string[] = []
  if (s.at.area) {
    const a = g.acts.find(x => x.steps.some(y => y.area === s.at.area))
    parts.push(`${a ? actText(a.act) + ' ' : ''}${areaLabel(g, s.at.area, lang.value)}`)
  }
  if (s.at.level != null) parts.push(t('ppz.guide.plan.lv', { n: s.at.level }))
  return [parts.join(' · '), s.title].filter(Boolean).join(t('ppz.guide.sep'))
})

// 複製商人搜尋字串(只寫剪貼簿,不送任何按鍵)
const copied = shallowRef<string | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
async function copy (q: string) {
  try {
    await navigator.clipboard.writeText(q)
    copied.value = q
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copied.value = null }, 1500)
  } catch (e) { console.warn('[guide] 複製失敗', e) }
}

const classLine = computed(() => {
  const g = guideData.value
  const c = config.campaignGuide
  if (!c.cls) return t('ppz.guide.class_none')
  const name = g?.classes[c.cls] ? pickText(g.classes[c.cls], lang.value) : c.cls
  return c.charName ? t('ppz.guide.class_char', { cls: name, name: c.charName }) : t('ppz.guide.class_only', { cls: name })
})

const visible = computed(() => active.value && guideData.value != null && block.value.length > 0)
watch(visible, (v) => { overlayLayers.guide = v }, { immediate: true })

const view = shallowRef({ w: window.innerWidth, h: window.innerHeight })
const onResize = () => { view.value = { w: window.innerWidth, h: window.innerHeight } }
window.addEventListener('resize', onResize)

const el = shallowRef<HTMLElement | null>(null)
const size = shallowRef({ w: 300, h: 180 })
const measure = () => {
  const r = el.value?.getBoundingClientRect?.()
  if (r && r.width > 0 && r.height > 0 && (r.width !== size.value.w || r.height !== size.value.h)) size.value = { w: r.width, h: r.height }
}
let ro: ResizeObserver | null = null
watch(el, (node) => {
  ro?.disconnect()
  ro = null
  if (!node) return
  measure()
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(measure); ro.observe(node) }
}, { flush: 'post' })

// 拖曳:草稿 > 存的位置 > 右上預設;放開才寫設定
const draft = shallowRef<{ left: number, top: number } | null>(null)
const dragging = shallowRef(false)
let grab = { dx: 0, dy: 0, id: -1 }
const place = computed(() => draft.value ??
  overlayPlace(config.campaignGuide.pos, view.value, size.value, { left: view.value.w - size.value.w - Math.round(view.value.w * 0.02), top: Math.round(view.value.h * 0.12) }))
function onDown (e: PointerEvent) {
  if (!props.interactive || e.button !== 0) return
  measure()
  grab = { dx: e.clientX - place.value.left, dy: e.clientY - place.value.top, id: e.pointerId }
  dragging.value = true
  try { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId) } catch { /* 合成事件沒有對應的指標 */ }
  e.preventDefault()
}
function onMove (e: PointerEvent) {
  if (!dragging.value || e.pointerId !== grab.id) return
  const v = view.value
  draft.value = overlayPlace({ x: (e.clientX - grab.dx) / Math.max(1, v.w), y: (e.clientY - grab.dy) / Math.max(1, v.h) }, v, size.value, { left: 0, top: 0 })
}
function onUp (e: PointerEvent) {
  if (!dragging.value || e.pointerId !== grab.id) return
  dragging.value = false
  if (draft.value) {
    config.campaignGuide.pos = overlayPosOf(draft.value, view.value, size.value)
    console.log(`[guide] 移到 ${config.campaignGuide.pos.x}, ${config.campaignGuide.pos.y}`)
  }
  draft.value = null
}
// OCR 擷取會截到 overlay 自己:回報外框當遮罩(同 TimerWidget)
let maskKey = ''
function reportMask () {
  const r = visible.value ? el.value?.getBoundingClientRect?.() : undefined
  const rects = r && r.width > 0 && r.height > 0 ? [{ x: r.left, y: r.top, w: r.width, h: r.height }] : []
  const viewport = { w: view.value.w, h: view.value.h }
  const key = JSON.stringify([viewport, rects])
  if (key === maskKey) return
  maskKey = key
  Host.scanMask({ source: 'guide', viewport, rects })
}
watch([visible, place, size, view], reportMask, { flush: 'post', immediate: true })

// 縮放把手(拖曳改字級,放開才寫)
const rs = useScaleHandle({
  value: () => config.campaignGuide.fontSize,
  commit: (v) => { config.campaignGuide.fontSize = v; console.log(`[guide] 縮放:字級 ${v} px`) },
  size: () => { measure(); return size.value },
  range: { min: GUIDE_FONT_MIN, max: GUIDE_FONT_MAX, step: 1 }
})
const fontPx = computed(() => rs.draft.value ?? config.campaignGuide.fontSize)

watch(() => props.interactive, (on) => { if (!on) { dragging.value = false; draft.value = null; rs.cancel() } })

onUnmounted(() => {
  ro?.disconnect()
  window.removeEventListener('resize', onResize)
  overlayLayers.guide = false
  if (maskKey) Host.scanMask({ source: 'guide', viewport: { w: view.value.w, h: view.value.h }, rects: [] })
})
</script>

<style scoped>
.gd {
  position: fixed;
  z-index: 40;
  width: 21em;
  max-height: 70vh;
  overflow: hidden;
  padding: 0.45em 0.6em 0.5em;
  border-radius: 0.45em;
  background: color-mix(in srgb, #0b0d10 76%, transparent);
  color: #f2efe6;
  pointer-events: none;
  user-select: none;
  /* 字級由設定 campaignGuide.fontSize 以 inline style 給 */
}
.gd.movable { pointer-events: auto; cursor: grab; outline: 1px dashed color-mix(in srgb, var(--gold, #c9a14a) 70%, transparent); }
.gd.movable.dragging { cursor: grabbing; }
.gd-head { display: flex; align-items: baseline; gap: 0.5em; padding-bottom: 0.25em; border-bottom: 1px solid rgb(255 255 255 / 0.12); }
.gd-act { color: var(--gold, #d8aa4b); font-weight: 600; white-space: nowrap; }
.gd-area { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gd-lv { margin-top: 0.15em; font-size: 0.82em; color: #c9d6e8; }
.gd-lv.under { color: #e8c35a; }
.gd-lv.low { color: #ff8f80; font-weight: 600; }
.gd.mono .gd-lv { color: inherit; }
.gd-off { margin-top: 0.25em; font-size: 0.85em; color: #e8b04a; }
.gd-text.gd-none { color: #9aa4b2; font-style: italic; }
.gd-steps { list-style: none; margin: 0.25em 0 0; padding: 0; }
.gd-step { padding: 0.16em 0; }
.gd-step + .gd-step { border-top: 1px solid rgb(255 255 255 / 0.06); }
.gd-who { margin-top: 0.15em; font-size: 0.82em; color: #b6bcc6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gd-who select { max-width: 100%; height: 1.9em; padding: 0 0.3em; border-radius: 0.3em; background: rgb(29 29 29 / 0.86); color: #fff; }
.gd-count { margin-left: auto; font-size: 0.85em; opacity: 0.8; font-variant-numeric: tabular-nums; }
.gd-fold { flex: none; align-self: center; width: 1.7em; height: 1.5em; border-radius: 0.3em; background: rgb(29 29 29 / 0.86); color: #fff; font-size: 0.8em; line-height: 1; }
.gd-count + .gd-fold { margin-left: 0; }
.gd-fold { margin-left: auto; }
.gd-fold:hover { background: rgb(60 60 60 / 0.9); }
/* 縮成一行:寬度跟內容走,盡量不擋倉庫 / 背包 */
.gd.mini { width: max-content; max-width: 21em; padding: 0.2em 0.5em; }
.gd.mini .gd-head { padding-bottom: 0; border-bottom: 0; }
/* 待辦勾選框:平常只顯示(小卡點擊穿透),懸浮選單開著時可點 */
.gd-box { flex: none; position: relative; width: 0.95em; height: 0.95em; margin-top: 0.22em; padding: 0; border: 1px solid rgb(255 255 255 / 0.55); border-radius: 0.2em; background: rgb(0 0 0 / 0.25); }
.gd-box[aria-checked='true'] { border-color: #6fcf7c; background: #3f9e4d; }
.gd-box[aria-checked='true']::after { content: ''; position: absolute; left: 0.27em; top: 0.06em; width: 0.24em; height: 0.5em; border: solid #fff; border-width: 0 0.13em 0.13em 0; transform: rotate(45deg); }
.gd.movable .gd-box { cursor: pointer; }
.gd.movable .gd-box:hover { border-color: #fff; }
.gd-todos { list-style: none; margin: 0.3em 0 0; padding: 0; }
.gd-todo { display: flex; gap: 0.45em; padding: 0.1em 0; }
.gd-todo-text { min-width: 0; }
.gd-todo-click { cursor: pointer; }
.gd-star { color: var(--gold, #d8aa4b); }
.gd-todo.perm .gd-todo-text { font-weight: 600; }
.gd-todo.opt .gd-todo-text { color: #b6bcc6; }
.gd-opt { margin-left: 0.3em; font-size: 0.82em; opacity: 0.75; }
.gd-todo.done .gd-todo-text { opacity: 0.5; text-decoration: line-through; }
.gd-box.in-step { float: left; margin-right: 0.4em; }
.gd-step.done > :not(.gd-box) { opacity: 0.5; }
.gd-text.move { color: #c9d6e8; }
.gd-text.warn, .gd-list.warn { color: #ffb35c; }
.gd-list { list-style: disc; margin: 0.05em 0 0.1em 0.35em; padding-left: 1.25em; }
.gd-list li { padding: 0.04em 0; }
.gd-list li::marker { color: rgb(255 255 255 / 0.55); }
/* 2026-12-06 分色(參考 PoeAreaHint 的分層):要殺的紅、要拿的綠、傳送點藍(加【】)、任務金、區域淡紫、下一站橘;.mono = 單色 */
.gd .k-kill { color: #ff8f80; }
.gd .k-item { color: #9be39b; }
.gd .k-waypoint { color: #8fd3ff; }
.gd .k-quest { color: var(--gold, #d8aa4b); }
.gd .k-area, .gd .k-trial { color: #c8b8ff; }
/* 2026-12-07 PoE2:天賦點金黃、精魂紫紅、技能 / 輔助寶石青綠(遊戲裡寶石名的顏色) */
.gd .k-passive { color: #ffd76e; }
.gd .k-spirit { color: #f39cff; }
.gd .k-gem { color: #4fd8c8; }
.gd-mini { margin-top: 0.35em; font-size: 0.82em; }
.gd-next { margin-top: 0.3em; color: #ffb36b; font-size: 0.95em; }
/* 地名(懸浮選單開著時滑上去看小視窗) */
.gd-place { text-decoration: underline; text-decoration-style: dotted; text-underline-offset: 0.18em; text-decoration-thickness: 1px; }
.gd.movable .gd-place { cursor: help; text-decoration-style: solid; }
.gd.mono .gd-text, .gd.mono .gd-text span, .gd.mono .gd-list, .gd.mono .gd-list span, .gd.mono .gd-todo-text span, .gd.mono .gd-next { color: inherit; }
.gd-reward { display: flex; flex-wrap: wrap; gap: 0.25em; margin: 0.15em 0 0 0.6em; font-size: 0.88em; }
.gd-pill { padding: 0 0.4em; border-radius: 0.3em; background: rgb(255 255 255 / 0.1); }
.gd-pill.gold { color: var(--gold, #d8aa4b); }
.gd-items { flex-basis: 100%; opacity: 0.9; }
.gd-take { color: #9be39b; }
.gd-buy { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3em; margin: 0.12em 0 0 0.6em; font-size: 0.88em; color: #b8e6b8; }
.gd.mono .gd-take, .gd.mono .gd-buy { color: inherit; }
.gd-copy { padding: 0 0.45em; border-radius: 0.3em; background: rgb(29 29 29 / 0.86); color: #fff; font-size: 0.9em; }
.gd-copy:hover { background: rgb(60 60 60 / 0.9); }
.gd-sub li.dir { font-style: italic; }
.gd-approx { opacity: 0.7; }
.gd-plan { margin-top: 0.3em; padding: 0.25em 0.4em; border-radius: 0.3em; background: rgb(255 255 255 / 0.06); font-size: 0.92em; }
.gd-plan.change { background: color-mix(in srgb, var(--gold, #d8aa4b) 22%, transparent); outline: 1px solid color-mix(in srgb, var(--gold, #d8aa4b) 60%, transparent); }
.gd-plan-head { color: var(--gold, #d8aa4b); font-weight: 600; }
.gd-link { margin-top: 0.3em; padding: 0.2em 0.4em 0.25em; border-left: 2px solid rgb(255 255 255 / 0.25); border-radius: 0 0.25em 0.25em 0; background: rgb(0 0 0 / 0.18); }
.gd-link.fresh { border-left-color: #4caf50; }
.gd-link-head { display: flex; align-items: baseline; gap: 0.45em; font-size: 0.85em; opacity: 0.85; }
.gd-link-lbl { font-weight: 600; }
.gd-link-n { opacity: 0.7; }
.gd-link-new { color: #7fd68a; }
.gd-link-main { display: flex; align-items: center; gap: 0.3em; margin-top: 0.1em; }
.gd-link-sup { display: flex; flex-wrap: wrap; gap: 0.2em 0.3em; margin-top: 0.15em; font-size: 0.9em; }
.gd-gem { display: inline-flex; align-items: center; gap: 0.25em; padding: 0 0.35em; border-radius: 0.25em; background: rgb(255 255 255 / 0.1); }
.gd-gem.main { font-weight: 600; background: rgb(255 255 255 / 0.14); }
.gd-gem.added { background: color-mix(in srgb, #4caf50 45%, transparent); }
.gd-dot { flex: none; width: 0.55em; height: 0.55em; border-radius: 50%; background: #c8c8c8; }
.gd-dot.str { background: #e0605c; }
.gd-dot.dex { background: #5cc062; }
.gd-dot.int { background: #5a9cec; }
.gd.mono .gd-dot { display: none; }
.gd-transfig { margin-top: 0.2em; font-size: 0.9em; color: #c8b8ff; }
.gd-removed { margin-top: 0.15em; color: #ff8f80; font-size: 0.92em; }
.gd-note { margin-top: 0.15em; }
.gd-note.warn { color: #ffb36b; font-weight: 600; }
.gd-next-change { margin-top: 0.25em; font-size: 0.88em; color: #c8b8ff; }
.gd.mono .gd-plan-head, .gd.mono .gd-removed, .gd.mono .gd-note.warn, .gd.mono .gd-next-change { color: inherit; }
.gd-sub { list-style: none; margin: 0.1em 0 0 0.6em; padding: 0; font-size: 0.9em; opacity: 0.85; }
.gd-foot { margin-top: 0.3em; font-size: 0.82em; opacity: 0.7; }
.muted { color: #9aa0a6; }
.gd-ctrl { display: flex; justify-content: flex-end; align-items: center; gap: 0.3em; margin-top: 0.35em; }
.gd-btn { width: 2em; height: 2em; border-radius: 0.3em; background: rgb(29 29 29 / 0.86); color: #fff; line-height: 1; }
.gd-btn.gd-mode { width: auto; flex: none; margin-right: 0.8em; padding: 0 0.6em; font-size: 0.9em; white-space: nowrap; }
.gd-btn:hover { background: rgb(60 60 60 / 0.9); }
.gd-sel { height: 2em; border-radius: 0.3em; background: rgb(29 29 29 / 0.86); color: #fff; padding: 0 0.3em; }
/* 2026-12-11 縮放把手(懸浮選單開著時,右下角;overlay-scale.ts) */
.ov-resize { position: absolute; right: 0; bottom: 0; width: 1.1em; height: 1.1em; cursor: nwse-resize; touch-action: none;
  background: linear-gradient(135deg, transparent 50%, color-mix(in srgb, var(--gold, #c9a14a) 85%, transparent) 50%); border-bottom-right-radius: 0.45em; }
.ov-resize:hover { background: linear-gradient(135deg, transparent 45%, var(--gold, #d8aa4b) 45%); }
.ov-scale-tip { position: absolute; right: 1.3em; bottom: 0.2em; padding: 0 0.4em; border-radius: 0.25em; background: rgb(0 0 0 / 0.75); color: #fff; font-size: 0.8em; pointer-events: none; }
</style>

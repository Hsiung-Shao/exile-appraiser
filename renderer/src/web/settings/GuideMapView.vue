<!--
  設定 › 章節助手 › 劇情指南(2026-12-09,使用者提供的參考畫面:選章節 / 區域,左邊整章地圖與節點,右邊這一區要做的事與獎勵,
  滑過節點放大顯示那一區的地圖)。PoE1:底圖與節點 = GGPK 世界面板,data/poe1/campaign/maps/。
  PoE2(2026-12-23):底圖 = 遊戲世界地圖(data/poe2/campaign/maps/);節點標傳送點 / 頭目,右側多一行區域等級 / 傳送點 / 頭目,步驟帶警告與補充;沒有獎勵類型。
  - 節點數字 = 路線第一次到達的順序;金色 = 目前進度、橘框 = 下一站。點節點 / 選單 = 看那一區;「設為目前進度」= 把進度跳到那一塊。
  - 下方偏好設定:小卡迷你地圖、要顯示的獎勵類型(小卡與這頁共用 `campaignGuide.rewardKinds`)。
-->
<template>
  <section class="card gm" data-view="map">
    <div class="gm-top">
      <select class="select sm" :value="act" :aria-label="t('ppz.guide.map.act')" data-setting="guide-map-act" @change="pickAct(Number(($event.target as HTMLSelectElement).value))">
        <option v-for="n in acts" :key="n" :value="n">{{ actText(n) }}</option>
      </select>
      <select class="select sm gm-area" :value="selKey" :aria-label="t('ppz.guide.map.area')" data-setting="guide-map-area" @change="selKey = ($event.target as HTMLSelectElement).value">
        <option v-for="x in entries" :key="x.key" :value="x.key">{{ x.n ? `${x.n}. ` : '' }}{{ x.name }}</option>
      </select>
      <span class="grow" />
      <button v-if="curKey && (act !== curAct || selKey !== curKey)" type="button" class="btn sm" data-action="guide-map-here" @click="gotoCurrent">
        <i class="fas fa-location-crosshairs" aria-hidden="true"></i> {{ t('ppz.guide.map.goto_current') }}</button>
    </div>

    <div class="gm-body" :class="{ stack: poe2 }">
      <div class="gm-map">
        <act-map v-if="actMap && maps" :map="actMap" :panel="maps.panel" :marks="poe2" :view="fullMapView" :lang="lang" :order="order" :current="curPin" :next="nextPin" :selected="selPin"
          :labels="poe2 ? 'all' : 'route'" interactive :broken-text="t('ppz.guide.map.broken')" @select="onPin" @hover="hoverPin = $event" />
        <div v-else class="gm-empty">{{ mapsFailed ? t('ppz.guide.map.broken') : t('ppz.guide.map.loading') }}</div>
        <div class="gm-legend">
          <span><i class="lg cur" aria-hidden="true" />{{ t('ppz.guide.map.you_are_here') }}</span>
          <span><i class="lg nxt" aria-hidden="true" />{{ t('ppz.guide.map.next') }}</span>
          <template v-if="poe2">
            <span><i class="fas fa-skull lg-boss" aria-hidden="true" />{{ t('ppz.guide.peek.boss') }}</span>
            <span><i class="lg-wp" aria-hidden="true">◆</i>{{ t('ppz.guide.peek.waypoint') }}</span>
          </template>
          <span class="note">{{ poe2 ? t('ppz.guide.map.hint_poe2') : t('ppz.guide.map.hint') }}</span>
        </div>
      </div>

      <div class="gm-side" data-guide="map-side">
        <div class="gm-title">
          <span class="gm-name" data-guide="map-area">{{ selEntry?.name ?? '' }}</span>
          <span v-if="selKey === curKey && act === curAct" class="gm-here">{{ t('ppz.guide.map.you_are_here') }}</span>
        </div>
        <div v-if="info" class="gm-info" data-guide="map-info">
          <span v-if="info.lv">{{ info.lv }}</span>
          <span v-if="info.wp" class="wp"><span aria-hidden="true">◆ </span>{{ t('ppz.guide.peek.waypoint') }}</span>
          <span v-if="info.bosses" class="boss">{{ t('ppz.guide.peek.boss') }}:{{ info.bosses }}</span>
        </div>
        <p v-if="!blocks.length" class="note">{{ t('ppz.guide.map.no_steps') }}</p>
        <div v-for="(b, bi) in blocks" :key="b.start" class="gm-block" :class="{ current: b.start === curBlockStart }" :data-block="b.start">
          <div v-if="blocks.length > 1 || b.start !== curBlockStart" class="gm-bhead">
            <span v-if="blocks.length > 1" class="gm-visit">{{ t('ppz.guide.map.visit_n', { n: bi + 1 }) }}{{ b.areaNote ? ` · ${b.areaNote}` : '' }}</span>
            <span class="grow" />
            <button v-if="b.start !== curBlockStart" type="button" class="linkish" data-action="guide-map-set" @click="guideJumpStep(b.start)">{{ t('ppz.guide.map.set_progress') }}</button>
          </div>
          <ul class="gm-steps">
            <li v-for="s in b.rows" :key="s.key" :class="{ move: s.move, warn: s.warn }">
              <span v-for="(x, n) in s.parts" :key="n" :class="x.k ? `k-${x.k}` : undefined">{{ x.k === 'waypoint' ? `【${x.text}】` : x.text }}</span>
              <ul v-if="s.list.length" class="gm-list" data-guide="map-list">
                <li v-for="(l, k) in s.list" :key="k"><span v-for="(x, n) in l" :key="n" :class="x.k ? `k-${x.k}` : undefined">{{ x.text }}</span></li>
              </ul>
              <div v-for="(h, n) in s.subs" :key="'s' + n" class="gm-sub">{{ h }}</div>
              <div v-if="s.reward" class="gm-reward" data-guide="map-reward">
                <span v-if="s.reward.skill" class="pill gold">{{ t('ppz.guide.skill_points', { n: s.reward.skill }) }}</span>
                <span v-if="s.reward.respec" class="pill">{{ t('ppz.guide.respec_points', { n: s.reward.respec }) }}</span>
                <span v-for="st in s.reward.stats" :key="st" class="pill">{{ st }}</span>
                <span v-if="s.reward.items === null && s.hasItems" class="pill muted">{{ t('ppz.guide.class_unknown') }}</span>
                <span v-else-if="s.reward.items && s.reward.items.length" class="pill green">{{ t('ppz.guide.pick_one') }}{{ s.reward.items.map(x => x.name).join(t('ppz.guide.sep')) }}</span>
              </div>
            </li>
          </ul>
        </div>
        <div v-if="nextName" class="gm-next">{{ t('ppz.guide.next_stop', { area: nextName }) }}</div>
        <!-- 滑過節點:放大顯示那一區附近的地圖(參考畫面的做法) -->
        <div v-if="zoom && actMap && maps" class="gm-zoom" data-guide="map-zoom">
          <act-map :map="actMap" :panel="maps.panel" :marks="poe2" :view="zoom.view" :lang="lang" :order="order" :current="curPin" :next="nextPin" :selected="zoom.pin" labels="all" />
        </div>
      </div>
    </div>
  </section>

  <section class="card gm-prefs" data-view="map-prefs">
    <span class="sub-label">{{ t('ppz.guide.map.prefs') }}</span>
    <div class="gm-pref">
      <div class="gm-pk"><span class="label">{{ t('ppz.guide.map.mini_map') }}</span><span class="note">{{ t('ppz.guide.map.mini_map_note') }}</span></div>
      <label class="scan-switch"><input v-model="g.miniMap" type="checkbox" role="switch" :aria-checked="g.miniMap" :aria-label="t('ppz.guide.map.mini_map')" data-setting="guide-mini-map"><span class="scan-switch-track" aria-hidden="true"><span class="scan-switch-knob" /></span></label>
    </div>
    <div v-if="!poe2" class="gm-pref">
      <div class="gm-pk"><span class="label">{{ t('ppz.guide.map.reward_kinds') }}</span><span class="note">{{ t('ppz.guide.map.reward_kinds_note') }}</span></div>
      <div class="gm-chips" data-setting="guide-reward-kinds">
        <button v-for="k in kinds" :key="k" type="button" :class="{ on: g.rewardKinds.includes(k) }" :aria-pressed="g.rewardKinds.includes(k)" :data-value="k" @click="toggleKind(k)">
          <i class="fas" :class="g.rewardKinds.includes(k) ? 'fa-check' : 'fa-plus'" aria-hidden="true"></i> {{ t(`ppz.guide.reward_kind.${k}`) }}</button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '@/web/Config'
import ActMap from '@/web/overlay/ActMap.vue'
import { campaignMaps, guideBlock, guideData, guideJumpStep, guideLang, guideNextStop, guidePointer, guideSteps, isPoe2Guide, loadCampaignMaps } from '@/web/overlay/guide-state'
import { actName, areaInfoOf, areaLabel, areaLevel, filterReward, pickText, questReward, REWARD_KINDS, stepList, stepParts, type RewardKind } from '../../../../core/src/campaign/guide'
import { actAreaOrder, areaBlocks, fitView, fullView, pinOfArea, pinOrder, zoomOpt } from '../../../../core/src/campaign/map'

const { t } = useI18n()
const config = AppConfig()
const g = computed(() => config.campaignGuide)
const lang = computed(() => guideLang())
const maps = computed(() => campaignMaps.value)
const mapsFailed = shallowRef(false)
watch(() => config.game, () => { void loadCampaignMaps().then(ok => { mapsFailed.value = !ok }) }, { immediate: true })
const poe2 = computed(() => isPoe2Guide())

const actText = (n: number) => actName(guideData.value, n, lang.value) ?? t('ppz.guide.act', { n })
const acts = computed(() => guideData.value?.acts.map(a => a.act) ?? [])

// 目前進度
const curAct = computed(() => guideBlock.value[0]?.act ?? 1)
const curArea = computed(() => guideBlock.value[0]?.step.area ?? null)
const curBlockStart = computed(() => guideBlock.value.length ? guidePointer.value : -1)

const act = shallowRef(curAct.value)
const actMap = computed(() => maps.value?.acts[act.value] ?? null)
const order = computed(() => actMap.value ? pinOrder(actMap.value, guideSteps.value, act.value) : null)

/** 選單項目:路線上的節點(依順序)+ 沒有節點的路線區域(章節交界沿用上一章的區域等) */
const entries = computed(() => {
  const d = guideData.value
  const m = actMap.value
  if (!d) return []
  const out: Array<{ key: string, areas: string[], name: string, n: number, pin: string | null }> = []
  for (const a of actAreaOrder(guideSteps.value, act.value)) {
    const p = pinOfArea(m, a)
    if (p) {
      const hit = out.find(x => x.pin === p.id)
      if (hit) { if (!hit.areas.includes(a)) hit.areas.push(a); continue }
      // 一個節點好幾層(禁靈之獄上下層這類)= 用節點名;否則用區域名(與小卡一致)
      out.push({ key: `pin:${p.id}`, areas: [a], name: p.areas.length > 1 ? pickText(p.name, lang.value) : areaLabel(d, a, lang.value), n: order.value?.get(p.id) ?? 0, pin: p.id })
    } else {
      out.push({ key: `area:${a}`, areas: [a], name: areaLabel(d, a, lang.value), n: 0, pin: null })
    }
  }
  // PoE2:城鎮與路線外的支線區域也點得到(看等級 / 頭目;沒有步驟)
  if (m && poe2.value) for (const p of m.pins) if (!out.some(x => x.pin === p.id)) out.push({ key: `pin:${p.id}`, areas: [p.id], name: pickText(p.name, lang.value), n: 0, pin: p.id })
  return out
})
const keyOfArea = (area: string | null) => entries.value.find(x => area != null && x.areas.includes(area))?.key ?? null
const curKey = computed(() => act.value === curAct.value ? keyOfArea(curArea.value) : null)

const selKey = shallowRef<string>('')
const selEntry = computed(() => entries.value.find(x => x.key === selKey.value) ?? null)
const selPin = computed(() => selEntry.value?.pin ?? null)
// 換章 / 資料載入後:選目前進度那一區,不在這一章就選第一個
watch([entries, () => act.value], () => {
  if (entries.value.some(x => x.key === selKey.value)) return
  // 別章:第一個有節點的(章節開頭常是沿用上一章的區域)
  selKey.value = keyOfArea(act.value === curAct.value ? curArea.value : null) ?? (entries.value.find(x => x.pin) ?? entries.value[0])?.key ?? ''
}, { immediate: true })

function pickAct (n: number) { act.value = n }
function gotoCurrent () {
  act.value = curAct.value
  // entries 依 act 重算後再選
  queueMicrotask(() => { selKey.value = keyOfArea(curArea.value) ?? selKey.value })
}
function onPin (id: string) {
  const hit = entries.value.find(x => x.pin === id)
  if (hit) selKey.value = hit.key
}

const curPin = computed(() => act.value === curAct.value ? pinOfArea(actMap.value, curArea.value)?.id ?? null : null)
const nextPin = computed(() => {
  const n = guideNextStop.value
  return n && n.act === act.value ? pinOfArea(actMap.value, n.area)?.id ?? null : null
})
const nextName = computed(() => {
  const d = guideData.value
  const n = guideNextStop.value
  if (!d || !n || selKey.value !== curKey.value) return ''
  return (n.act !== curAct.value ? `${actText(n.act)} ` : '') + areaLabel(d, n.area, lang.value)
})

/** 整章:框住這一章所有節點(底圖四周多半是海或別章的地方),寬高比照面板 */
const fullMapView = computed(() => {
  const m = maps.value
  if (!m) return { x: 0, y: 0, w: 902, h: 570 }
  const aspect = m.panel.w / m.panel.h
  return actMap.value ? fitView(actMap.value.pins, m.panel, { aspect, ...zoomOpt(m, 'full') }) : fullView(m.panel, aspect)
})

const hoverPin = shallowRef<string | null>(null)
watch(act, () => { hoverPin.value = null })
const zoom = computed(() => {
  const p = hoverPin.value ? actMap.value?.pins.find(x => x.id === hoverPin.value) : null
  if (!p || !maps.value) return null
  return { pin: p.id, view: fitView([p], maps.value.panel, { aspect: 1.6, ...zoomOpt(maps.value, 'zoom') }) }
})

const kinds = REWARD_KINDS
function toggleKind (k: RewardKind) {
  const cur = g.value.rewardKinds
  g.value.rewardKinds = cur.includes(k) ? cur.filter(x => x !== k) : REWARD_KINDS.filter(x => x === k || cur.includes(x))
}

/** 選取區域的等級 / 傳送點 / 頭目(PoE2) */
const info = computed(() => {
  const d = guideData.value
  const a = selEntry.value?.areas[0]
  if (!poe2.value || !d || !a) return null
  const x = areaInfoOf(d, a)
  const l = areaLevel(d, a)
  const lv = l ? [t('ppz.guide.area_level', { n: l.lv }), l.rec != null ? t('ppz.guide.rec_level', { n: l.rec }) : ''].filter(Boolean).join(' · ') : ''
  const bosses = (x?.bosses ?? []).map(b => pickText(b, lang.value)).join(t('ppz.guide.sep'))
  return lv || x?.wp || bosses ? { lv, wp: x?.wp === true, bosses } : null
})

const blocks = computed(() => {
  const d = guideData.value
  const e = selEntry.value
  if (!d || !e) return []
  const c = g.value
  const all = e.areas.flatMap(a => areaBlocks(guideSteps.value, act.value, a)).sort((x, y) => x.start - y.start)
  return all.map(b => ({
    start: b.start,
    // 同一節點的另一層(禁靈之獄兩層這類):標出這一塊在哪一層
    areaNote: e.areas.length > 1 ? areaLabel(d, b.steps[0].step.area, lang.value) : '',
    rows: b.steps.filter(s => s.step.t).map(s => {
      const hasItems = !!(s.step.q && d.quests[s.step.q.id]?.offers)
      return {
        key: `${s.act}-${s.i}`,
        parts: stepParts(d, s.step, lang.value),
        list: stepList(d, s.step, lang.value),
        move: s.step.t.startsWith('➞') || s.step.t === '{waypoint}' || s.step.t === '{logout}',
        hasItems,
        warn: s.step.warn === true,
        // PoE1 的提示(方向等)由小卡顯示,這裡維持原樣
        subs: poe2.value ? (s.step.sub ?? []).map(h => pickText(h, lang.value)) : [],
        reward: c.rewards && s.step.q ? filterReward(questReward(d, s.step.q, c.cls, lang.value), c.rewardKinds, hasItems) : null
      }
    })
  }))
})
</script>

<style scoped>
.grow { flex: 1; }
.note { font-size: var(--fs-2xs); color: var(--ink-3); }
.linkish { color: var(--gold); text-decoration: underline; background: none; padding: 0; font-size: var(--fs-xs); }
.gm-top { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4em; margin-bottom: 0.55em; }
.gm-area { min-width: 0; max-width: 18em; }
.gm-body { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); gap: 0.7em; align-items: stretch; }
/* PoE2 的底圖較扁、節點較密:視窗窄時地圖一整列、說明放下面;夠寬就跟 PoE1 一樣左右並排。
   地圖最寬 52em(跟字級走,不跟視窗一直變大;2026-12-23 使用者回報「地圖畫面太大」:視窗 1388 寬時原本是 1156 × 618) */
.gm-body.stack { grid-template-columns: minmax(0, 52em); }
.gm-body.stack .gm-side { min-height: 12.5em; }
.gm-body.stack .gm-zoom { left: auto; width: 18em; }
@container settings-window (min-width: 78em) { .gm-body.stack { grid-template-columns: minmax(0, 52em) minmax(20em, 1fr); } }
@container settings-window (max-width: 639px) { .gm-body { grid-template-columns: minmax(0, 1fr); } }
.gm-map { display: flex; flex-direction: column; gap: 0.35em; min-width: 0; font-size: var(--fs-sm); }
.gm-empty { aspect-ratio: 902 / 570; display: flex; align-items: center; justify-content: center; border-radius: 0.4em; background: var(--surface-2); color: var(--ink-3); }
.gm-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3em 0.9em; font-size: var(--fs-2xs); color: var(--ink-2); }
.gm-legend .lg { display: inline-block; width: 0.8em; height: 0.8em; margin-right: 0.3em; border-radius: 50%; vertical-align: -0.1em; }
.gm-legend .lg.cur { background: #e0a83a; box-shadow: 0 0 0.3em #ffc85a; }
.gm-legend .lg.nxt { background: #1d4f86; outline: 0.15em solid #ffb36b; }
/* 右側:固定深底(與小卡同配色),放大地圖疊在下方 */
.gm-side { position: relative; min-height: 14em; padding: 0.55em 0.7em 0.6em; border-radius: 0.45em; background: #1a1712; color: #f2efe6; font-size: var(--fs-sm); line-height: 1.5; }
.gm-title { display: flex; align-items: baseline; gap: 0.5em; padding-bottom: 0.3em; margin-bottom: 0.3em; border-bottom: 1px solid rgb(255 255 255 / 0.12); }
.gm-name { font-size: 1.12em; font-weight: 700; }
.gm-here { font-size: 0.78em; padding: 0 0.4em; border-radius: 0.25em; background: color-mix(in srgb, #e0a83a 30%, transparent); color: #ffd98a; }
.gm-side .note { color: #9aa0a6; }
.gm-info { display: flex; flex-wrap: wrap; gap: 0.1em 0.8em; margin-bottom: 0.35em; font-size: 0.88em; color: #cfc7b8; }
.gm-info .wp { color: #8fc7ff; }
.gm-info .boss { color: #ff8f8f; }
.gm-steps li.warn { color: #ffb36b; }
.gm-sub { font-size: 0.88em; color: #b9b1a4; }
.k-passive { color: #ffd76e; }
.k-spirit { color: #f39cff; }
.k-gem { color: #4fd8c8; }
.lg-boss { margin-right: 0.3em; color: #d9534f; }
.lg-wp { margin-right: 0.3em; color: #4d94d6; font-style: normal; }
.gm-block.current .gm-steps { border-left: 2px solid #e0a83a; margin-left: -0.35em; padding-left: 1.45em; }
.gm-block + .gm-block { margin-top: 0.45em; padding-top: 0.35em; border-top: 1px dashed rgb(255 255 255 / 0.14); }
.gm-bhead { display: flex; align-items: baseline; gap: 0.4em; font-size: 0.82em; color: #9aa0a6; }
.gm-bhead .linkish { color: #d8aa4b; }
.gm-steps { margin: 0.1em 0 0; padding-left: 1.1em; }
.gm-steps li { padding: 0.08em 0; }
.gm-steps li::marker { color: #8a8f99; }
.gm-list { list-style: disc; margin: 0.05em 0 0.1em; padding-left: 1.25em; }
.gm-steps li.move { color: #c9d6e8; }
.gm-reward { display: flex; flex-wrap: wrap; gap: 0.25em; margin-top: 0.1em; }
.pill { padding: 0 0.4em; border-radius: 0.25em; background: rgb(255 255 255 / 0.1); font-size: 0.85em; }
.pill.gold { color: #d8aa4b; }
.pill.green { background: color-mix(in srgb, #4caf50 28%, transparent); color: #b8f0b8; }
.pill.muted { color: #9aa0a6; }
.k-kill { color: #ff8f80; }
.k-item { color: #9be39b; }
.k-waypoint { color: #8fd3ff; }
.k-quest { color: #d8aa4b; }
.k-area, .k-trial { color: #c8b8ff; }
.gm-next { margin-top: 0.45em; color: #ffb36b; }
.gm-zoom { position: absolute; z-index: 2; left: 0.6em; right: 0.6em; bottom: 0.6em; padding: 0.2em; border-radius: 0.45em; background: #0b0d10; box-shadow: 0 0.3em 1.2em rgb(0 0 0 / 0.7); pointer-events: none; font-size: 1.05em; }
.sub-label { display: block; margin: 0 0 0.4em; font-size: var(--fs-2xs); color: var(--ink-3); letter-spacing: 0.04em; }
.gm-prefs { display: flex; flex-direction: column; gap: 0.7em; }
.gm-pref { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5em 1em; }
.gm-pk { display: flex; flex-direction: column; gap: 0.1em; flex: 1 1 14em; min-width: 0; }
.gm-chips { display: flex; flex-wrap: wrap; gap: 0.3em; flex: 1 1 16em; }
.gm-chips button { display: inline-flex; align-items: center; gap: 0.35em; padding: 0.25em 0.7em; border-radius: 0.35em; border: 1px solid var(--edge-1, rgb(128 128 128 / 0.4)); background: var(--surface-2, transparent); color: var(--ink-2); font-size: var(--fs-sm); }
.gm-chips button .fas { font-size: 0.8em; }
.gm-chips button.on { border-color: color-mix(in srgb, var(--gold) 70%, transparent); background: color-mix(in srgb, var(--gold) 16%, transparent); color: var(--ink-0); }
</style>

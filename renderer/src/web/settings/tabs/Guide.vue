<!--
  設定 › 章節助手(2026-12-06;overlay 模式才有作用)。PoE2(2026-12-06):只有路線 + 小卡外觀(沒有盜賊 / 職業獎勵 / 寶石)。
  2026-12-11 PoE2 也有流派計畫:子分頁只列「小卡外觀 / 流派計畫」兩個;小卡外觀多「顯示區域等級與建議等級」(資料:第 1–4 章)。
  2026-12-06 重新設計(使用者要求):
  - 頂端狀態卡:標題 + 開關,開著時一列四格狀態(目前進度 / 職業與等級 / 流派計畫 / 寶石計畫)+ 從頭開始、還原位置。
  - 下面四個子分頁(`tabState.ts` `guideView`):路線與職業 / 小卡外觀(含即時預覽)/ 流派計畫(GuidePlanEditor)/ 寶石(依流派計畫列出寶石在哪拿)。
  資料 data/poe1/campaign/guide.json(scripts/sync-campaign-guide.mjs:exile-leveling 路線 + GGPK 名稱 / 獎勵)。
  三個熱鍵在熱鍵總表編輯,頁頂唯讀列出。Client.txt 路徑與計時器共用(設定在計時器頁)。
-->
<template>
  <overlay-gate v-if="!config.overlayMode" />
  <template v-else>
    <page-hotkeys :ids="['guidePrev', 'guideNext', 'guideToggle']" />

    <!-- 狀態卡 -->
    <section class="card gd-status" data-setting="guide">
      <div class="card-head">
        <span class="label">{{ t('ppz.guide.enabled') }}</span>
        <help-tip id="guide-about" :text="poe2 ? t('ppz.guide.source_poe2') : t('ppz.guide.source')" />
        <span class="grow" />
        <label class="scan-switch" :title="t('ppz.guide.enabled')"><input v-model="g.enabled" type="checkbox" role="switch" :aria-checked="g.enabled" :aria-label="t('ppz.guide.enabled')" data-setting="guide-enabled"><span class="scan-switch-track" aria-hidden="true"><span class="scan-switch-knob" /></span></label>
      </div>
      <p class="lead">{{ t('ppz.guide.lead') }}</p>
      <template v-if="g.enabled">
        <div class="gd-stats">
          <div class="gd-stat" data-guide="progress">
            <span class="k">{{ t('ppz.guide.progress') }}</span>
            <span class="v">{{ progress || '—' }}</span>
          </div>
          <div v-if="!poe2" class="gd-stat" data-guide="status-class">
            <span class="k">{{ t('ppz.guide.class') }}</span>
            <span class="v">{{ classStatus }}</span>
          </div>
          <button type="button" class="gd-stat link" data-guide="status-plan" @click="guideView = 'plan'">
            <span class="k">{{ t('ppz.guide.plan.section') }}</span>
            <span class="v">{{ planStatus }}</span>
          </button>
          <button v-if="!poe2" type="button" class="gd-stat link" data-guide="status-gems" @click="guideView = 'gems'">
            <span class="k">{{ t('ppz.guide.gems') }}</span>
            <span class="v">{{ gemStatus }}</span>
          </button>
        </div>
        <!-- 進度可直接調(2026-12-06 使用者要求調整設定頁操作):上一區 / 下一區、選章節與區域跳過去,不必開懸浮選單 -->
        <div class="gd-jump" data-setting="guide-jump">
          <span class="jk">{{ t('ppz.guide.jump') }}</span>
          <button class="icon" data-action="guide-prev" :disabled="pointer <= 0" :aria-label="t('ppz.guide.prev')" :title="t('ppz.guide.prev')" @click="guideAction('prev')"><i class="fas fa-chevron-left" aria-hidden="true"></i></button>
          <select class="select sm" :value="curAct" data-setting="guide-jump-act" @change="jumpAct(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="n in acts" :key="n" :value="n">{{ actText(n) }}</option>
          </select>
          <select class="select sm area" :value="curBlock" data-setting="guide-jump-area" @change="guideJumpStep(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="b in actBlocks" :key="b.start" :value="b.start">{{ b.label }}</option>
          </select>
          <button class="icon" data-action="guide-next" :disabled="isLast" :aria-label="t('ppz.guide.next')" :title="t('ppz.guide.next')" @click="guideAction('next')"><i class="fas fa-chevron-right" aria-hidden="true"></i></button>
          <button class="btn sm reset" data-action="guide-reset-progress" @click="resetGuide()">{{ t('ppz.guide.reset_progress') }}</button>
        </div>
        <div v-if="guideChars.length" class="gd-jump" data-setting="guide-char">
          <span class="jk">{{ t('ppz.guide.char') }}<help-tip id="guide-char" :text="t('ppz.guide.char_help')" /></span>
          <select class="select sm area" :value="guideChar?.id ?? ''" data-setting="guide-char-pick" @change="pickGuideChar(($event.target as HTMLSelectElement).value)">
            <option v-for="c in guideChars" :key="c.id" :value="c.id">{{ charText(c) }}</option>
          </select>
        </div>
        <div class="gd-actions">
          <button v-if="g.pos" class="btn sm" data-action="guide-reset-pos" @click="g.pos = null">{{ t('ppz.guide.reset_pos') }}</button>
          <span class="grow" />
          <span class="note">{{ t('ppz.guide.client_log_hint') }}
            <button type="button" class="linkish" data-action="guide-goto-timer" @click="jumpToTab('guide', 'timer')">{{ t('ppz.tab_timer') }} ›</button></span>
        </div>
      </template>
    </section>

    <template v-if="g.enabled">
      <div class="tabs sub-tabs" role="tablist" data-setting="guide-view">
        <button v-for="v in views" :key="v.id" type="button" role="tab" class="tab" :class="{ on: guideView === v.id }" :aria-selected="guideView === v.id"
          :data-value="v.id" @click="guideView = v.id">{{ v.label }}</button>
      </div>

      <!-- 路線與職業(2026-12-06 使用者回報原本的 srow 版面控制項置中、很醜:改成靠左的分組) -->
      <section v-if="view === 'route'" class="card gd-form" data-view="route">
        <div class="gd-group">
          <span class="gk">{{ t('ppz.guide.route') }}</span>
          <div class="gv">
            <label class="chk"><input v-model="g.leagueStart" type="checkbox" data-setting="guide-league-start"><span>{{ t('ppz.guide.league_start') }}</span></label>
            <label class="chk"><input v-model="g.library" type="checkbox" data-setting="guide-library"><span>{{ t('ppz.guide.library') }}</span></label>
          </div>
        </div>
        <div class="gd-group">
          <span class="gk">{{ t('ppz.guide.bandit') }}</span>
          <div class="gv">
            <div class="gd-pills" data-setting="guide-bandit">
              <button v-for="b in bandits" :key="b" type="button" :class="{ on: g.bandit === b }" :data-value="b" @click="g.bandit = b">{{ t(`ppz.guide.bandit_${b}`) }}</button>
            </div>
          </div>
        </div>
        <div class="gd-group">
          <span class="gk">{{ t('ppz.guide.class') }}</span>
          <div class="gv">
            <div class="gd-pills" data-setting="guide-class">
              <button type="button" :class="{ on: !g.cls }" data-value="" @click="g.cls = null">{{ t('ppz.guide.class_unset') }}</button>
              <button v-for="c in classes" :key="c.id" type="button" :class="{ on: g.cls === c.id }" :data-value="c.id" @click="g.cls = c.id">{{ c.name }}</button>
            </div>
            <label class="chk"><input v-model="g.clsAuto" type="checkbox" data-setting="guide-class-auto"><span>{{ t('ppz.guide.class_auto') }}</span></label>
          </div>
        </div>
      </section>

      <!-- 小卡外觀:左邊選項、右邊即時預覽 -->
      <section v-else-if="view === 'card'" class="card" data-view="card">
        <div class="gd-look">
          <div class="gd-opts">
            <span class="sub-label">{{ t('ppz.guide.mode') }}<help-tip id="guide-todo" :text="t('ppz.guide.todo_help')" /></span>
            <div class="gd-pills" data-setting="guide-mode">
              <button v-for="m in ['simple', 'full'] as const" :key="m" type="button" :class="{ on: g.mode === m }" :data-value="m" @click="g.mode = m">{{ t(`ppz.guide.mode_${m}`) }}</button>
            </div>
            <span class="note">{{ t(`ppz.guide.mode_${g.mode}_note`) }}</span>
            <template v-if="g.mode === 'full'">
            <span class="sub-label">{{ t('ppz.guide.show_content') }}</span>
            <label v-if="!poe2" class="chk"><input v-model="g.rewards" type="checkbox" data-setting="guide-rewards"><span>{{ t('ppz.guide.rewards') }}</span></label>
            <label class="chk"><input v-model="g.nextStop" type="checkbox" data-setting="guide-next-stop"><span>{{ t('ppz.guide.show_next_stop') }}</span></label>
            <label class="chk"><input v-model="g.planShowCurrent" type="checkbox" data-setting="guide-plan-current"><span>{{ t('ppz.guide.plan.show_current') }}</span></label>
            <label class="chk"><input v-model="g.hints" type="checkbox" data-setting="guide-hints"><span>{{ t('ppz.guide.hints') }}</span></label>
            <label v-if="!poe2" class="chk nested" :class="{ off: !g.hints }"><input v-model="g.dirHints" :disabled="!g.hints" type="checkbox" data-setting="guide-dir-hints"><span>{{ t('ppz.guide.dir_hints') }}</span></label>
            <span v-if="!poe2 && g.hints && g.dirHints" class="note nested">≈ {{ t('ppz.guide.dir_note') }}</span>
            </template>
            <span class="sub-label">{{ t('ppz.guide.style') }}</span>
            <label v-if="hasLevels" class="chk"><input v-model="g.areaLevel" type="checkbox" data-setting="guide-area-level"><span>{{ t('ppz.guide.show_area_level') }}</span></label>
            <label class="chk"><input v-model="g.colored" type="checkbox" data-setting="guide-colored"><span>{{ t('ppz.guide.colored') }}</span></label>
            <label class="font-row">{{ t('ppz.guide.font_size') }}
              <input v-model.number="g.fontSize" type="range" :min="FONT_MIN" :max="FONT_MAX" step="1" data-setting="guide-font-size">
              <span class="num">{{ g.fontSize }} px</span>
            </label>
          </div>
          <div class="gd-preview-wrap">
            <span class="sub-label">{{ t('ppz.guide.preview') }}</span>
            <!-- 預覽:真實路線第 1 章交付任務那一塊的名稱;字級照設定(上限縮到 22px,避免撐爆設定視窗) -->
            <!-- PoE2:目前進度那一區(= 遊戲裡小卡現在的內容;2026-12-07 使用者要求預覽跟著進度) -->
            <div v-if="g.mode === 'simple' && simpleSample" class="gd-preview" :class="{ mono: !g.colored }" :style="{ fontSize: Math.min(g.fontSize, 22) + 'px' }" data-guide="preview">
              <div class="pv-head"><span class="pv-act">{{ actText(simpleSample.act) }}</span> <b>{{ simpleSample.area }}</b></div>
              <div v-if="g.areaLevel && simpleSample.lv" class="pv-lv" data-guide="preview-level">{{ simpleSample.lv }}</div>
              <div v-for="x in simpleSample.todos" :key="x.key" class="pv-step">{{ x.done ? '☑' : '☐' }} {{ x.k === 'perm' ? '★ ' : '' }}<span v-for="(y, m) in x.parts" :key="m" :class="y.k ? `k-${y.k}` : undefined">{{ y.k === 'waypoint' ? `【${y.text}】` : y.text }}</span></div>
            </div>
            <div v-else-if="poe2 && sample2" class="gd-preview" :class="{ mono: !g.colored }" :style="{ fontSize: Math.min(g.fontSize, 22) + 'px' }" data-guide="preview">
              <div class="pv-head"><span class="pv-act">{{ actText(sample2.act) }}</span> <b>{{ sample2.area }}</b></div>
              <div v-if="g.areaLevel && sample2.lv" class="pv-lv" data-guide="preview-level">{{ sample2.lv }}</div>
              <template v-for="(x, n) in sample2.steps" :key="n">
                <div class="pv-step" :class="{ 'pv-warn': x.warn }">{{ x.warn ? '⚠ ' : '' }}<span v-for="(y, m) in x.parts" :key="m" :class="y.k ? `k-${y.k}` : undefined">{{ y.text }}</span></div>
                <ul v-if="x.list.length" class="pv-list" :class="{ 'pv-warn': x.warn }"><li v-for="(l, k) in x.list" :key="k"><span v-for="(y, m) in l" :key="m" :class="y.k ? `k-${y.k}` : undefined">{{ y.text }}</span></li></ul>
                <ul v-if="g.hints && x.subs.length" class="pv-sub"><li v-for="(h, k) in x.subs" :key="k">{{ h }}</li></ul>
              </template>
              <div v-if="g.nextStop && sample2.next" class="pv-next">{{ t('ppz.guide.next_stop', { area: sample2.next }) }}</div>
            </div>
            <div v-else-if="sample" class="gd-preview" :class="{ mono: !g.colored }" :style="{ fontSize: Math.min(g.fontSize, 22) + 'px' }" data-guide="preview">
              <div class="pv-head"><span class="pv-act">{{ actText(1) }}</span> <b>{{ sample.town }}</b></div>
              <div class="pv-step">{{ sample.handIn }} <span class="k-quest">{{ sample.quest }}</span></div>
              <div v-if="g.rewards" class="pv-reward">{{ t('ppz.guide.skill_points', { n: 1 }) }}</div>
              <ul v-if="g.hints" class="pv-sub">
                <li v-if="g.dirHints" class="dir">≈ {{ sample.dir }}</li>
              </ul>
              <div class="pv-step"><span class="k-kill">{{ sample.kill }}</span> · <span class="k-wp">【{{ sample.wp }}】</span></div>
              <div v-if="g.planShowCurrent" class="pv-plan">{{ t('ppz.guide.plan.current') }}<span class="pv-gem">{{ sample.gem }}</span></div>
              <div v-if="g.nextStop" class="pv-next">{{ t('ppz.guide.next_stop', { area: sample.next }) }}</div>
            </div>
            <span class="note">{{ t('ppz.guide.preview_note') }}</span>
          </div>
        </div>
      </section>

      <guide-plan-editor v-else-if="view === 'plan'" />

      <!-- 劇情指南(2026-12-09):整章地圖 + 這一區要做的事;PoE2 2026-12-23 起 -->
      <guide-map-view v-else-if="view === 'map'" />

      <!-- 寶石:依使用中流派計畫,列出每顆寶石在哪個任務選、向誰買(2026-12-06 使用者裁定拿掉另外的寶石匯入) -->
      <section v-else class="card" data-view="gems" data-setting="guide-gems">
        <p class="lead">{{ t('ppz.guide.gems_lead') }}</p>
        <p v-if="gemRows.length && !g.cls" class="warn">{{ t('ppz.guide.gems_need_class') }}</p>
        <ol v-if="gemRows.length" class="gd-gemlist" data-guide="gem-list">
          <li v-for="r in gemRows" :key="r.key">
            <span class="where">{{ r.where }}</span>
            <span v-if="r.take" class="take">{{ t('ppz.guide.gem_take', { name: r.take }) }}</span>
            <span v-for="b in r.buy" :key="b" class="buy">{{ b }}</span>
          </li>
        </ol>
        <p v-else class="placeholder">{{ t('ppz.guide.gems_empty_plan') }}
          <button type="button" class="linkish" @click="guideView = 'plan'">{{ t('ppz.guide.view_plan') }} ›</button></p>
        <!-- 變異寶石:拿到原本那顆之後,到帝王迷宮的神聖之泉變異 -->
        <template v-if="transfig.length">
          <span class="sub-label">{{ transfigHead }}</span>
          <ul class="gd-gemlist" data-guide="gem-transfig">
            <li v-for="x in transfig" :key="x.gem"><span class="from">{{ x.from }}</span><span class="arrow">→</span><span class="to">{{ x.to }}</span></li>
          </ul>
        </template>
        <p v-if="missing" class="note" data-guide="gem-missing">{{ missing }}</p>
      </section>
    </template>
  </template>
</template>

<script lang="ts">
import { computed, defineComponent, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '@/web/Config'
import OverlayGate from '../OverlayGate.vue'
import PageHotkeys from '../PageHotkeys.vue'
import HelpTip from '../HelpTip.vue'
import GuidePlanEditor from '../GuidePlanEditor.vue'
import GuideMapView from '../GuideMapView.vue'
import { guideView, jumpToTab } from '../tabState'
import { GUIDE_BANDITS, GUIDE_FONT_MAX, GUIDE_FONT_MIN } from '@/web/overlay/guide-config'
import { guideAction, guideBlock, guideData, guideGemPlan, guideJumpStep, guideLang, guideNextStop, guidePlan, guidePointer, guideSteps, isPoe2Guide, loadGuideData } from '@/web/overlay/guide-state'
import { guideBlockTodos, guideChar, guideChars, pickGuideChar, resetGuide } from '@/web/overlay/guide-todo'
import type { GuideChar } from '../../../../../core/src/campaign/chars'
import { actName, areaLabel, areaLevel, blockEnd, gemLabel, pickText, routeBlocks, stepKey, stepList, stepParts, type AreaLevel } from '../../../../../core/src/campaign/guide'
import { todoParts } from '../../../../../core/src/campaign/todo'
import { allPlanGems } from '../../../../../core/src/campaign/plan'

export default defineComponent({
  components: { OverlayGate, PageHotkeys, HelpTip, GuidePlanEditor, GuideMapView },
  setup () {
    const { t } = useI18n()
    const config = AppConfig()
    const g = computed(() => config.campaignGuide)
    watch(() => g.value.enabled, (on) => { if (on) void loadGuideData() }, { immediate: true })
    const lang = () => guideLang()
    // PoE2 路線(資料已載入且是 PoE2;還沒載入時看設定的遊戲)
    const poe2 = computed(() => guideData.value ? isPoe2Guide() : config.game === 'poe2')
    /** PoE2 只有劇情指南 / 小卡外觀 / 流派計畫(路線沒有可選的分支、沒有職業獎勵 / 寶石在哪拿) */
    const view = computed(() => poe2.value && (guideView.value === 'route' || guideView.value === 'gems') ? 'card' : guideView.value)
    const actText = (n: number) => actName(guideData.value, n, lang()) ?? t('ppz.guide.act', { n })

    const views = computed(() => (poe2.value ? ['map', 'card', 'plan'] as const : ['map', 'route', 'card', 'plan', 'gems'] as const).map(id => ({ id, label: t(`ppz.guide.view_${id}`) })))
    const hasLevels = computed(() => !!guideData.value?.areaLevels && Object.keys(guideData.value.areaLevels).length > 0)
    const classes = computed(() => {
      const d = guideData.value
      return d ? Object.keys(d.classes).map(id => ({ id, name: pickText(d.classes[id], lang()) })) : []
    })

    // ---- 狀態卡 ----
    const progress = computed(() => {
      const d = guideData.value
      const s = guideBlock.value[0]
      return d && s ? `${actText(s.act)} · ${areaLabel(d, s.step.area, lang())}` : ''
    })
    const classStatus = computed(() => {
      const d = guideData.value
      const c = g.value
      if (!c.cls) return t('ppz.guide.class_unset')
      const name = d?.classes[c.cls] ? pickText(d.classes[c.cls], lang()) : c.cls
      return [name, c.charName, c.charLevel ? t('ppz.guide.plan.lv', { n: c.charLevel }) : ''].filter(Boolean).join(' · ')
    })
    const planStatus = computed(() => guidePlan.value
      ? `${guidePlan.value.name} · ${t('ppz.guide.plan.stages_n', { n: guidePlan.value.stages.length })}`
      : t('ppz.guide.plan.none'))
    const gemStatus = computed(() => {
      const n = guidePlan.value ? allPlanGems(guidePlan.value).length : 0
      return n ? t('ppz.guide.gems_n', { n }) : t('ppz.guide.gems_none')
    })

    // ---- 跳到(章 → 區域塊) ----
    const blocks = computed(() => routeBlocks(guideSteps.value))
    const pointer = computed(() => guidePointer.value)
    const acts = computed(() => [...new Set(blocks.value.map(b => b.act))])
    const curAct = computed(() => guideSteps.value[pointer.value]?.act ?? 1)
    const curBlock = computed(() => {
      const bs = blocks.value
      let cur = bs[0]?.start ?? 0
      for (const b of bs) if (b.start <= pointer.value) cur = b.start
      return cur
    })
    const actBlocks = computed(() => {
      const d = guideData.value
      if (!d) return []
      return blocks.value.filter(b => b.act === curAct.value)
        .map(b => ({ start: b.start, label: areaLabel(d, b.area, lang()) + (b.n > 1 ? ` (${b.n})` : '') }))
    })
    const isLast = computed(() => !guideSteps.value.length || blockEnd(guideSteps.value, curBlock.value) >= guideSteps.value.length - 1)
    function jumpAct (act: number) {
      const b = blocks.value.find(x => x.act === act)
      if (b) guideJumpStep(b.start)
    }

    // ---- 小卡外觀預覽(名稱取自路線資料,不自己翻) ----
    const sample = computed(() => {
      const d = guideData.value
      if (!d) return null
      const L = lang()
      const handIn = d.templates['Hand in {quest}']
      const hint = d.acts[0].steps.flatMap(s => s.sub ?? []).find(h => h.dir)
      const kill = d.acts[0].steps.find(s => s.p.some(p => p.k === 'kill'))?.p.find(p => p.k === 'kill')
      const gem = Object.values(d.gems).find(x => x.en === 'Fireball')
      return {
        town: areaLabel(d, '1_1_town', L),
        handIn: handIn ? (L === 'cmn-Hant' ? handIn.zh : handIn.en).replace(/\s*\{0\}\s*/, '') : '',
        quest: d.quests.a1q1 ? pickText(d.quests.a1q1, L) : '',
        dir: hint ? pickText(hint, L) : '',
        kill: kill ? pickText(kill, L) : '',
        wp: areaLabel(d, '1_1_3', L),
        gem: gem ? pickText(gem, L) : '',
        next: areaLabel(d, '1_1_2', L)
      }
    })

    const charText = (c: GuideChar) => [c.name ?? t(c.fresh ? 'ppz.guide.char_new' : 'ppz.guide.char_unknown'), c.level ? `Lv ${c.level}` : '', c.step ? actText(c.step.act) : ''].filter(Boolean).join(' · ')
    /** 簡易版預覽 = 目前進度那一區的待辦 */
    const simpleSample = computed(() => {
      const d = guideData.value
      const s = guideBlock.value[0]
      if (!d || !s) return null
      return {
        act: s.act,
        area: areaLabel(d, s.step.area, lang()),
        lv: levelText(areaLevel(d, s.step.area)),
        todos: guideBlockTodos.value.map(x => ({ key: x.key, done: x.done, k: x.k, parts: todoParts(d, guideSteps.value, x, lang()) }))
      }
    })

    const sample2 = computed(() => {
      const d = guideData.value
      if (!d || !poe2.value) return null
      const block = guideBlock.value
      if (!block.length) return null
      const L = lang()
      const nx = guideNextStop.value
      return {
        act: block[0].act,
        area: areaLabel(d, block[0].step.area, L),
        steps: block.map(s => ({ parts: stepParts(d, s.step, L), list: stepList(d, s.step, L), warn: s.step.warn === true, subs: (s.step.sub ?? []).map(h => pickText(h, L)) })),
        next: nx ? (nx.act !== block[0].act ? `${actText(nx.act)} ` : '') + areaLabel(d, nx.area, L) : '',
        lv: levelText(areaLevel(d, block[0].step.area))
      }
    })

    function levelText (lv: AreaLevel | null): string {
      if (!lv) return ''
      const parts = [t('ppz.guide.area_level', { n: lv.lv })]
      if (lv.rec != null) parts.push(t('ppz.guide.rec_level', { n: lv.rec }))
      if (lv.min != null && lv.min !== lv.rec) parts.push(t('ppz.guide.min_level', { n: lv.min }))
      return parts.join(' · ')
    }

    // ---- 寶石 ----
    const gemRows = computed(() => {
      const d = guideData.value
      const plan = guideGemPlan.value
      if (!d || !plan) return []
      const name = (k: string) => gemLabel(d, k, lang())
      const npc = (n: string) => d.npcs[n] ? pickText(d.npcs[n], lang()) : n
      return guideSteps.value.filter(s => plan.steps.has(stepKey(s))).map(s => {
        const r = plan.steps.get(stepKey(s))!
        const quest = s.step.q && d.quests[s.step.q.id]
        return {
          key: stepKey(s),
          where: `${actText(s.act)} ${areaLabel(d, s.step.area, lang())}${quest ? ` · ${pickText(quest, lang())}` : ''}`,
          take: r.take.map(name).join(t('ppz.guide.sep')),
          buy: r.buy.map(b => t('ppz.guide.gem_buy', { npc: npc(b.npc), list: b.gems.map(name).join(t('ppz.guide.sep')) }))
        }
      })
    })
    const transfig = computed(() => {
      const d = guideData.value
      const tf = guideGemPlan.value?.transfigure ?? []
      return d ? tf.map(x => ({ gem: x.gem, from: gemLabel(d, x.from, lang()), to: gemLabel(d, x.gem, lang()) })) : []
    })
    const transfigHead = computed(() => {
      const d = guideData.value
      return d?.gemLabels ? t('ppz.guide.transfig_head', { font: pickText(d.gemLabels.divineFont, lang()) }) : ''
    })
    const missing = computed(() => {
      const d = guideData.value
      const m = guideGemPlan.value?.missing ?? []
      return d && m.length && g.value.cls ? t('ppz.guide.gems_missing', { list: m.map(k => gemLabel(d, k, lang())).join(t('ppz.guide.sep')) }) : ''
    })

    return {
      t, config, g, views, guideView, view, poe2, hasLevels, actText, sample2, resetGuide, guideChar, guideChars, pickGuideChar, charText, simpleSample, bandits: GUIDE_BANDITS, classes, progress, classStatus, planStatus, gemStatus, sample,
      gemRows, missing, transfig, transfigHead, jumpToTab, guideAction, guideJumpStep, pointer, acts, curAct, curBlock, actBlocks, isLast, jumpAct, FONT_MIN: GUIDE_FONT_MIN, FONT_MAX: GUIDE_FONT_MAX
    }
  }
})
</script>

<style scoped>
.grow { flex: 1; }
.note { font-size: var(--fs-2xs); color: var(--ink-3); font-weight: normal; }
.gd-actions .note { flex-basis: 100%; }
p.note { margin: 0.3em 0 0; }
.gd-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(8.5em, 100%), 1fr)); gap: 0.5em; margin: 0.3em 0 0.5em; }
.gd-stat { display: flex; flex-direction: column; gap: 0.15em; padding: 0.45em 0.6em; border-radius: 0.4em; background: var(--surface-2, rgb(128 128 128 / 0.12)); text-align: left; min-width: 0; }
.gd-stat .k { font-size: var(--fs-2xs); color: var(--ink-3); }
.gd-stat .v { font-size: var(--fs-sm); color: var(--ink-0); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gd-stat.link { cursor: pointer; border: 1px solid transparent; }
.gd-stat.link:hover { border-color: color-mix(in srgb, var(--gold) 60%, transparent); }
.gd-jump { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35em; margin-bottom: 0.45em; }
.gd-jump .jk { font-size: var(--fs-xs); color: var(--ink-2); margin-right: 0.2em; }
.gd-jump .select.area { min-width: 0; max-width: 16em; }
.gd-jump .reset { margin-left: 0.6em; }
.gd-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4em; }
.ctl.col { flex-direction: column; align-items: flex-start; gap: 0.3em; }
.linkish { color: var(--gold); text-decoration: underline; background: none; padding: 0; }
.gd-form { display: flex; flex-direction: column; gap: 0.9em; }
.gd-group { display: grid; grid-template-columns: 7em minmax(0, 1fr); gap: 0.6em; align-items: start; }
@container settings-window (max-width: 639px) { .gd-group { grid-template-columns: minmax(0, 1fr); gap: 0.3em; } }
.gd-group .gk { padding-top: 0.3em; font-size: var(--fs-xs); color: var(--ink-2); }
.gd-group .gv { display: flex; flex-direction: column; align-items: flex-start; gap: 0.35em; min-width: 0; }
.gd-pills { display: flex; flex-wrap: wrap; gap: 0.3em; }
.gd-pills button { padding: 0.25em 0.75em; border-radius: 999px; border: 1px solid var(--edge-1, rgb(128 128 128 / 0.4)); background: var(--surface-2, transparent); color: var(--ink-1, inherit); font-size: var(--fs-sm); }
.gd-pills button:hover:not(.on) { border-color: var(--ink-3); }
.gd-pills button.on { border-color: var(--gold); background: color-mix(in srgb, var(--gold) 18%, transparent); color: var(--gold); }
.sub-tabs { margin: 0.2em 0 0.6em; }
.sub-label { display: block; margin: 0.6em 0 0.2em; font-size: var(--fs-2xs); color: var(--ink-3); letter-spacing: 0.04em; }
.sub-label:first-child { margin-top: 0; }
.gd-look { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(17em, 100%), 1fr)); gap: 1em; align-items: start; }
.gd-opts { display: flex; flex-direction: column; align-items: flex-start; gap: 0.25em; }
.nested { margin-left: 1.6em; }
.chk.off { opacity: var(--dim-opacity, 0.5); }
.font-row { display: flex; align-items: center; gap: 0.5em; }
.font-row .num { min-width: 3.5em; color: var(--ink-2); }
.gd-preview-wrap { display: flex; flex-direction: column; gap: 0.3em; }
/* 預覽照 overlay 小卡(GuideCard.vue)的配色,固定深底 */
.gd-preview { width: 100%; max-width: 21em; padding: 0.45em 0.6em 0.5em; border-radius: 0.45em; background: #0b0d10; color: #f2efe6; line-height: 1.45; }
.pv-head { padding-bottom: 0.25em; border-bottom: 1px solid rgb(255 255 255 / 0.12); }
.pv-act { color: #d8aa4b; font-weight: 600; }
.pv-lv { margin-top: 0.1em; font-size: 0.82em; color: #c9d6e8; }
.pv-warn { color: #ffb35c; }
.pv-step { padding: 0.12em 0; }
.pv-reward { margin-left: 0.6em; font-size: 0.88em; color: #d8aa4b; }
.pv-list { list-style: disc; margin: 0.05em 0 0.1em 0.35em; padding-left: 1.25em; }
.pv-sub { list-style: none; margin: 0 0 0 0.6em; padding: 0; font-size: 0.9em; opacity: 0.85; }
.pv-sub .dir { font-style: italic; }
.k-quest { color: #d8aa4b; }
.k-kill { color: #ff8f80; }
.k-passive { color: #ffd76e; }
.k-spirit { color: #f39cff; }
.k-gem { color: #4fd8c8; }
.k-wp, .k-waypoint { color: #8fd3ff; }
.k-item { color: #9be39b; }
.k-area, .k-trial { color: #c8b8ff; }
.pv-plan { margin-top: 0.25em; padding: 0.2em 0.4em; border-radius: 0.3em; background: rgb(255 255 255 / 0.06); font-size: 0.92em; color: #d8aa4b; }
.pv-gem { margin-left: 0.4em; padding: 0 0.35em; border-radius: 0.25em; background: rgb(255 255 255 / 0.1); color: #f2efe6; }
.pv-next { margin-top: 0.3em; color: #ffb36b; font-size: 0.95em; }
.gd-preview.mono .k-quest, .gd-preview.mono .k-kill, .gd-preview.mono .k-passive, .gd-preview.mono .k-spirit, .gd-preview.mono .k-gem, .gd-preview.mono .k-wp, .gd-preview.mono .k-waypoint, .gd-preview.mono .k-item, .gd-preview.mono .k-area, .gd-preview.mono .k-trial, .gd-preview.mono .pv-next, .gd-preview.mono .pv-reward, .gd-preview.mono .pv-act, .gd-preview.mono .pv-plan, .gd-preview.mono .pv-warn { color: inherit; }
.warn { color: var(--warn, #e8b04a); font-size: var(--fs-xs); }
.gd-gemlist { list-style: none; margin: 0.4em 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.3em; }
.gd-gemlist li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.2em 0.7em; padding: 0.35em 0.5em; border-radius: 0.35em; background: var(--surface-2, rgb(128 128 128 / 0.12)); font-size: var(--fs-sm); }
.gd-gemlist .where { flex-basis: 100%; font-size: var(--fs-2xs); color: var(--ink-3); }
.gd-gemlist .take { color: var(--good, #6fbf73); }
.gd-gemlist .arrow { color: var(--ink-3); }
.gd-gemlist .to { color: #b9a6ff; }
</style>

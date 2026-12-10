<!--
  設定 › 章節助手 › 流派計畫(2026-12-06,使用者要求:實況主自己在設定(Electron 或瀏覽器預覽)編「哪裡換哪些技能 + 備註」,
  再用分享碼 / 匯出檔給觀眾)。不依賴 PoB:技能從遊戲資料的寶石清單挑。
  2026-12-06 重新設計:左邊計畫清單(使用中標記、新增 / 匯入),右邊編輯選中的計畫;
  階段是可收合的時間軸(收合時一行摘要:觸發點 + 寶石),新增的階段自動展開。編輯中 ≠ 使用中(「設為使用中」另外按)。
  資料模型與分享碼:core/src/campaign/plan.ts;存在 config.campaignGuide.plans / activePlan。
-->
<template>
  <section class="card gp" data-setting="guide-plan">
    <p class="lead">{{ t('ppz.guide.plan.lead') }}</p>
    <div class="gp-layout">
      <!-- 計畫清單 -->
      <aside class="gp-list" data-plan="list">
        <button v-for="(p, i) in plans" :key="i" type="button" class="gp-item" :class="{ sel: i === sel }" :data-plan-index="i" @click="select(i)">
          <span class="nm">{{ p.name }}</span>
          <span class="sub">{{ p.author || t('ppz.guide.plan.no_author') }} · {{ t('ppz.guide.plan.stages_n', { n: p.stages.length }) }}</span>
          <span v-if="i === activeIdx" class="badge" data-plan="active-badge">{{ t('ppz.guide.plan.in_use') }}</span>
        </button>
        <p v-if="!plans.length" class="placeholder">{{ t('ppz.guide.plan.empty') }}</p>
        <div class="gp-list-btns">
          <button class="btn sm" data-action="plan-new" :disabled="plans.length >= LIMITS.plans" @click="addPlan()">+ {{ t('ppz.guide.plan.new') }}</button>
          <button class="btn sm" :class="{ on: showImport }" data-action="plan-import-toggle" @click="showImport = !showImport">{{ t('ppz.guide.plan.import_short') }}</button>
        </div>
        <div v-if="showImport || !plans.length" class="gp-import">
          <textarea v-model="code" class="input code" rows="3" spellcheck="false" :placeholder="t('ppz.guide.plan.paste')" data-setting="guide-plan-code"></textarea>
          <button class="btn sm" data-action="plan-import" :disabled="!code.trim() || plans.length >= LIMITS.plans" @click="importText(code)">{{ t('ppz.guide.plan.import') }}</button>
          <label class="btn sm file">{{ t('ppz.guide.plan.import_file') }}
            <input type="file" accept=".json,.txt,application/json,text/plain" data-action="plan-import-file" @change="onFile">
          </label>
        </div>
        <span v-if="msg" :class="msgWarn ? 'warn' : 'note'" data-guide="plan-msg">{{ msg }}</span>
      </aside>

      <!-- 編輯選中的計畫 -->
      <div v-if="plan" class="gp-main">
        <div class="gp-meta">
          <input v-model="plan.name" class="input sm nm" :maxlength="LIMITS.name" :placeholder="t('ppz.guide.plan.name')" data-setting="plan-name">
          <input v-model="plan.author" class="input sm" :maxlength="LIMITS.author" :placeholder="t('ppz.guide.plan.author')" data-setting="plan-author">
          <select v-if="classes.length" class="select sm" :value="plan.cls ?? ''" data-setting="plan-class" @change="plan.cls = ($event.target as HTMLSelectElement).value || null">
            <option value="">{{ t('ppz.guide.plan.any_class') }}</option>
            <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
        </div>
        <div class="gp-bar">
          <label class="chk use"><input type="checkbox" :checked="sel === activeIdx" data-setting="guide-plan-active" @change="toggleUse"><span>{{ t('ppz.guide.plan.use') }}</span></label>
          <span class="grow" />
          <button class="btn sm" data-action="plan-copy-code" @click="copyCode">{{ copied ? t('ppz.guide.gem_copied') : t('ppz.guide.plan.copy_code') }}</button>
          <button class="btn sm" data-action="plan-save-file" @click="saveFile">{{ t('ppz.guide.plan.save_file') }}</button>
          <button class="btn sm" data-action="plan-dup" :disabled="plans.length >= LIMITS.plans" @click="dupPlan">{{ t('ppz.guide.plan.duplicate') }}</button>
          <button class="btn sm" :class="{ danger: confirmDel }" data-action="plan-delete" @click="delPlan">{{ confirmDel ? t('ppz.guide.plan.delete_confirm', { name: plan.name }) : t('ppz.guide.plan.delete') }}</button>
        </div>

        <ol class="stages">
          <li v-for="(s, si) in plan.stages" :key="s.id" class="stage" :class="{ open: isOpen(s.id) }" :data-stage="s.id">
            <div class="st-head">
              <button type="button" class="st-toggle" :aria-expanded="isOpen(s.id)" :aria-label="t(isOpen(s.id) ? 'ppz.guide.plan.collapse' : 'ppz.guide.plan.expand')" data-action="stage-toggle" @click="toggle(s.id)">
                <i class="fas" :class="isOpen(s.id) ? 'fa-chevron-down' : 'fa-chevron-right'" aria-hidden="true"></i>
              </button>
              <span class="st-no">{{ si + 1 }}</span>
              <input v-if="isOpen(s.id)" v-model="s.title" class="input sm grow" :maxlength="LIMITS.title" :placeholder="t('ppz.guide.plan.stage_title')" data-setting="stage-title">
              <button v-else type="button" class="st-sum" data-plan="stage-summary" @click="toggle(s.id)">
                <span class="when">{{ triggerText(s) }}</span>
                <span class="ttl">{{ s.title || summaryGems(s) || t('ppz.guide.plan.untitled') }}</span>
              </button>
              <button class="icon" :disabled="si === 0" :aria-label="t('ppz.guide.plan.up')" @click="move(si, -1)"><i class="fas fa-arrow-up" aria-hidden="true"></i></button>
              <button class="icon" :disabled="si === plan.stages.length - 1" :aria-label="t('ppz.guide.plan.down')" @click="move(si, 1)"><i class="fas fa-arrow-down" aria-hidden="true"></i></button>
              <button class="icon" data-action="stage-delete" :aria-label="t('ppz.guide.plan.delete_stage')" @click="plan.stages.splice(si, 1)"><i class="fas fa-times" aria-hidden="true"></i></button>
            </div>
            <div v-if="isOpen(s.id)" class="st-body">
              <!-- 觸發點:區域(章 → 區域)+ 等級;兩者都設 = 都達到才換 -->
              <div class="fld">
                <span class="k">{{ t('ppz.guide.plan.when') }}</span>
                <div class="v">
                  <select class="select sm" :value="actOf(s.at.area)" data-setting="stage-act" @change="setAct(s, Number(($event.target as HTMLSelectElement).value))">
                    <option :value="0">{{ t('ppz.guide.plan.any_area') }}</option>
                    <option v-for="n in actNums" :key="n" :value="n">{{ actText(n) }}</option>
                  </select>
                  <select v-if="s.at.area" class="select sm" :value="s.at.area" data-setting="stage-area" @change="s.at.area = ($event.target as HTMLSelectElement).value">
                    <option v-for="a in areasOf(actOf(s.at.area))" :key="a.id" :value="a.id">{{ a.name }}</option>
                  </select>
                  <label class="lv">{{ t('ppz.guide.plan.level') }}
                    <input class="input sm num" type="number" min="1" max="100" :value="s.at.level ?? ''" :placeholder="t('ppz.guide.plan.any')" data-setting="stage-level"
                      @change="setLevel(s, ($event.target as HTMLInputElement).value)">
                  </label>
                  <!-- 邊玩邊編:觸發點直接取小卡目前的區域與角色等級 -->
                  <button v-if="curArea" class="btn sm" data-action="stage-use-current" :title="t('ppz.guide.plan.use_current_tip')" @click="useCurrent(s)">{{ t('ppz.guide.plan.use_current') }}</button>
                </div>
              </div>
              <!-- 技能串法(2026-12-06 使用者要求:以串法為單位):每串一張卡片 = 名稱 + 孔數 + 主動技能 → 輔助 -->
              <div class="fld">
                <span class="k">{{ t('ppz.guide.plan.links') }}</span>
                <div class="v col">
                  <div v-for="(l, li) in s.links" :key="li" class="lk" data-plan="link">
                    <div class="lk-head">
                      <input v-model="l.label" class="input sm lk-name" :maxlength="LIMITS.label" :placeholder="t('ppz.guide.plan.link_label')" data-setting="link-label">
                      <span class="lk-n" :class="{ full: l.gems.length >= LIMITS.gems }">{{ t('ppz.guide.plan.sockets', { n: l.gems.length, max: LIMITS.gems }) }}</span>
                      <span class="grow" />
                      <button class="icon" :disabled="li === 0" :aria-label="t('ppz.guide.plan.up')" @click="moveLink(s, li, -1)"><i class="fas fa-arrow-up" aria-hidden="true"></i></button>
                      <button class="icon" :disabled="li === s.links.length - 1" :aria-label="t('ppz.guide.plan.down')" @click="moveLink(s, li, 1)"><i class="fas fa-arrow-down" aria-hidden="true"></i></button>
                      <button class="icon" data-action="link-delete" :aria-label="t('ppz.guide.plan.delete_link')" @click="s.links.splice(li, 1)"><i class="fas fa-times" aria-hidden="true"></i></button>
                    </div>
                    <div class="lk-gems">
                      <template v-for="(k, gi) in l.gems" :key="k">
                        <span v-if="gi === 1" class="lk-arrow" aria-hidden="true">+</span>
                        <span class="gp-chip" :class="[gemAttr(k), { main: gi === 0, support: isSupport(k) }]" data-plan="gem">
                          <span class="dot" aria-hidden="true" />
                          <button v-if="gi > 0 && !isSupport(k)" type="button" class="nm as-main" :title="t('ppz.guide.plan.set_main')" @click="setMain(l, gi)">{{ gemName(k) }}</button>
                          <span v-else class="nm">{{ gemName(k) }}</span>
                          <button type="button" class="x" :aria-label="t('ppz.guide.plan.remove_gem')" @click="l.gems.splice(gi, 1)">×</button>
                        </span>
                      </template>
                      <gem-picker v-if="picker" :gems="picker.gems" :link="l.gems.map(k => picker!.alias.get(k) ?? k)" :lang="guideLang()" :full="l.gems.length >= LIMITS.gems" :labels="guideData?.gemLabels" :tier="poe2" @pick="addGem(l, $event)" />
                    </div>
                  </div>
                  <button class="btn sm add-btn" data-action="link-add" :disabled="s.links.length >= LIMITS.links" @click="s.links.push({ gems: [], label: '' })">+ {{ t('ppz.guide.plan.link') }}</button>
                </div>
              </div>
              <!-- 備註 -->
              <div class="fld">
                <span class="k">{{ t('ppz.guide.plan.notes') }}</span>
                <div class="v col">
                  <div v-for="(n, ni) in s.notes" :key="'n' + ni" class="note-row">
                    <input v-model="n.text" class="input sm grow" :maxlength="LIMITS.note" :placeholder="t('ppz.guide.plan.note')" data-setting="stage-note">
                    <label class="chk"><input v-model="n.warn" type="checkbox"><span>{{ t('ppz.guide.plan.warn') }}</span></label>
                    <button class="icon" :aria-label="t('ppz.guide.plan.delete_note')" @click="s.notes.splice(ni, 1)"><i class="fas fa-times" aria-hidden="true"></i></button>
                  </div>
                  <button class="btn sm add-btn" data-action="note-add" :disabled="s.notes.length >= LIMITS.notes" @click="s.notes.push({ text: '', warn: false })">+ {{ t('ppz.guide.plan.note') }}</button>
                </div>
              </div>
            </div>
          </li>
        </ol>
        <p v-if="!plan.stages.length" class="placeholder">{{ t('ppz.guide.plan.no_stages') }}</p>
        <div class="gp-bar">
          <button class="btn sm" data-action="stage-add" :disabled="plan.stages.length >= LIMITS.stages" @click="addStage">+ {{ t('ppz.guide.plan.stage') }}</button>
          <button v-if="plan.stages.length > 1" class="btn sm" data-action="stage-sort" @click="sortByTrigger">{{ t('ppz.guide.plan.sort') }}</button>
          <button v-if="plan.stages.length" class="btn sm" data-action="stage-expand-all" @click="expandAll">{{ t(allOpen ? 'ppz.guide.plan.collapse_all' : 'ppz.guide.plan.expand_all') }}</button>
        </div>
        <p class="note">{{ t('ppz.guide.plan.order_note') }}</p>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '@/web/Config'
import { guideActivePlan, guideBlock, guideData, guideLang, guidePlans, guideSteps, isPoe2Guide, setGuideActivePlan } from '@/web/overlay/guide-state'
import GemPicker from './GemPicker.vue'
import { pickerGems } from './gem-picker'
import { actName, areaLabel, gemLabel, pickText } from '../../../../core/src/campaign/guide'
import {
  decodePlan, emptyPlan, encodePlan, normPlan, planFileText, planGame, sortStages, PLAN_LIMITS, type LevelingPlan, type PlanLink, type PlanStage
} from '../../../../core/src/campaign/plan'

const { t } = useI18n()
const config = AppConfig()
const g = computed(() => config.campaignGuide)
const LIMITS = PLAN_LIMITS
// 2026-12-11 PoE2 也有流派計畫:清單 / 使用中依目前遊戲(PoE1 `plans`、PoE2 `poe2Plans`)
const poe2 = computed(() => guideData.value ? isPoe2Guide() : config.game === 'poe2')
const game = computed<'poe1' | 'poe2'>(() => poe2.value ? 'poe2' : 'poe1')
const plans = computed(() => guidePlans(g.value))
const activeIdx = computed(() => guideActivePlan(g.value))

// 編輯中的計畫(預設 = 使用中的,沒有就第一份);與「使用中」分開
const sel = shallowRef(activeIdx.value >= 0 ? activeIdx.value : 0)
const plan = computed<LevelingPlan | null>(() => plans.value[sel.value] ?? null)
function select (i: number) { sel.value = i; confirmDel.value = false }
function toggleUse () { setGuideActivePlan(activeIdx.value === sel.value ? -1 : sel.value) }
// 換遊戲(瀏覽器預覽 / 視窗模式不重新啟動)→ 回到該遊戲使用中的計畫
watch(game, () => { select(activeIdx.value >= 0 ? activeIdx.value : 0) })

// 展開的階段(收合時一行摘要)
const open = reactive(new Set<string>())
const isOpen = (id: string) => open.has(id)
function toggle (id: string) { if (open.has(id)) open.delete(id); else open.add(id) }
const allOpen = computed(() => !!plan.value?.stages.length && plan.value.stages.every(s => open.has(s.id)))
function expandAll () {
  const st = plan.value?.stages ?? []
  if (allOpen.value) st.forEach(s => open.delete(s.id)); else st.forEach(s => open.add(s.id))
}

const classes = computed(() => {
  const d = guideData.value
  return d ? Object.keys(d.classes).map(id => ({ id, name: pickText(d.classes[id], guideLang()) })) : []
})

// 寶石(GemPicker 挑;主動技能放第一個,輔助接在後面)
const picker = computed(() => guideData.value ? pickerGems(guideData.value) : null)
const gemName = (k: string) => guideData.value ? gemLabel(guideData.value, k, guideLang()) : k
const isSupport = (k: string) => !!guideData.value?.gems[k]?.support
const gemAttr = (k: string) => guideData.value?.gems[k]?.attr ?? 'none'
function addGem (l: PlanLink, key: string) {
  if (l.gems.includes(key) || l.gems.length >= LIMITS.gems) return
  // 主動技能:這串還沒有主動技能 → 放最前面
  if (!isSupport(key) && !l.gems.some(k => !isSupport(k))) l.gems.unshift(key)
  else l.gems.push(key)
}
function setMain (l: PlanLink, i: number) {
  const [k] = l.gems.splice(i, 1)
  l.gems.unshift(k)
}
function moveLink (s: PlanStage, i: number, d: -1 | 1) {
  const j = i + d
  if (j < 0 || j >= s.links.length) return
  const [x] = s.links.splice(i, 1)
  s.links.splice(j, 0, x)
}
const summaryGems = (s: PlanStage) => s.links.map(l => l.gems[0]).filter(Boolean).map(gemName).join(t('ppz.guide.sep'))

// 章:資料的章(PoE2 有間章);章名照小卡(資料有 GGPK 章名就用)
const actNums = computed(() => guideData.value?.acts.map(a => a.act) ?? [])
const actText = (n: number) => actName(guideData.value, n, guideLang()) ?? t('ppz.guide.act', { n })
// 區域:每章依路線順序列出(不重複)
const actAreas = computed(() => {
  const d = guideData.value
  const out = new Map<number, Array<{ id: string, name: string }>>()
  if (!d) return out
  for (const a of d.acts) {
    const seen = new Set<string>()
    out.set(a.act, a.steps.filter(s => !seen.has(s.area) && seen.add(s.area)).map(s => ({ id: s.area, name: areaLabel(d, s.area, guideLang()) })))
  }
  return out
})
const areasOf = (act: number) => actAreas.value.get(act) ?? []
function actOf (area: string | null): number {
  if (!area) return 0
  for (const [act, list] of actAreas.value) if (list.some(a => a.id === area)) return act
  return 0
}
function setAct (s: PlanStage, act: number) {
  s.at.area = act ? areasOf(act)[0]?.id ?? null : null
}
function setLevel (s: PlanStage, v: string) {
  const n = Number(v)
  s.at.level = v.trim() && Number.isInteger(n) && n >= 1 && n <= 100 ? n : null
}
const curArea = computed(() => guideBlock.value[0]?.step.area ?? null)
function useCurrent (s: PlanStage) {
  const area = curArea.value
  if (area && actOf(area)) s.at.area = area
  const lv = g.value.charLevel
  if (lv != null && lv >= 1 && lv <= 100) s.at.level = lv
}
function triggerText (s: PlanStage): string {
  const d = guideData.value
  const parts: string[] = []
  if (s.at.area && d) parts.push(`${actText(actOf(s.at.area))} ${areaLabel(d, s.at.area, guideLang())}`)
  if (s.at.level != null) parts.push(t('ppz.guide.plan.lv', { n: s.at.level }))
  return parts.join(' · ') || t('ppz.guide.plan.from_start')
}

const newId = () => Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6)
function addPlan (p?: LevelingPlan) {
  const list = plans.value
  if (list.length >= LIMITS.plans) return
  const add = p ?? emptyPlan(t('ppz.guide.plan.default_name', { n: list.length + 1 }), game.value)
  if (game.value === 'poe2') add.game = 'poe2'
  else delete add.game
  list.push(add)
  select(list.length - 1)
  // 還沒有使用中的計畫 → 新的直接用
  if (activeIdx.value < 0) setGuideActivePlan(sel.value)
}
function dupPlan () {
  if (!plan.value) return
  const copy = normPlan(JSON.parse(JSON.stringify(plan.value)))!
  copy.name = `${copy.name} (2)`.slice(0, LIMITS.name)
  addPlan(copy)
}
// 刪除按兩次(第一次按鈕變「確定刪除?」,3 秒內再按才刪;overlay 裡不用 window.confirm)
const confirmDel = shallowRef(false)
let delTimer: ReturnType<typeof setTimeout> | undefined
function delPlan () {
  if (!plan.value) return
  if (!confirmDel.value) {
    confirmDel.value = true
    clearTimeout(delTimer)
    delTimer = setTimeout(() => { confirmDel.value = false }, 3000)
    return
  }
  confirmDel.value = false
  const i = sel.value
  plans.value.splice(i, 1)
  if (activeIdx.value === i) setGuideActivePlan(-1)
  else if (activeIdx.value > i) setGuideActivePlan(activeIdx.value - 1)
  select(Math.max(0, i - 1))
}
function addStage () {
  const p = plan.value
  if (!p) return
  // 新階段先複製上一階段的連結(通常只換一兩顆),並展開
  const prev = p.stages[p.stages.length - 1]
  const id = newId()
  p.stages.push({ id, title: '', at: { area: null, level: null }, links: prev ? prev.links.map(l => ({ gems: [...l.gems], label: l.label })) : [{ gems: [], label: '' }], notes: [] })
  open.add(id)
}
function move (i: number, d: number) {
  const st = plan.value?.stages
  if (!st) return
  const [x] = st.splice(i, 1)
  st.splice(i + d, 0, x)
}
function sortByTrigger () {
  const p = plan.value
  if (p) p.stages = sortStages(p, guideSteps.value)
}

// ---- 匯入 / 匯出 ----
const showImport = shallowRef(false)
const code = shallowRef('')
const msg = shallowRef('')
const msgWarn = shallowRef(false)
const copied = shallowRef(false)
function say (text: string, warn = false) { msg.value = text; msgWarn.value = warn }
async function importText (text: string) {
  const p = await decodePlan(text)
  if (!p) { say(t('ppz.guide.plan.bad_code'), true); return }
  // 另一代的計畫(寶石 key 不同)不收:提示切遊戲再匯入
  if (planGame(p) !== game.value) { say(t('ppz.guide.plan.wrong_game', { game: planGame(p) === 'poe2' ? 'PoE2' : 'PoE1' }), true); return }
  addPlan(p)
  code.value = ''
  showImport.value = false
  say(t('ppz.guide.plan.imported', { name: p.name, n: p.stages.length }))
  console.log(`[guide] 匯入流派計畫「${p.name}」${p.stages.length} 階段`)
}
async function onFile (e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (!f) return
  if (f.size > 256 * 1024) { say(t('ppz.guide.plan.bad_code'), true); return }
  await importText(await f.text())
}
async function copyCode () {
  if (!plan.value) return
  try {
    await navigator.clipboard.writeText(await encodePlan(plan.value))
    copied.value = true
    setTimeout(() => { copied.value = false }, 1500)
  } catch (err) { console.warn('[guide] 複製分享碼失敗', err) }
}
function saveFile () {
  if (!plan.value) return
  const url = URL.createObjectURL(new Blob([planFileText(plan.value)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${plan.value.name.replace(/[\\/:*?"<>|]+/g, '_') || 'plan'}.eaplan.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
</script>

<style scoped>
.gp-layout { display: grid; grid-template-columns: minmax(10em, 13em) minmax(0, 1fr); gap: 0.9em; align-items: start; }
@container settings-window (max-width: 639px) {
  .gp-layout { grid-template-columns: minmax(0, 1fr); }
}
.gp-list { display: flex; flex-direction: column; gap: 0.3em; }
.gp-item { position: relative; display: flex; flex-direction: column; gap: 0.1em; padding: 0.4em 0.55em; border-radius: 0.4em; text-align: left; border: 1px solid transparent; background: var(--surface-2, rgb(128 128 128 / 0.12)); }
.gp-item:hover { border-color: var(--edge-1, rgb(128 128 128 / 0.4)); }
.gp-item.sel { border-color: var(--gold); }
.gp-item .nm { font-size: var(--fs-sm); color: var(--ink-0); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-right: 3.5em; }
.gp-item .sub { font-size: var(--fs-2xs); color: var(--ink-3); }
.gp-item .badge { position: absolute; top: 0.35em; right: 0.4em; padding: 0 0.4em; border-radius: 0.3em; font-size: var(--fs-2xs); background: var(--gold); color: var(--on-gold, #17120a); }
.gp-list-btns { display: flex; flex-wrap: wrap; gap: 0.3em; margin-top: 0.2em; }
.gp-import { display: flex; flex-wrap: wrap; gap: 0.3em; }
.code { width: 100%; font-family: monospace; font-size: 0.85em; resize: vertical; }
.file { position: relative; overflow: hidden; cursor: pointer; }
.file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.gp-main { min-width: 0; }
.gp-meta { display: flex; flex-wrap: wrap; gap: 0.4em; }
.gp-meta .input { width: 10em; }
.gp-meta .nm { flex: 1; min-width: 10em; font-weight: 600; }
.gp-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35em; margin: 0.45em 0; }
.chk.use { font-weight: 600; }
.btn.danger { color: var(--bad); border-color: var(--bad); }
.grow { flex: 1; min-width: 0; }
.stages { list-style: none; margin: 0.3em 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.35em; position: relative; }
.stage { border: 1px solid var(--edge-0, rgb(128 128 128 / 0.3)); border-radius: 0.4em; padding: 0.3em 0.4em; background: var(--surface-1, transparent); }
.stage.open { border-color: color-mix(in srgb, var(--gold) 55%, transparent); }
.st-head { display: flex; align-items: center; gap: 0.3em; }
.st-toggle { width: 1.6em; height: 1.6em; border-radius: 0.3em; color: var(--ink-2); }
.st-no { min-width: 1.4em; text-align: center; color: var(--gold); font-weight: 600; }
.st-sum { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 0.6em; text-align: left; background: none; padding: 0.15em 0; }
.st-sum .when { flex: none; font-size: var(--fs-xs); color: var(--ink-2); }
.st-sum .ttl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-0); }
.st-body { display: flex; flex-direction: column; gap: 0.4em; margin: 0.4em 0 0.15em 3.4em; }
.fld { display: grid; grid-template-columns: 4.5em minmax(0, 1fr); gap: 0.5em; align-items: start; }
.fld > .k { padding-top: 0.35em; font-size: var(--fs-xs); color: var(--ink-2); }
.fld > .v { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35em; min-width: 0; }
.fld > .v.col { flex-direction: column; flex-wrap: nowrap; align-items: stretch; }
.lv { display: flex; align-items: center; gap: 0.3em; font-size: var(--fs-xs); color: var(--ink-2); }
.num { width: 4.5em; }
.note-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3em; }
.add-btn { align-self: flex-start; }
.lk { min-width: 0; display: flex; flex-direction: column; gap: 0.35em; padding: 0.4em 0.5em; border-radius: 0.4em; border: 1px solid var(--edge-0, rgb(128 128 128 / 0.3)); background: var(--surface-2, rgb(128 128 128 / 0.08)); }
.lk-head { display: flex; align-items: center; gap: 0.35em; }
.lk-name { flex: 0 1 12em; width: auto; min-width: 5em; }
.lk-n { white-space: nowrap; font-size: var(--fs-2xs); color: var(--ink-3); font-variant-numeric: tabular-nums; }
.lk-n.full { color: var(--gold); }
.lk-gems { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3em; }
.lk-arrow { color: var(--ink-3); font-weight: 600; padding: 0 0.1em; }
.gp-chip { display: inline-flex; align-items: center; gap: 0.3em; padding: 0.12em 0.2em 0.12em 0.45em; border-radius: 0.35em; border: 1px solid transparent; background: var(--surface-3, rgb(128 128 128 / 0.2)); font-size: var(--fs-sm); }
.gp-chip.main { border-color: var(--gold); font-weight: 600; }
.gp-chip.support { font-size: var(--fs-xs); }
.gp-chip .dot { width: 0.65em; height: 0.65em; border-radius: 50%; background: #c8c8c8; box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.35); }
.gp-chip.str .dot { background: #d9534f; }
.gp-chip.dex .dot { background: #4caf50; }
.gp-chip.int .dot { background: #4a8fe0; }
.gp-chip .as-main { background: none; padding: 0; color: inherit; text-decoration: underline dotted; cursor: pointer; }
.gp-chip .x { padding: 0 0.25em; opacity: 0.6; background: none; }
.gp-chip .x:hover { opacity: 1; }
.icon { width: 1.8em; height: 1.8em; border-radius: 0.3em; opacity: 0.75; }
.icon:hover:not(:disabled) { opacity: 1; background: rgb(128 128 128 / 0.2); }
.icon:disabled { opacity: 0.25; }
.note, .placeholder { font-size: var(--fs-2xs); color: var(--ink-3); font-weight: normal; }
p.note { margin: 0.4em 0 0; }
.warn { color: var(--warn, #e8b04a); font-size: var(--fs-xs); }
</style>

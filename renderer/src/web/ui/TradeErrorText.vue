<!--
  查價錯誤框的說明(2026-12-19):限流 / Cloudflare / 交易站故障 / 網路不通 → 一般說明與怎麼辦;其他錯誤照舊顯示原文。
  login / cloudflare 直接放「開啟驗證視窗」按鈕(2026-12-30 使用者要求),不必去設定頁找。
  兩代 TradeListing 以 `@/web/ui/TradeErrorText.vue` 使用;分類在 renderer/src/web/trade-error.ts。
-->
<template>
  <div v-if="info" :data-trade-error="info.kind">
    <p class="trade-error-title">{{ t(`ppz.trade_error.${info.kind}.title`) }}</p>
    <p>{{ body }}</p>
    <button v-if="info.kind === 'login' || info.kind === 'cloudflare'" type="button" class="btn primary trade-error-open"
      data-action="trade-check" @click.prevent="openTradeCheck">{{ t(info.kind === 'login' ? 'ppz.trade_error.login.open' : 'ppz.trade_captcha_open') }}</button>
    <p class="trade-error-note">{{ t('ppz.trade_error.not_app') }}<template v-if="info.status"> (HTTP {{ info.status }})</template></p>
  </div>
  <p v-else>Error: {{ error }}</p>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { classifyTradeError, trackTooComplex } from '../trade-error'
import { openTradeCheck } from '../trade-site'

const props = defineProps<{ error: string }>()
const { t } = useI18n()

const info = computed(() => classifyTradeError(props.error))
watch(() => info.value?.kind === 'login', (on, _old, onCleanup) => {
  if (!on) return
  trackTooComplex(1)
  onCleanup(() => { trackTooComplex(-1) })
}, { immediate: true })
const body = computed(() => {
  const i = info.value
  if (!i) return ''
  if (i.kind !== 'rate_limit' || !i.seconds) return t(`ppz.trade_error.${i.kind}.body`)
  const s = i.seconds
  const wait = s < 60 ? t('ppz.trade_error.seconds', { n: s }) : t('ppz.trade_error.minutes', { n: Math.ceil(s / 60) })
  return i.until
    ? t('ppz.trade_error.rate_limit.body_until', { wait, until: i.until })
    : t('ppz.trade_error.rate_limit.body_wait', { wait })
})
</script>

<style scoped>
.trade-error-title {
  color: var(--ink-0);
  font-size: var(--fs-sm);
  font-weight: 600;
}
.trade-error-open {
  margin: 0.5em 0;
}
.trade-error-note {
  color: var(--ink-2);
}
</style>

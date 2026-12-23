<!-- 掛單的價格帶了幾條詞綴條件 + 一鍵改查同基底、不看詞綴(mods-condition.ts) -->
<template>
  <div class="listing-mods-hint" :data-listing-mods-hint="ignored ? 'ignored' : 'applied'">
    <span>{{ ignored ? t('ppz.listing.mods_ignored') : t('ppz.listing.mods_applied', { n: count }) }}</span>
    <button type="button" class="btn" data-action="listing-toggle-mods" @click="$emit('toggle')">{{
      t(ignored ? 'ppz.listing.mods_restore' : 'ppz.listing.mods_ignore')
    }}</button>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'

defineProps<{ count: number, ignored: boolean }>()
defineEmits<{ (e: 'toggle'): void }>()
const { t } = useI18n()
</script>

<style>
.listing-mods-hint {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5em;
  margin-bottom: 0.4em;
  color: var(--ink-2);
}
.listing-mods-hint > span { flex: 1 1 12em; }
.listing-mods-hint[data-listing-mods-hint="ignored"] > span { color: var(--warn); }
</style>

<!-- 查價條件「詞綴數量」的全部 / 前綴 / 後綴切換(2026-12-31),兩代 FilterModifier 共用;邏輯在 core games/mod-count.ts -->
<template>
  <mod-seg data-action="mod-count" :aria-label="t('ppz.mod_count.group')" :options="options"
    :model-value="filter.modCount!.kind" @update:model-value="choose" />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { MOD_COUNT_KINDS, selectModCount, type ModCountFilter, type ModCountKind } from '@exile-appraiser/core/games/mod-count'
import ModSeg from './ModSeg.vue'

const props = defineProps<{ filter: ModCountFilter }>()
const { t } = useI18n()

const options = computed(() => MOD_COUNT_KINDS.map(value => ({ value, label: t(`ppz.mod_count.${value}`) })))

function choose (kind: string) {
  selectModCount(props.filter, kind as ModCountKind)
}
</script>

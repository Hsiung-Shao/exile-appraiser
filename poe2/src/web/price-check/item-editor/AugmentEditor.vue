<!-- exile-appraiser: 2026-12-21 呈現層已改寫(守則 6 例外):翻譯、存檔回饋、圖示後備、選了符文直接放進空插槽;資料與 useAugment 計算不變 -->
<template>
  <div v-if="item?.augmentSockets" class="p-2">
    <div class="flex flex-row justify-between">
      <div class="grid grid-cols-6 gap-2">
        <!-- List of current augments -->
        <template
          v-for="(augment, index) of item.augmentSockets.augments"
          :key="`${index}+${augment?.refName}`"
        >
          <div
            class="rounded-full border-2 border-transparent"
            :class="{
              'hover:bg-gray-700 hover:border-gray-500 cursor-pointer':
                selectedAugment && (augment === null || !augment.socketBound),
              'border-red-900 cursor-not-allowed': augment?.socketBound,
            }"
          >
            <img
              :src="
                augment
                  ? itemIconSrc(augment.icon)
                  : '/images/augments/empty-socket.png'
              "
              :title="augment?.name"
              class="w-8 h-8"
              :onclick="() => replaceAugment(index)"
              @error="onItemIconError"
            />
          </div>
        </template>
      </div>
      <div class="flex items-center gap-x-1">
        <!-- price of augments -->
        <i class="fas fa-arrow-right text-gray-600 px-1 text-sm" />
        <item-sum-price
          :items="
            item.augmentSockets.augments.map((augment) =>
              augment ? augment.baseItem : null,
            )
          "
        />
      </div>
    </div>
    <!-- exile-appraiser: 2026-12-21 使用者回報「選了符文 DPS 沒變」:原本要先選、再點上方插槽,沒有任何說明 -->
    <div class="text-gray-500 text-sm mt-1">{{ t("ppz.augment.hint") }}</div>
    <hr class="my-2 border-gray-700" />
    <div>
      <!-- augment adding section -->
      <ui-tabs
        v-if="displayGroups"
        v-model="mainTab"
        :tabs="['Rune', 'Soul Core', 'Idol', 'Legacy', 'Other']"
        :labels="tabLabels"
      >
        <template #default="{ selected }">
          <ui-tabs
            v-if="selected === 'Rune'"
            v-model="runeTab"
            :tabs="['Lesser', 'Normal', 'Greater', 'Perfect', 'Other']"
            :labels="tabLabels"
          >
            <template #default="{ selected }">
              <augments-list
                v-if="selected === 'Lesser'"
                :augments="displayGroups.Rune.Lesser"
                :selectedAugment="selectedAugment"
                @update:selectedAugment="pickAugment"
              />
              <augments-list
                v-else-if="selected === 'Normal'"
                :augments="displayGroups.Rune.Normal"
                :selectedAugment="selectedAugment"
                @update:selectedAugment="pickAugment"
              />
              <augments-list
                v-else-if="selected === 'Greater'"
                :augments="displayGroups.Rune.Greater"
                :selectedAugment="selectedAugment"
                @update:selectedAugment="pickAugment"
              />
              <augments-list
                v-else-if="selected === 'Perfect'"
                :augments="displayGroups.Rune.Perfect"
                :selectedAugment="selectedAugment"
                @update:selectedAugment="pickAugment"
              />
              <augments-list
                v-else-if="selected === 'Other'"
                :augments="displayGroups.Rune.Other"
                :selectedAugment="selectedAugment"
                @update:selectedAugment="pickAugment"
              />
            </template>
          </ui-tabs>
          <ui-tabs
            v-else-if="selected === 'Soul Core'"
            v-model="soulCoreTab"
            :tabs="['Normal', 'Special']"
            :labels="tabLabels"
          >
            <template #default="{ selected }">
              <augments-list
                v-if="selected === 'Normal'"
                :augments="displayGroups.SoulCore.Normal"
                :selectedAugment="selectedAugment"
                @update:selectedAugment="pickAugment"
              />
              <augments-list
                v-else-if="selected === 'Special'"
                :augments="displayGroups.SoulCore.Special"
                :selectedAugment="selectedAugment"
                @update:selectedAugment="pickAugment"
              />
            </template>
          </ui-tabs>
          <augments-list
            v-else-if="selected === 'Idol'"
            :augments="displayGroups.Idol"
            :selectedAugment="selectedAugment"
                @update:selectedAugment="pickAugment"
          />
          <augments-list
            v-else-if="selected === 'Legacy'"
            :augments="displayGroups.Legacy"
            :selectedAugment="selectedAugment"
                @update:selectedAugment="pickAugment"
          />
          <augments-list
            v-else-if="selected === 'Other'"
            :augments="displayGroups.Other"
            :selectedAugment="selectedAugment"
                @update:selectedAugment="pickAugment"
          />
        </template>
      </ui-tabs>
    </div>
    <hr class="my-2 border-gray-700" />
    <div class="flex flex-row justify-between">
      <div class="flex flex-row gap-1">
        <div>{{ t("ppz.augment.save_type") }}</div>
        <select v-model="saveType" class="p-1 rounded-sm bg-gray-700 w-28">
          <option value="class">
            {{ categoryLabel }}
          </option>
          <option
            v-if="item.category === 'Wand' || item.category === 'Staff'"
            value="casterWeapon"
          >
            {{ t("ppz.augment.caster_weapon") }}
          </option>
          <option v-if="isMaritalWeapon" value="maritalWeapon">
            {{ t("ppz.augment.martial_weapon") }}
          </option>
          <option v-if="isArmour" value="armour">
            {{ t("ppz.augment.armour") }}
          </option>
          <option value="all">{{ t("ppz.augment.all") }}</option>
        </select>
      </div>
      <div class="flex flex-row gap-1">
        <button
          @click="handleClear"
          class="btn hover:bg-red-800 active:bg-gray-900"
        >
          {{ t("ppz.augment.clear") }}
        </button>

        <!-- exile-appraiser: 2026-12-21 使用者回報「點 Save 沒有反應」:存檔有寫進設定,但畫面沒有任何回饋 → 按下後顯示「已儲存 / 已清除」約 1.5 秒 -->
        <button
          v-if="saveButtonState === 'save'"
          @click="handleSave"
          class="btn hover:bg-green-800 active:bg-gray-900"
        >
          {{ t("ppz.augment.save") }}
        </button>
        <span
          v-else
          class="btn bg-green-800 text-gray-100"
          role="status"
          data-augment="saved"
        >
          {{
            t(
              saveButtonState === "cleared"
                ? "ppz.augment.cleared"
                : "ppz.augment.saved",
            )
          }}
        </span>
      </div>
    </div>
  </div>
  <div v-else class="p-2 text-gray-500">
    {{ t("ppz.augment.none") }}
  </div>
</template>

<script lang="ts">
import { AugmentGroup, GROUPED_AUGMENTS, ITEM_BY_REF } from "@/assets/data";
import { ItemCategory, ParsedItem } from "@/parser";
import {
  computed,
  defineComponent,
  PropType,
  ref,
  shallowRef,
  watch,
} from "vue";
import ItemSumPrice from "@/web/ui/ItemSumPrice.vue";
import UiTabs from "@/web/ui/UiTabs.vue";
import AugmentsList from "./AugmentsList.vue";
import { useAugment, getCategoryGroups } from "./augment";
import { AppConfig } from "@/web/Config";
import { EditorItem } from "@/parser/ParsedItem";
import { buildEditorItems } from "@/parser/augment-builder";
import { AugmentSaveType } from "./item-editor";
import { useI18nNs } from "@/web/i18n";
import { PriceCheckWidget } from "@/web/overlay/widgets";
import { ARMOUR, MARTIAL_WEAPON } from "@/parser/meta";
// exile-appraiser: 2026-12-21 翻譯、存檔回饋、圖示後備、選了符文直接放進空插槽(見模板註解)
import { CATEGORY_TO_TRADE_ID } from "../trade/pathofexile-trade";
import { itemIconSrc, onItemIconError } from "@/web/ui/item-icon";
import { firstEmptySocket } from "./item-editor";

export default defineComponent({
  props: {
    item: {
      type: Object as PropType<ParsedItem>,
    },
  },
  components: {
    AugmentsList,
    ItemSumPrice,
    UiTabs,
  },
  setup(props) {
    const mainTab = shallowRef("Rune");
    const runeTab = shallowRef("Greater");
    const soulCoreTab = shallowRef("Normal");

    const saveType = shallowRef<AugmentSaveType>(AugmentSaveType.Class);
    const saveButtonState = shallowRef<"save" | "saved" | "cleared">("save");
    let flashTimer: ReturnType<typeof setTimeout> | undefined;
    function flash(state: "saved" | "cleared") {
      saveButtonState.value = state;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        saveButtonState.value = "save";
      }, 1500);
    }

    const selectedAugment = shallowRef<EditorItem | undefined>();
    // TODO: see if this can be better
    function resetSelectedAugment() {
      selectedAugment.value = buildEditorItems(
        [ITEM_BY_REF("ITEM", "Greater Iron Rune")![0]],
        props.item?.category ?? ItemCategory.Unknown,
      )[0];
    }
    resetSelectedAugment();

    const augmentCache = new Map<ItemCategory, AugmentGroup<EditorItem>>();
    const displayGroups = ref<AugmentGroup<EditorItem> | null>(null);

    watch(
      () => AppConfig().language,
      (curr, prev) => {
        if (curr === prev) return;
        // clear cache
        augmentCache.clear();
        displayGroups.value = null;
      },
      { immediate: true },
    );

    watch(
      () => props.item?.category,
      (curr, prev) => {
        if (curr === prev && displayGroups.value) return;
        if (!curr) {
          displayGroups.value = null;
          return;
        }

        const augment = augmentCache.get(curr);
        if (augment) {
          displayGroups.value = augment;
          return;
        }

        // have category, cache miss => load data
        const augmentData = getCategoryGroups(GROUPED_AUGMENTS, curr);
        augmentCache.set(curr, augmentData);
        displayGroups.value = augmentData;
        resetSelectedAugment();
      },
      { immediate: true },
    );
    const savedConfig = computed(
      () => AppConfig<PriceCheckWidget>("price-check")!.savedAugments,
    );

    function getSaveType() {
      switch (saveType.value) {
        case AugmentSaveType.Class:
          return props.item?.category ?? "Unknown";
        case AugmentSaveType.CasterWeapon:
          return "casterWeapon";
        case AugmentSaveType.MaritalWeapon:
          return "maritalWeapon";
        case AugmentSaveType.Armour:
          return "armour";
        case AugmentSaveType.All:
          return "all";
        default:
          return props.item?.category ?? "Unknown";
      }
    }

    function handleSave() {
      const s = getSaveType();
      savedConfig.value[s] =
        props.item?.augmentSockets?.augments.map((a) => a?.refName ?? null) ??
        [];
      flash("saved");
    }
    function handleClear() {
      const s = getSaveType();
      savedConfig.value[s] = [];
      flash("cleared");
    }

    const { t } = useI18nNs("item_editor");
    const TAB_KEYS: Record<string, string> = {
      Rune: "rune",
      "Soul Core": "soul_core",
      Idol: "idol",
      Legacy: "legacy",
      Other: "other",
      Lesser: "lesser",
      Normal: "normal",
      Greater: "greater",
      Perfect: "perfect",
      Special: "special",
    };
    const tabLabels = computed(() =>
      Object.fromEntries(
        Object.entries(TAB_KEYS).map(([k, v]) => [k, t(`ppz.augment.tab.${v}`)]),
      ),
    );
    const categoryLabel = computed(() => {
      const id = props.item?.category
        ? CATEGORY_TO_TRADE_ID.get(props.item.category)
        : undefined;
      return id
        ? t(`item_category.${id.replace(".", "_")}`)
        : (props.item?.category ?? "Unknown");
    });

    function replaceAugment(index: number) {
      if (
        !props.item?.augmentSockets ||
        !selectedAugment.value ||
        props.item.augmentSockets.augments[index]?.socketBound
      )
        return;

      // replace augment
      useAugment(props.item, selectedAugment.value, index);
    }

    return {
      t,
      mainTab,
      runeTab,
      soulCoreTab,
      selectedAugment,
      displayGroups,
      saveType,
      saveButtonState,
      replaceAugment,
      // 選了符文:有空插槽就直接放進第一個空插槽;沒有空插槽只選取,點上方插槽才替換
      pickAugment: (augment: EditorItem) => {
        selectedAugment.value = augment;
        const empty = firstEmptySocket(props.item?.augmentSockets?.augments);
        if (empty !== -1) replaceAugment(empty);
      },
      tabLabels,
      categoryLabel,
      itemIconSrc,
      onItemIconError,
      selectAugment: (augment: EditorItem) => {
        selectedAugment.value = augment;
      },
      handleSave,
      handleClear,
      isMaritalWeapon: computed(
        () =>
          props.item &&
          props.item.category &&
          MARTIAL_WEAPON.has(props.item.category),
      ),
      isArmour: computed(
        () =>
          props.item && props.item.category && ARMOUR.has(props.item.category),
      ),
    };
  },
});
</script>

<style lang="postcss" module>
/* exile-appraiser: 價格色 #e4c29a → --c-currency(淺色主題有深一階的值) */
.golden {
  color: var(--c-currency);
}
</style>

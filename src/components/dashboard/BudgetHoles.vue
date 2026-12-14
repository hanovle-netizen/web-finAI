<!-- «Дыры в бюджете»: перерасход и прогноз перерасхода. -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import { categoryGlyph } from '../../composables/categoryIcons';
import type { BudgetHole } from '../../types';
import AppIcon from '../base/AppIcon.vue';
import SectionTitle from '../base/SectionTitle.vue';

const props = defineProps<{ holes: BudgetHole[] }>();
const toggled = ref<boolean | null>(null);
const open = computed(() => toggled.value ?? props.holes.length <= 2);
const colorOf = (hole: BudgetHole) => (hole.severity === 'over_budget' ? 'var(--expense)' : '#ff9800');
</script>

<template>
  <div class="holes">
    <button type="button" class="plain" :aria-expanded="open" @click="toggled = !open">
      <SectionTitle :title="`Дыры в бюджете · ${holes.length}`">
        <AppIcon name="keyboard_arrow_down" class="rotate" :class="{ open }" />
      </SectionTitle>
    </button>
    <div class="collapse" :class="{ open }">
      <div>
        <div
          v-for="(hole, i) in holes" :key="i" class="hole"
          :style="{ color: colorOf(hole), background: `color-mix(in srgb, ${colorOf(hole)} 12%, transparent)` }"
        >
          <AppIcon :name="categoryGlyph(hole.icon)" :size="20" /><span>{{ hole.message }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

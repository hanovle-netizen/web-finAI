<!-- categories_screen.dart. -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../components/base/AppIcon.vue';
import CategoryBadge from '../components/base/CategoryBadge.vue';
import FabButton from '../components/base/FabButton.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import CategoryEditor from '../components/overlays/CategoryEditor.vue';
import { useSessionStore } from '../stores/session';
import { useUiStore } from '../stores/ui';

const session = useSessionStore();
const ui = useUiStore();
const groups = computed(() =>
  ([['expense', 'Траты'], ['income', 'Доходы']] as const).map(([type, title]) => ({
    title, items: session.categories.filter((c) => c.type === type),
  })));
</script>

<template>
  <ScreenPage title="Категории" back>
    <div class="with-fab">
      <p class="hint">Категории общие для всех разделов. Стандартные удалить нельзя — их можно переименовать.</p>
      <template v-for="group in groups" :key="group.title">
        <b class="group-head">{{ group.title }}</b>
        <button v-for="c in group.items" :key="c.id" type="button" class="list-tile" @click="ui.sheet(CategoryEditor, { category: c })">
          <CategoryBadge :icon="c.icon" :color="c.color" />
          <span class="grow"><span class="body-large">{{ c.name }}</span><span v-if="c.is_default" class="sub">Стандартная</span></span>
          <AppIcon name="chevron_right" />
        </button>
      </template>
    </div>
  </ScreenPage>
  <FabButton label="Новая категория" @click="ui.sheet(CategoryEditor)" />
</template>

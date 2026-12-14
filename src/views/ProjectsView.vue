<!-- projects_screen.dart. -->
<script setup lang="ts">
import { useRouter } from 'vue-router';
import AppIcon from '../components/base/AppIcon.vue';
import EmptyState from '../components/base/EmptyState.vue';
import FabButton from '../components/base/FabButton.vue';
import IconButton from '../components/base/IconButton.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import NameDialog from '../components/overlays/NameDialog.vue';
import { useFinanceStore } from '../stores/finance';
import { useSessionStore } from '../stores/session';
import { useUiStore } from '../stores/ui';
import type { Project } from '../types';

const session = useSessionStore();
const finance = useFinanceStore();
const ui = useUiStore();
const router = useRouter();

const edit = (project?: Project) =>
  ui.dialog(NameDialog, {
    title: project ? 'Переименовать проект' : 'Новый проект',
    initial: project?.name,
    ok: project ? 'Сохранить' : 'Создать',
    hint: 'Например «Дом на сутки»',
    showHint: true,
    save: (name: string) => (project ? finance.updateProject(project.id, name) : finance.createProject(name)),
  });

async function archive(project: Project): Promise<void> {
  const yes = await ui.confirm({
    title: `Убрать проект «${project.name}»?`,
    text: 'Проект скроется из списков и форм. Операции, которые к нему привязаны, останутся на месте.',
    ok: 'Убрать',
  });
  if (yes) await finance.deleteProject(project.id);
}
</script>

<template>
  <ScreenPage title="Проекты" back>
    <div class="with-fab">
      <p class="subtitle-center">Раздел «{{ session.currentLedger?.name ?? '' }}»</p>
      <template v-if="finance.projects.length">
        <div v-for="p in finance.projects" :key="p.id" class="list-tile">
          <AppIcon name="folder_outlined" color="var(--seed)" />
          <button type="button" class="grow tile-main" @click="router.push(`/history?project=${p.id}`)"><span class="body-large">{{ p.name }}</span></button>
          <IconButton icon="edit_outlined" label="Переименовать" @click="edit(p)" />
          <IconButton icon="archive_outlined" label="Убрать проект" class="danger-text" @click="archive(p)" />
        </div>
      </template>
      <EmptyState v-else>В этом разделе пока нет проектов.<br />Проект — это объект внутри раздела, например «Дом на сутки».</EmptyState>
    </div>
  </ScreenPage>
  <FabButton label="Новый проект" @click="edit()" />
</template>

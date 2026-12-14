import 'material-icons/iconfont/filled.css';
import 'material-icons/iconfont/outlined.css';
import 'material-icons/iconfont/round.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import './styles.css';

import { createPinia } from 'pinia';
import { createApp } from 'vue';
import { createWebHashHistory } from 'vue-router';
import App from './App.vue';
import { createAppRouter } from './router';
import { useSessionStore } from './stores/session';

const pinia = createPinia();
createApp(App).use(pinia).use(createAppRouter(createWebHashHistory())).mount('#app');
void useSessionStore(pinia).init();

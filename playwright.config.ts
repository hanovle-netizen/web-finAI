import { defineConfig } from '@playwright/test';

// Без переменных тесты сами поднимают демо-сервер на временной базе и собранный веб.
// С E2E_WEB и E2E_API они идут против уже выложенного демо.
const external = Boolean(process.env.E2E_WEB);
const API = process.env.E2E_API ?? 'http://localhost:8123';

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    baseURL: process.env.E2E_WEB ?? 'http://localhost:8091/',
    channel: 'chrome',
    viewport: { width: 390, height: 780 },
    locale: 'ru-RU',
    screenshot: 'only-on-failure',
  },
  webServer: external
    ? undefined
    : [
        { command: 'bash e2e/backend.sh', url: `${API}/health`, timeout: 120_000 },
        {
          command: `VITE_API_URL=${API} npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --port 8091 --strictPort`,
          url: 'http://localhost:8091/',
          timeout: 120_000,
        },
      ],
});

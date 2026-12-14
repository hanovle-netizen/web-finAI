/// <reference types="vitest/config" />
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  // './' — одна и та же сборка работает и с корня домена, и из подпапки GitHub Pages.
  base: './',
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    coverage: {
      include: ['src/**/*.{ts,vue}'],
      exclude: ['src/main.ts', 'src/types.ts', 'src/env.d.ts'],
      thresholds: { statements: 90, branches: 80, functions: 85, lines: 90 },
    },
  },
});

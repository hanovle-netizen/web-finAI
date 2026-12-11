import { defineConfig } from 'vite';

// base './' — одна и та же сборка работает и с корня домена, и из подпапки GitHub Pages.
export default defineConfig({ base: './' });

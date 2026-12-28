import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { outDir: 'dist', target: 'chrome140' },
  css: { modules: { localsConvention: 'camelCaseOnly' } },
});

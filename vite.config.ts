import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Builds the browser app in `web` into flat files that src/web/server.ts serves under /assets.
export default defineConfig({
  root: 'web',
  base: '/assets/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./web', import.meta.url)) } },
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    assetsDir: '',
    cssCodeSplit: false,
    rolldownOptions: {
      input: fileURLToPath(new URL('./web/main.tsx', import.meta.url)),
      output: { entryFileNames: 'app.js', assetFileNames: (asset) => (asset.names[0]?.endsWith('.css') ? 'app.css' : '[name][extname]'), codeSplitting: false },
    },
  },
});

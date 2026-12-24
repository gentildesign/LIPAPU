import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

// The preview server answers with the same security headers as the deployed site (vercel.json).
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as { headers: { headers: { key: string; value: string }[] }[] };
const headers = Object.fromEntries(vercel.headers[0].headers.map((h) => [h.key, h.value]));

export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 4500,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('rapier')) return 'physics';
          if (id.includes('@babylonjs')) return 'babylon';
          if (id.includes('node_modules/react') || id.includes('scheduler')) return 'react';
          return undefined;
        },
      },
    },
  },
  server: { port: 5173, strictPort: true, watch: { ignored: ['**/tools/**'] } },
  preview: { port: 4173, strictPort: true, headers },
});

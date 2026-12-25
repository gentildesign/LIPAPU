import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

// The preview server answers with the same security headers as the deployed site (vercel.json).
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as { headers: { headers: { key: string; value: string }[] }[] };
const headers = Object.fromEntries(vercel.headers[0].headers.map((h) => [h.key, h.value]));

/** Fingerprint of a public folder, from the names and contents of its files. */
const print = (dir: string) => {
  const h = createHash('sha1'), root = new URL(`./public/${dir}/`, import.meta.url);
  for (const f of (readdirSync(root, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => (e.parentPath + '/' + e.name).slice(fileURLToPath(root).length)).sort()) h.update(f).update(readFileSync(new URL(f.replace(/^\//, '').replace(/#/g, '%23'), root)));
  return h.digest('hex').slice(0, 8);
};

export default defineConfig({
  define: { __DATA__: JSON.stringify(print('data')) },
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

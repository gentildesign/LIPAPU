// Headless physics checks in Node: flight model, landing gear, height field and bus dynamics.
import { createServer } from 'vite';
const store = new Map();
globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.document ??= { addEventListener() {}, hidden: false };
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
export async function boot() {
  const vite = await createServer({ cacheDir: 'node_modules/.vite-node', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
  return { load: (p) => vite.ssrLoadModule(p), close: () => vite.close() };
}
export function flatWorld(over = {}) {
  const w = 129, h = 129, cell = 64, data = new Float32Array(w * h).fill(10);
  return { grid: { x0: -4096, z0: -4096, cell, w, h, data }, solids: [], buildings: null, height: () => 10, ...over };
}
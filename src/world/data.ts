import { T } from '@/core/i18n';
/** Loading of the packed world files, with retry, progress and explicit errors. */
export class LoadError extends Error {
  constructor(message: string, readonly url: string, readonly program = false) {
    super(message);
    this.name = 'LoadError';
  }
}

declare const __DATA__: string | undefined;
/** Fingerprint of the packed files, set by vite.config.ts: a new city must never meet pieces of the old one kept by the browser. */
const V = typeof __DATA__ === 'string' && __DATA__ ? '?d=' + __DATA__ : '';
export const dataUrl = (p: string) => `${import.meta.env.BASE_URL}data/${p}${V}`;

/** The body is read inside the retry loop: a connection that drops half way counts as a failure too. */
async function fetchRetry(url: string, tries = 5, signal?: AbortSignal): Promise<ArrayBuffer> {
  let err: unknown;
  for (let k = 0; k < tries; k++) {
    try {
      const r = await fetch(url, { signal });
      if (r.ok) return await r.arrayBuffer();
      if (r.status === 404) throw new LoadError(T('Missing file'), url);
      err = new Error('HTTP ' + r.status);
    } catch (e) {
      if (e instanceof LoadError || (e as Error).name === 'AbortError') throw e;
      err = e;
    }
    await new Promise((r) => setTimeout(r, 350 * (k + 1) ** 2));
  }
  throw new LoadError(T('Network error: {0}', err instanceof TypeError ? T('no answer') : ((err as Error)?.message ?? '?')), url);
}

/** Loads a part of the program, asking a second time when the connection drops. */
export async function loadProgram<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch {
    await new Promise((r) => setTimeout(r, 1200));
    try {
      return await load();
    } catch {
      throw new LoadError(T('Network error: {0}', T('no answer')), '', true);
    }
  }
}

export async function loadJson<T>(path: string): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await fetchRetry(dataUrl(path)))) as T;
}

/** Fetches a gzip-packed file. Works whether or not the server already decompressed it. */
export async function loadPacked(path: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const url = dataUrl(path);
  const raw = await fetchRetry(url, 5, signal);
  const b = new Uint8Array(raw, 0, Math.min(2, raw.byteLength));
  if (b[0] !== 0x1f || b[1] !== 0x8b) {
    if (b[0] === 0x3c) throw new LoadError(T('Unexpected answer from the server'), url);
    return raw;
  }
  const ds = new Response(raw).body!.pipeThrough(new DecompressionStream('gzip'));
  return new Response(ds).arrayBuffer();
}

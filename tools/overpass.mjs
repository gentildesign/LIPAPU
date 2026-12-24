// Small Overpass client: polite (one request at a time per mirror), cached on disk, resumable.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CACHE = path.join(here, 'cache');
fs.mkdirSync(CACHE, { recursive: true });

const MIRRORS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

async function once(url, query, timeoutMs) {
  const res = await fetch(url, {
    method: 'POST',
    body: new URLSearchParams({ data: query }),
    headers: { 'User-Agent': 'sim-geodata-builder/1.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok || text.trimStart()[0] !== '{') {
    const msg = (text.match(/<strong[^>]*>Error<\/strong>:([^<]*)/) || [])[1] || text.slice(0, 160);
    throw new Error(`${res.status} ${msg.replace(/\s+/g, ' ')}`);
  }
  const json = JSON.parse(text);
  if (json.remark && /error|timed out/i.test(json.remark)) throw new Error(json.remark);
  return json;
}

/** Runs a list of {key, query} jobs. Each mirror works through the shared queue. */
export async function runJobs(jobs, { timeoutMs = 90000, deadlineMs = 100000 } = {}) {
  const start = Date.now();
  const queue = jobs.filter((j) => !fs.existsSync(path.join(CACHE, j.key + '.json')));
  const done = jobs.length - queue.length;
  console.log(`${jobs.length} jobs, ${done} cached, ${queue.length} to fetch`);
  await Promise.all(
    MIRRORS.map(async (m) => {
      let fails = 0;
      while (queue.length && fails < 4 && Date.now() - start < deadlineMs) {
        const job = queue.shift();
        const t = Date.now();
        try {
          const json = await once(m, job.query, Math.min(timeoutMs, deadlineMs - (Date.now() - start) + 2000));
          fs.writeFileSync(path.join(CACHE, job.key + '.json'), JSON.stringify(json));
          console.log(`ok   ${job.key} ${json.elements.length} el ${((Date.now() - t) / 1000).toFixed(1)}s ${new URL(m).host}`);
          fails = 0;
        } catch (e) {
          fails++;
          queue.push(job);
          console.log(`fail ${job.key} ${String(e.message).slice(0, 140)} ${((Date.now() - t) / 1000).toFixed(1)}s ${new URL(m).host}`);
          await new Promise((r) => setTimeout(r, 2500 * fails));
        }
      }
    }),
  );
  const missing = jobs.filter((j) => !fs.existsSync(path.join(CACHE, j.key + '.json')));
  console.log(missing.length ? `MISSING ${missing.map((j) => j.key).join(', ')}` : 'ALL DONE');
  return missing.length === 0;
}

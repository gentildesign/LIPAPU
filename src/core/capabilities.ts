import { T } from './i18n';
import type { QualityLevel } from './types';

export interface Capabilities {
  webgl2: boolean;
  webgpu: boolean;
  gpu: string;
  cores: number;
  memoryGb: number | null;
  suggested: QualityLevel;
}

let cached: Capabilities | null = null;

/** Detects what the browser and hardware can do. Never throws. */
export function detectCapabilities(): Capabilities {
  if (cached) return cached;
  let webgl2 = false;
  let gpu = T('Unknown');
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2', { powerPreference: 'high-performance' });
    if (gl) {
      webgl2 = true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    webgl2 = false;
  }
  const nav = navigator as Navigator & { deviceMemory?: number; gpu?: unknown };
  const cores = nav.hardwareConcurrency || 4;
  const memoryGb = nav.deviceMemory ?? null;
  const g = gpu.toLowerCase();
  let suggested: QualityLevel = 'medium';
  if (/swiftshader|llvmpipe|software|basic render/.test(g)) suggested = 'low';
  else if (/rtx|radeon rx [67-9]|rx [67-9]\d{3}|arc a7|arc b|apple m\d (pro|max|ultra)/.test(g)) suggested = 'ultra';
  else if (/gtx 1[06]|gtx 9|radeon rx|radeon pro|quadro|arc|apple m\d/.test(g)) suggested = 'high';
  else if (/adreno|mali|immortalis|xclipse|powervr/.test(g)) suggested = strongPhone(g) ? 'medium' : 'low';
  else if (/intel|uhd|hd graphics|vega/.test(g)) suggested = cores >= 8 ? 'medium' : 'low';
  // An ULTRA start is reserved for the newest GPUs; everything unknown begins at MEDIUM and adapts.
  cached = { webgl2, webgpu: !!nav.gpu, gpu: cleanGpu(gpu), cores, memoryGb, suggested };
  return cached;
}

/** Phone chips that hold the MEDIUM preset. Nearly every phone has eight cores, so the number of cores says nothing. */
function strongPhone(g: string): boolean {
  const adreno = +(g.match(/adreno[^\d]*(\d{3})/)?.[1] ?? 0), mali = +(g.match(/mali-g(\d+)/)?.[1] ?? 0);
  // Adreno 640 and later of the 6 series, 7xx from 720 on, all 8xx; Mali G76 to G78, then G610 and above
  if (adreno) return (adreno >= 640 && adreno < 700) || adreno >= 720;
  if (mali) return (mali >= 76 && mali < 100) || (mali >= 610 && mali !== 615);
  return /immortalis|xclipse/.test(g);
}

function cleanGpu(s: string): string {
  const m = s.match(/ANGLE \(([^,]+), ([^,]+?)(?: \(0x[0-9A-F]+\))?(?: Direct3D.*)?(?:,.*)?\)/i);
  return (m ? m[2] : s).replace(/\s+/g, ' ').trim().slice(0, 64);
}

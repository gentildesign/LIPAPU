import { createStore } from '@/core/store';
import { T, type Lang } from '@/core/i18n';
import { readJson, writeJson } from '@/core/storage';
import { clamp } from '@/core/math';
import { detectCapabilities } from '@/core/capabilities';
import { ASSISTS, type AssistLevel, type QualityLevel } from '@/core/types';
import type { BindingOverrides } from '@/input/bindings';

export interface Settings {
  quality: QualityLevel | 'auto';
  renderScale: number;
  adaptive: boolean;
  bloom: boolean;
  motionEffects: boolean;
  webgpu: boolean;
  showPerf: boolean;
  masterVolume: number;
  engineVolume: number;
  environmentVolume: number;
  uiVolume: number;
  musicVolume: number;
  radioVolume: number;
  muted: boolean;
  /** Multiplies how fast the aircraft answers the stick. */
  sensitivity: number;
  /** How quickly a held key reaches full deflection, per second. */
  keySpeed: number;
  /** Moving the mouse flies the aircraft; the camera then needs a button held. */
  mouseYoke: boolean;
  padDeadzone: number;
  padSensitivity: number;
  /** 1 = linear, higher = softer around the centre. */
  padCurve: number;
  invertPitch: boolean;
  invertCameraY: boolean;
  cameraSensitivity: number;
  cameraShake: number;
  fov: number;
  vibration: boolean;
  language: Lang;
  units: 'aviation' | 'metric';
  assist: AssistLevel;
  showHints: boolean;
  /** Names of the places flown over, as a title and as marks over the city. */
  placeNames: boolean;
  /** Time runs faster by itself while the autopilot flies; flights start and end on the runway. */
  shortFlights: boolean;
  /** The co-pilot handles the radio: requests and read-backs are sent on time. */
  atcAuto: boolean;
  atcVoice: boolean;
  subtitles: boolean;
  bindings: BindingOverrides;
  /** Names the player gave to aircraft, by aircraft id. */
  aircraftNames: Record<string, string>;
  /** Per-controller remaps, keyed by the browser's gamepad id. */
  padProfiles: Record<string, BindingOverrides>;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto', renderScale: 1, adaptive: true, bloom: true, motionEffects: true, webgpu: false, showPerf: false,
  masterVolume: 0.8, engineVolume: 0.8, environmentVolume: 0.75, uiVolume: 0.6, musicVolume: 0.45, radioVolume: 0.85, muted: false, sensitivity: 1, keySpeed: 6, mouseYoke: false,
  padDeadzone: 0.12, padSensitivity: 1, padCurve: 1.6, invertPitch: false, invertCameraY: false, cameraSensitivity: 1, cameraShake: 0.7,
  fov: 62, vibration: true, language: 'fr', units: 'aviation', assist: 'beginner', showHints: true, placeNames: true, shortFlights: true, atcAuto: true, atcVoice: true, subtitles: true, bindings: {}, aircraftNames: {}, padProfiles: {},
};

const KEY = 'usim.settings.v1';
const RANGES: Partial<Record<keyof Settings, [number, number]>> = {
  renderScale: [0.5, 1.5], masterVolume: [0, 1], engineVolume: [0, 1], environmentVolume: [0, 1], uiVolume: [0, 1], musicVolume: [0, 1], radioVolume: [0, 1], sensitivity: [0.5, 2], keySpeed: [2, 14],
  padDeadzone: [0, 0.5], padSensitivity: [0.3, 2], padCurve: [1, 3], cameraSensitivity: [0.2, 3], cameraShake: [0, 1], fov: [45, 95],
};

/** Merges untrusted stored data over the defaults, keeping only well-typed values. */
export function sanitize(raw: unknown): Settings {
  const out: Settings = structuredClone(DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const k of Object.keys(out) as (keyof Settings)[]) {
    const v = src[k];
    if (v === undefined || v === null || typeof v !== typeof out[k]) continue;
    const r = RANGES[k];
    if (r) {
      if (Number.isFinite(v)) (out as unknown as Record<string, unknown>)[k] = clamp(v as number, r[0], r[1]);
    } else (out as unknown as Record<string, unknown>)[k] = v;
  }
  out.aircraftNames = Object.fromEntries(Object.entries(out.aircraftNames).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => [k, v.slice(0, 20)]));
  if (!['auto', 'low', 'medium', 'high', 'ultra'].includes(out.quality)) out.quality = 'auto';
  // 'standard' was the name of the middle level in the first version
  if ((out.assist as string) === 'standard') out.assist = 'realistic';
  if (!ASSISTS.includes(out.assist)) out.assist = 'beginner';
  if (!['fr', 'en'].includes(out.language)) out.language = 'fr';
  if (!['aviation', 'metric'].includes(out.units)) out.units = 'aviation';
  return out;
}

export const settings = createStore<Settings>(sanitize(readJson(KEY)));
let timer = 0;
settings.subscribe(() => {
  clearTimeout(timer);
  timer = window.setTimeout(() => writeJson(KEY, settings.get()), 150);
});
window.addEventListener('pagehide', () => writeJson(KEY, settings.get()));

export const QUALITY_LABEL: Record<QualityLevel | 'auto', string> = { auto: T('Auto'), low: T('Low'), medium: T('Medium'), high: T('High'), ultra: T('Ultra') };
export const resolvedQuality = (): QualityLevel => {
  const q = settings.get().quality;
  return q === 'auto' ? detectCapabilities().suggested : q;
};

/** What each preset actually turns on. */
export interface QualityProfile {
  level: QualityLevel;
  scale: number;
  msaa: number;
  shadowSize: number;
  shadowDistance: number;
  /** Longest reach of the shadows, seen from the air. */
  shadowFar: number;
  cascades: number;
  /** Raymarch steps of volumetric clouds; 0 = 2D cloud layer only. */
  cloudSteps: number;
  cloudScale: number;
  ao: boolean;
  bloom: boolean;
  nearBuildings: number;
  farBuildings: number;
  roadDistance: number;
  treeDistance: number;
  traffic: number;
  pedestrians: number;
  /** Vehicles of the citywide flow, how far they are drawn, and people in the crowds. */
  flow: number;
  flowReach: number;
  folk: number;
  anisotropy: number;
  rain: number;
  groundTiles: number;
}
export const PROFILES: Record<QualityLevel, QualityProfile> = {
  low: { level: 'low', scale: 0.75, msaa: 1, shadowSize: 1024, shadowDistance: 90, shadowFar: 120, cascades: 2, cloudSteps: 0, cloudScale: 0.25, ao: false, bloom: false, nearBuildings: 450, farBuildings: 2200, roadDistance: 900, treeDistance: 350, traffic: 16, pedestrians: 30, flow: 420, flowReach: 900, folk: 160, anisotropy: 4, rain: 2500, groundTiles: 1 },
  medium: { level: 'medium', scale: 1, msaa: 2, shadowSize: 1024, shadowDistance: 180, shadowFar: 520, cascades: 3, cloudSteps: 22, cloudScale: 0.33, ao: false, bloom: true, nearBuildings: 700, farBuildings: 4200, roadDistance: 1500, treeDistance: 700, traffic: 28, pedestrians: 70, flow: 1100, flowReach: 1600, folk: 380, anisotropy: 4, rain: 5000, groundTiles: 1 },
  high: { level: 'high', scale: 1, msaa: 4, shadowSize: 2048, shadowDistance: 280, shadowFar: 1000, cascades: 4, cloudSteps: 34, cloudScale: 0.5, ao: true, bloom: true, nearBuildings: 1000, farBuildings: 7000, roadDistance: 2200, treeDistance: 1100, traffic: 42, pedestrians: 120, flow: 2600, flowReach: 2400, folk: 850, anisotropy: 8, rain: 8000, groundTiles: 2 },
  ultra: { level: 'ultra', scale: 1, msaa: 4, shadowSize: 2048, shadowDistance: 420, shadowFar: 1500, cascades: 4, cloudSteps: 52, cloudScale: 0.5, ao: true, bloom: true, nearBuildings: 1400, farBuildings: 11000, roadDistance: 3000, treeDistance: 1600, traffic: 60, pedestrians: 180, flow: 4200, flowReach: 3200, folk: 1400, anisotropy: 16, rain: 12000, groundTiles: 2 },
};
export const profile = (): QualityProfile => PROFILES[resolvedQuality()];

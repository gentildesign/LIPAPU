import { Engine } from '@babylonjs/core/Engines/engine';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { Logger } from '@babylonjs/core/Misc/logger';
import '@babylonjs/core/Engines/Extensions/engine.renderTarget';
import '@babylonjs/core/Engines/Extensions/engine.multiRender';
import '@babylonjs/core/Engines/Extensions/engine.renderTargetTexture';
import '@babylonjs/core/Engines/Extensions/engine.renderTargetCube';
import '@babylonjs/core/Engines/Extensions/engine.rawTexture';
import '@babylonjs/core/Engines/Extensions/engine.dynamicTexture';
import '@babylonjs/core/Engines/Extensions/engine.uniformBuffer';
import '@babylonjs/core/Engines/Extensions/engine.alpha';
import '@babylonjs/core/Engines/Extensions/engine.query';
import '@babylonjs/core/Misc/khronosTextureContainer2';

export type Backend = 'webgl2' | 'webgpu';

export interface EngineHandle {
  engine: AbstractEngine;
  backend: Backend;
}

/**
 * Creates the GPU engine. WebGL 2 is the reliable baseline; WebGPU is used when the player enables it and the
 * browser supports it, and falls back to WebGL 2 on any failure.
 */
export async function createEngine(canvas: HTMLCanvasElement, preferWebGpu: boolean): Promise<EngineHandle> {
  Logger.LogLevels = Logger.ErrorLogLevel | Logger.WarningLogLevel;
  if (preferWebGpu && (navigator as Navigator & { gpu?: unknown }).gpu) {
    try {
      const { WebGPUEngine } = await import('@babylonjs/core/Engines/webgpuEngine');
      if (await WebGPUEngine.IsSupportedAsync) {
        const e = new WebGPUEngine(canvas, { antialias: false, stencil: false, powerPreference: 'high-performance', adaptToDeviceRatio: false });
        const base = new URL('wgpu/', document.baseURI).href;
        await e.initAsync({ jsPath: base + 'glslang.js', wasmPath: base + 'glslang.wasm' }, { jsPath: base + 'twgsl.js', wasmPath: base + 'twgsl.wasm' });
        e.useReverseDepthBuffer = true;
        return { engine: e, backend: 'webgpu' };
      }
    } catch (err) {
      console.warn('[engine] WebGPU unavailable, using WebGL 2.', err);
    }
  }
  const engine = new Engine(
    canvas,
    false,
    { preserveDrawingBuffer: false, stencil: false, antialias: false, powerPreference: 'high-performance', audioEngine: false, doNotHandleContextLost: true, useNDCHalfZRange: true, disableWebGL2Support: false },
    false,
  );
  if (engine.webGLVersion < 2) {
    engine.dispose();
    throw new Error('WebGL 2 is not available in this browser.');
  }
  // Reversed depth keeps centimetre precision near the cockpit and stable terrain 60 km away.
  engine.useReverseDepthBuffer = true;
  engine.enableOfflineSupport = false;
  return { engine, backend: 'webgl2' };
}

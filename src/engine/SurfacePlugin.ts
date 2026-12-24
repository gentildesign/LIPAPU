import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Nullable } from '@babylonjs/core/types';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';

export interface SurfaceSpec {
  name: string;
  /** Extra vertex attributes (name -> glsl type). */
  attributes?: Record<string, string>;
  varyings?: string[];
  /** vec4 uniforms. */
  uniforms?: string[];
  samplers?: Record<string, () => BaseTexture | null>;
  /** Runs at the end of the vertex shader; finalWorld and worldPos are available. */
  vertex?: string;
  /** Runs right after the world position is computed, may displace worldPos. */
  vertexWorld?: string;
  /** May displace positionUpdated. */
  vertexPosition?: string;
  vertexFunctions?: string;
  functions?: string;
  /** May change surfaceAlbedo, alpha, normalW, gRough, gMetal, gEmis. */
  surface?: string;
  bind?: (set: (name: string, x: number, y: number, z: number, w: number) => void) => void;
}

/**
 * Injects a small surface function into Babylon's PBR shader. Roads, terrain, facades and foliage are all PBR
 * materials with one of these on top, so lighting, shadows, reflections and haze stay consistent.
 */
export class SurfacePlugin extends MaterialPluginBase {
  constructor(material: Material, private spec: SurfaceSpec) {
    super(material, 'Surface_' + spec.name, 90, { ['SURF_' + spec.name.toUpperCase()]: false }, false, false);
    // Registered by hand: the base constructor would ask for our uniforms before `spec` exists.
    this._pluginManager._addPlugin(this);
    this._enable(true);
  }
  override getClassName() {
    return 'SurfacePlugin_' + this.spec?.name;
  }
  override isCompatible(l: ShaderLanguage) {
    return l === ShaderLanguage.GLSL;
  }
  override prepareDefines(defines: Record<string, unknown>) {
    if (this.spec) defines['SURF_' + this.spec.name.toUpperCase()] = true;
  }
  override getAttributes(attributes: string[]) {
    for (const a in this.spec.attributes) attributes.push(a);
  }
  override getSamplers(samplers: string[]) {
    for (const s in this.spec.samplers) samplers.push(s);
  }
  override getUniforms() {
    const u = this.spec.uniforms ?? [];
    const decl = u.map((n) => `uniform vec4 ${n};`).join('\n');
    return { ubo: u.map((name) => ({ name, size: 4, type: 'vec4' })), fragment: decl, vertex: decl };
  }
  override isReadyForSubMesh() {
    for (const s in this.spec.samplers) {
      const t = this.spec.samplers[s]();
      if (t && !t.isReady()) return false;
    }
    return true;
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    this.spec.bind?.((n, x, y, z, w) => ubo.updateFloat4(n, x, y, z, w));
    for (const s in this.spec.samplers) {
      const t = this.spec.samplers[s]();
      if (t) ubo.setTexture(s, t);
    }
  }
  override getCustomCode(shaderType: string): Nullable<Record<string, string>> {
    const s = this.spec;
    const vary = (s.varyings ?? []).map((v) => `varying ${v};`).join('\n');
    if (shaderType === 'vertex') {
      const r: Record<string, string> = {
        CUSTOM_VERTEX_DEFINITIONS: `${Object.entries(s.attributes ?? {}).map(([n, t]) => `attribute ${t} ${n};`).join('\n')}\n${vary}\n${s.vertexFunctions ?? ''}`,
        CUSTOM_VERTEX_MAIN_END: s.vertex ?? '',
      };
      if (s.vertexWorld) r.CUSTOM_VERTEX_UPDATE_WORLDPOS = s.vertexWorld;
      if (s.vertexPosition) r.CUSTOM_VERTEX_UPDATE_POSITION = s.vertexPosition;
      return r;
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `${vary}\n${Object.keys(s.samplers ?? {}).map((n) => `uniform sampler2D ${n};`).join('\n')}\nfloat gRough=-1.; float gMetal=-1.; vec3 gEmis=vec3(0.);\n${s.functions ?? ''}`,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: s.surface ?? '',
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: 'if(gRough>=0.) metallicRoughness.g=gRough; if(gMetal>=0.) metallicRoughness.r=gMetal;',
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: 'finalColor.rgb += gEmis;',
    };
  }
}

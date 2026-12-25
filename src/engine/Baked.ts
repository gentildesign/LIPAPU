import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { atmo } from '@/weather/atmosphere';
import { Geo } from './Geo';
import { hex, NOISE, type Materials } from './Materials';
import { SurfacePlugin } from './SurfacePlugin';
import { castShadow } from './Stage';

/** Constant attributes shared by a group of triangles. */
export interface Style {
  c: string;
  /** Which instance colour replaces `c`: 0 none, 1 first, 2 second, 3 skin, 4 hair. */
  mix?: number;
  r?: number;
  m?: number;
  /** Lamp or cloth id, meaning depends on the material. */
  id?: number;
  /** Rig data: hub and steer flag for wheels, limb and pivots for people. */
  rig?: [number, number, number, number];
}

/** Several styles merged into a single mesh and a single draw call, ready for thin instancing. */
export class Baked {
  private parts: { g: Geo; s: Style }[] = [];
  to(s: Style): Geo {
    const g = new Geo();
    this.parts.push({ g, s });
    return g;
  }
  mesh(name: string, scene: Scene, mat: PBRMaterial): Mesh {
    const p: number[] = [], n: number[] = [], i: number[] = [], base: number[] = [], part: number[] = [], rig: number[] = [];
    for (const { g, s } of this.parts) {
      const o = p.length / 3, k = g.p.length / 3, c = hex(s.c), r = s.rig ?? [0, 0, 0, -1];
      for (let q = 0; q < g.p.length; q++) { p.push(g.p[q]); n.push(g.n[q]); }
      for (const q of g.i) i.push(q + o);
      for (let q = 0; q < k; q++) { base.push(c.r, c.g, c.b); part.push(s.mix ?? 0, s.r ?? 0.6, s.m ?? 0, s.id ?? 0); rig.push(...r); }
    }
    const m = new Mesh(name, scene), d = new VertexData(), e = scene.getEngine();
    d.positions = p; d.normals = n; d.indices = i;
    d.applyToMesh(m);
    m.setVerticesBuffer(new VertexBuffer(e, new Float32Array(base), 'aBase', false, false, 3));
    m.setVerticesBuffer(new VertexBuffer(e, new Float32Array(part), 'aPart', false, false, 4));
    m.setVerticesBuffer(new VertexBuffer(e, new Float32Array(rig), 'aRig', false, false, 4));
    m.material = mat;
    m.isPickable = false;
    m.receiveShadows = true;
    m.freezeWorldMatrix();
    m.doNotSyncBoundingInfo = true;
    return m;
  }
}

/** A mesh drawn many times with per-frame transforms and three vec4 of instance data. */
export class Crowd {
  readonly matrix: Float32Array;
  readonly a: Float32Array;
  readonly b: Float32Array;
  readonly c: Float32Array;
  n = 0;
  private lo = new Vector3();
  private hi = new Vector3();

  constructor(readonly mesh: Mesh, readonly max: number, shadows = true) {
    this.matrix = new Float32Array(max * 16);
    this.a = new Float32Array(max * 4);
    this.b = new Float32Array(max * 4);
    this.c = new Float32Array(max * 4);
    mesh.thinInstanceSetBuffer('matrix', this.matrix, 16, false);
    mesh.thinInstanceSetBuffer('iA', this.a, 4, false);
    mesh.thinInstanceSetBuffer('iB', this.b, 4, false);
    mesh.thinInstanceSetBuffer('iC', this.c, 4, false);
    mesh.thinInstanceCount = 0;
    mesh.isVisible = false;
    if (shadows) castShadow(mesh);
  }
  begin() {
    this.n = 0;
    this.lo.setAll(1e9);
    this.hi.setAll(-1e9);
  }
  /** Rotation given as heading, pitch and roll; returns the instance index or -1 when full. */
  add(x: number, y: number, z: number, h: number, pitch = 0, roll = 0, s = 1, sy = s): number {
    if (this.n >= this.max) return -1;
    const q = this.n++, o = q * 16, m = this.matrix, sh = Math.sin(h), ch = Math.cos(h), sp = Math.sin(pitch), cp = Math.cos(pitch);
    // forward (z), then right and up from roll
    const fx = sh * cp, fy = sp, fz = ch * cp;
    let rx = ch, ry = 0, rz = -sh, ux = -sh * sp, uy = cp, uz = -ch * sp;
    if (roll) { const c = Math.cos(roll), n = Math.sin(roll), ax = rx * c - ux * n, ay = ry * c - uy * n, az = rz * c - uz * n; ux = rx * n + ux * c; uy = ry * n + uy * c; uz = rz * n + uz * c; rx = ax; ry = ay; rz = az; }
    m[o] = rx * s; m[o + 1] = ry * s; m[o + 2] = rz * s; m[o + 3] = 0;
    m[o + 4] = ux * sy; m[o + 5] = uy * sy; m[o + 6] = uz * sy; m[o + 7] = 0;
    m[o + 8] = fx * s; m[o + 9] = fy * s; m[o + 10] = fz * s; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    if (x < this.lo.x) this.lo.x = x; if (y < this.lo.y) this.lo.y = y; if (z < this.lo.z) this.lo.z = z;
    if (x > this.hi.x) this.hi.x = x; if (y > this.hi.y) this.hi.y = y; if (z > this.hi.z) this.hi.z = z;
    return q;
  }
  /** Adds an instance from a ready-made row-major matrix. */
  addMatrix(src: ArrayLike<number>): number {
    if (this.n >= this.max) return -1;
    const q = this.n++;
    for (let i = 0; i < 16; i++) this.matrix[q * 16 + i] = src[i];
    const x = src[12], y = src[13], z = src[14];
    this.lo.minimizeInPlaceFromFloats(x, y, z);
    this.hi.maximizeInPlaceFromFloats(x, y, z);
    return q;
  }
  end() {
    const m = this.mesh;
    m.isVisible = this.n > 0;
    m.thinInstanceCount = this.n;
    if (!this.n) return;
    m.thinInstanceBufferUpdated('matrix');
    m.thinInstanceBufferUpdated('iA');
    m.thinInstanceBufferUpdated('iB');
    m.thinInstanceBufferUpdated('iC');
    const pad = 9;
    m.setBoundingInfo(new BoundingInfo(new Vector3(this.lo.x - pad, this.lo.y - pad, this.lo.z - pad), new Vector3(this.hi.x + pad, this.hi.y + pad, this.hi.z + pad)));
  }
}

/** Traffic paint: iA = paint rgb + steer angle, iB = second colour rgb + wheel spin, iC = brake, left, right, headlamps. */
export function trafficMaterial(M: Materials): PBRMaterial {
  return M.pbr('trafficMat', '#ffffff', 0.5, 0.1, (m) => {
    new SurfacePlugin(m, {
      name: 'traffic',
      attributes: { aBase: 'vec3', aPart: 'vec4', aRig: 'vec4', iA: 'vec4', iB: 'vec4', iC: 'vec4' },
      varyings: ['vec3 vBase', 'vec4 vPart', 'vec4 vLamp', 'vec4 vSpot'],
      functions: NOISE,
      uniforms: ['tN'],
      bind: (set) => set('tN', atmo.night, atmo.wetness, 0, 0),
      vertexPosition: `if(aRig.w>-0.5){ vec3 d=positionUpdated-aRig.xyz; float a=iB.w, c=cos(a), s=sin(a); d.yz=vec2(d.y*c-d.z*s, d.y*s+d.z*c); if(aRig.w>0.5){ float t=iA.w, ct=cos(t), st=sin(t); d.xz=vec2(d.x*ct+d.z*st, d.z*ct-d.x*st); } positionUpdated=aRig.xyz+d; }`,
      vertex: 'vBase = aPart.x<0.5?aBase:(aPart.x<1.5?iA.rgb:iB.rgb); vPart=aPart; vLamp=iC; vSpot=vec4(position, abs(normal.x));',
      surface: `{ surfaceAlbedo=vBase; gRough=vPart.y*mix(1.,0.75,tN.y); gMetal=vPart.z; float id=floor(vPart.w+0.5); vec3 e=vec3(0.);
        // Working vehicles: red dust thrown up from the road, dusty roofs, faded paint, gaps around the doors
        float far=length(vPositionW-vEyePosition.xyz);
        if(id<0.5||(id>5.5&&id<6.5)||id>9.5){ vec3 q=vSpot.xyz; float n=sn2(q.zy*vec2(1.7,3.1)+q.x*2.3), body=step(0.5,vPart.x), glass=step(5.5,id);
          float low=1.-smoothstep(0.25,1.15,q.y+(n-0.5)*0.7), top=smoothstep(0.6,0.95,normalW.y)*(0.35+0.5*n), dust=clamp(max(low*0.62,top*0.42),0.,1.)*mix(1.,0.45,glass)*(1.-tN.y*0.5);
          surfaceAlbedo=mix(surfaceAlbedo,vec3(dot(surfaceAlbedo,vec3(0.3,0.59,0.11))),(0.12+0.7*dust)*body)*mix(1.,0.84+0.2*n,body);
          surfaceAlbedo=mix(surfaceAlbedo,vec3(0.235,0.135,0.075),dust*(0.35+0.65*max(body,glass))); gRough=mix(gRough,0.92,dust); gMetal*=1.-dust;
          float px=max(fwidth(q.z),0.0005), gap=abs(fract(q.z/1.06+0.36)-0.5)*1.06, seam=(1.-smoothstep(0.006,0.006+px*1.5,gap))*min(1.,0.012/px)*step(0.8,vSpot.w)*step(0.36,q.y)*step(q.y,1.6);
          surfaceAlbedo*=1.-0.7*seam*body*(1.-smoothstep(30.,60.,far)); }
        if(id>0.5){ if(id<1.5) e=vec3(1.0,0.93,0.8)*vLamp.w*7.; else if(id<2.5) e=vec3(1.0,0.03,0.015)*(vLamp.w*0.9+vLamp.x*4.); else if(id<3.5) e=vec3(1.0,0.4,0.03)*vLamp.y*5.; else if(id<4.5) e=vec3(1.0,0.4,0.03)*vLamp.z*5.; else if(id<5.5) e=vec3(1.0,0.75,0.3)*tN.x*1.6; else if(id<6.5) e=vec3(1.0,0.8,0.55)*tN.x*0.012; else if(id<7.5) e=vec3(1.0,0.04,0.02)*vLamp.x*7.; else if(id<8.5) e=vec3(1.0,0.45,0.03)*vLamp.y*7.; else if(id<9.5) e=vec3(0.05,1.0,0.35)*vLamp.z*5.; else e=vec3(1.0,0.8,0.55)*tN.x*0.13; }
        gEmis=e; }`,
    });
  });
}

/** People: iA = top colour + skin tone, iB = bottom colour + cloth pattern, iC = walk phase, stride, pose (1 = seated), look. */
export function peopleMaterial(M: Materials): PBRMaterial {
  return M.pbr('peopleMat', '#ffffff', 0.85, 0, (m) => {
    m.backFaceCulling = false;
    new SurfacePlugin(m, {
      name: 'people',
      attributes: { aBase: 'vec3', aPart: 'vec4', aRig: 'vec4', iA: 'vec4', iB: 'vec4', iC: 'vec4' },
      varyings: ['vec3 vBase', 'vec4 vPart', 'vec4 vCloth'],
      vertexFunctions: 'vec2 rotp(vec2 p, vec2 o, float a){ vec2 d=p-o; float c=cos(a), s=sin(a); return o+vec2(d.x*c-d.y*s, d.x*s+d.y*c); }',
      // aRig = limb id, pivot height, joint height, side (legs: 2 under a long skirt)
      vertexPosition: `{ float id=floor(aRig.x+0.5); vec3 q=positionUpdated; float ph=iC.x, am=iC.y, sit=iC.z, dr=step(1.5,aRig.w);
        if(id>0.5&&id<2.5){ float k=id<1.5?0.:3.14159; float sw=sin(ph+k)*am*mix(0.62,0.27,dr); float bend=max(0.,sin(ph+k+2.0))*am*mix(0.95,0.24,dr); float kn=smoothstep(aRig.z+0.05,aRig.z-0.05,q.y);
          float a1=mix(sw,1.5,sit), a2=mix(-bend,-1.5,sit); vec2 yz=q.yz; yz=mix(yz,rotp(yz,vec2(aRig.z,0.),-a2),kn); yz=rotp(yz,vec2(aRig.y,0.),-a1); q.yz=yz; }
        else if(id>2.5&&id<4.5){ float k=id<3.5?3.14159:0.; float sw=mix(sin(ph+k)*am*0.55,0.75,sit)+(1.-am)*0.05; float el=smoothstep(aRig.z+0.05,aRig.z-0.05,q.y); vec2 yz=q.yz; yz=mix(yz,rotp(yz,vec2(aRig.z,0.),-(0.25+am*0.35+sit*0.5)),el); q.yz=rotp(yz,vec2(aRig.y,0.),-sw); }
        // The wrap skirt opens with the stride, and follows thighs and knees when seated
              else if(id>4.5){ float f=smoothstep(aRig.y,aRig.z,q.y), w=am*(1.-sit); q.z=q.z*(1.+f*w*abs(sin(ph))*0.95)+sin(ph*2.)*0.02*f*w; q.x*=1.+0.08*f*w*abs(sin(ph)); vec2 yz=q.yz; yz=mix(yz,rotp(yz,vec2(0.49,0.),1.5*sit),smoothstep(0.54,0.44,q.y)); q.yz=rotp(yz,vec2(0.9,0.),-1.5*sit*smoothstep(0.96,0.84,q.y)); }
        q.y+=abs(cos(ph))*0.035*am-sit*(0.0); positionUpdated=q; }`,
      vertex: `vec3 skin=mix(vec3(0.085,0.042,0.026),vec3(0.24,0.125,0.075),iA.w); vBase = aPart.x<0.5?aBase:(aPart.x<1.5?iA.rgb:(aPart.x<2.5?iB.rgb:(aPart.x<3.5?skin:vec3(0.012,0.010,0.009)))); vPart=aPart; vCloth=vec4(position.xy, iB.w, iA.w);`,
      functions: NOISE,
      surface: `{ vec3 c=vBase; if(vPart.x>0.5&&vPart.x<2.5&&vCloth.z>0.5){ vec2 g=vCloth.xy*vec2(9.,9.); vec2 f=fract(g+vec2(0.5*step(1.,mod(g.y,2.)),0.))-0.5; float r=length(f); vec3 k=c.gbr*0.8+vec3(0.12,0.08,0.02); c=mix(c,k,smoothstep(0.34,0.30,r)); c=mix(c,vec3(0.7,0.62,0.4),smoothstep(0.17,0.14,r)); } surfaceAlbedo=c; gRough=vPart.y; gMetal=0.; }`,
    });
  });
}

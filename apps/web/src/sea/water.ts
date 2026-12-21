import * as THREE from "three";
import { ENV } from "./env";
import { SKY_CHUNK } from "./glsl";
import { type Wave } from "./waves";

export interface WaterQuality { rings: number; sectors: number; clouds: number; detail: number }

/** 極座標の格子(手前ほど細かい)。中心はカメラの注視点に追従する。 */
function polarGrid(rings: number, sectors: number, rMax: number): THREE.BufferGeometry {
  const a = 6.2;
  const pos: number[] = [0, 0, 0];
  for (let j = 1; j <= rings; j++) {
    const r = rMax * (Math.exp((a * j) / rings) - 1) / (Math.exp(a) - 1);
    for (let s = 0; s < sectors; s++) {
      const th = (s / sectors) * Math.PI * 2;
      pos.push(Math.cos(th) * r, 0, Math.sin(th) * r);
    }
  }
  const idx: number[] = [];
  for (let s = 0; s < sectors; s++) idx.push(0, 1 + ((s + 1) % sectors), 1 + s);
  for (let j = 1; j < rings; j++) {
    const a0 = 1 + (j - 1) * sectors, b0 = 1 + j * sectors;
    for (let s = 0; s < sectors; s++) {
      const s1 = (s + 1) % sectors;
      idx.push(a0 + s, a0 + s1, b0 + s, a0 + s1, b0 + s1, b0 + s);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

const VERT = /* glsl */ `
uniform vec4 uW[4];   // dx, dz, k, w
uniform float uA[4];
uniform vec2 uCenter;
uniform sampler2D uShore; uniform float uMapSize;
varying vec3 vWorld; varying vec2 vShore; varying vec3 vN; varying float vH; varying float vCrest;
void main(){
  vec2 p = position.xz + uCenter;
  vec3 q = vec3(p.x, 0., p.y);
  vec3 n = vec3(0.,1.,0.);
  float crest = 0.;
  // 岸の近くでは波を小さく(陸に波が食い込まないように)。R = 陸までの距離/8、G = 浅瀬
  vec2 suv = (p + uMapSize*.5) / uMapSize;
  vec2 sh = (suv.x < 0. || suv.y < 0. || suv.x > 1. || suv.y > 1.) ? vec2(1.,0.) : texture2D(uShore, suv).rg;
  float damp = smoothstep(0.02, .4, sh.x);
  vShore = sh;
  for (int i=0;i<4;i++){
    vec4 w = uW[i]; float a = uA[i] * damp;
    float th = w.z*(w.x*p.x + w.y*p.y) - w.w*uTime;
    float c = cos(th), s = sin(th);
    q.x += w.x*a*c; q.z += w.y*a*c; q.y += a*s;
    n.x -= w.x*w.z*a*c; n.z -= w.y*w.z*a*c; n.y -= w.z*a*s;
    crest += w.z*a*s;   // 尖り(Q = 1 のとき、山の頂点で傾きが集まる)
  }
  vWorld = q; vN = normalize(n); vH = q.y; vCrest = crest;
  gl_Position = projectionMatrix * viewMatrix * vec4(q,1.);
}`;

const FRAG = /* glsl */ `
varying vec3 vWorld; varying vec3 vN; varying float vH; varying float vCrest; varying vec2 vShore;
uniform float uSea; uniform float uAmpSum;
uniform vec3 uCam;
void main(){
  vec3 V = normalize(uCam - vWorld);
  vec3 n = normalize(vN);
  float dist = length(uCam - vWorld);
  #if DETAIL > 0
  // 近くだけ、細かいさざ波で法線を揺らす
  float near = 1. - smoothstep(25., 120., dist);
  vec2 q1 = vWorld.xz*1.7 + vec2(uTime*.9, uTime*.5), q2 = vWorld.xz*3.1 - vec2(uTime*.6, uTime*1.1);
  vec2 dn = vec2(vnoise(q1)-.5, vnoise(q2)-.5) * (.35 + .08*uSea) * near;
  n = normalize(n + vec3(dn.x,0.,dn.y));
  #endif
  vec3 R = reflect(-V, n); R.y = abs(R.y);
  float F = .02 + .98*pow(1. - max(dot(n,V),0.), 5.);
  vec3 refl = skyBase(R);
  #if CLOUDS > 0
  refl = skyWithClouds(R);
  #endif
  vec3 deep = mix(vec3(.02,.20,.32), vec3(.02,.11,.20), uSea/8.);
  vec3 shallow = vec3(.05,.42,.50);
  float hN = uAmpSum > 0.001 ? clamp(vH/uAmpSum*.5 + .5, 0., 1.) : .5;
  vec3 body = mix(deep, shallow, hN*.55 * (1. - .4*uSea/8.));
  // 光が波の薄いところを通り抜ける色(太陽側の波の背)
  body += vec3(.0,.18,.14) * pow(max(dot(n,uSunDir),0.), 2.) * hN * .6;
  // 浅瀬と岸: 明るい緑がかった色、岸に寄せる白波の帯
  float shallow2 = (1. - smoothstep(0., .35, vShore.x)) * .6 + smoothstep(.25, .9, vShore.y) * .3;
  body = mix(body, vec3(.16,.52,.50), clamp(shallow2, 0., .8));
  vec3 col = mix(body, refl, F);
  float sp = pow(max(dot(R,uSunDir),0.), 500.);
  col += vec3(1.,.93,.78) * sp * .7;
  // 白波: 波の頂と、海況が上がるほど増える
  float fn = vnoise(vWorld.xz*2.2 + uTime*.3);
  float ft = .88 - .17*uSea/8.;
  float foam = smoothstep(ft, ft + .24, hN + vCrest*.4 + (fn-.5)*.3);
  foam *= smoothstep(2., 5., uSea) * (1. - smoothstep(25., 130., dist)*.8);
  float band = (1. - smoothstep(.02, .14, vShore.x)) * smoothstep(0., .008, vShore.x + .004);
  float wash = smoothstep(.35, .9, sin(vShore.x*52. - uTime*1.4 + fn*2.2)*.5 + .5);
  float surf = band * (.35 + .65*wash) * (.6 + .4*fn) + (1. - smoothstep(0., .012, vShore.x)) * .85;
  foam = max(foam, surf * (.6 + .4*smoothstep(0., 6., uSea)));
  col = mix(col, vec3(.93,.97,.98), clamp(foam,0.,1.)*.85);
  // 遠景は地平線の色へ溶かす
  float fogK = 1. - exp(-pow(dist/(420. / (1. + uFogK*14.)), 1.6));
  col = mix(col, HORIZON, clamp(fogK,0.,1.));
  gl_FragColor = vec4(col, 1.);
}`;

export class Water {
  mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  private wv = Array.from({ length: 4 }, () => new THREE.Vector4());
  private amps = [0, 0, 0, 0];
  private q: WaterQuality;
  constructor(sunDir: THREE.Vector3, q: WaterQuality) {
    this.q = q;
    this.mat = new THREE.ShaderMaterial({
      defines: { CLOUDS: q.clouds, DETAIL: q.detail },
      uniforms: {
        uW: { value: this.wv }, uA: { value: this.amps }, uCenter: { value: new THREE.Vector2() },
        uTime: { value: 0 }, uSea: { value: 2 }, uShore: { value: null }, uMapSize: { value: 1 }, uAmpSum: { value: 0 }, uSunDir: { value: sunDir }, uCam: { value: new THREE.Vector3() }, ...ENV,
      },
      vertexShader: `uniform float uTime;\n${VERT}`,
      fragmentShader: `${SKY_CHUNK}\n${FRAG}`,
    });
    this.mesh = new THREE.Mesh(polarGrid(q.rings, q.sectors, 700), this.mat);
    this.mesh.frustumCulled = false;
  }
  setShore(tex: THREE.Texture, size: number): void {
    this.mat.uniforms.uShore!.value = tex; this.mat.uniforms.uMapSize!.value = size;
  }
  setQuality(q: WaterQuality): void {
    this.q = q;
    this.mesh.geometry.dispose();
    this.mesh.geometry = polarGrid(q.rings, q.sectors, 700);
    this.mat.defines.CLOUDS = q.clouds; this.mat.defines.DETAIL = q.detail; this.mat.needsUpdate = true;
  }
  update(waves: readonly Wave[], sea: number, t: number, target: THREE.Vector3, cam: THREE.Vector3): void {
    let sum = 0;
    waves.forEach((w, i) => { this.wv[i]!.set(w.dx, w.dz, w.k, w.w); this.amps[i] = w.a; sum += w.a; });
    const u = this.mat.uniforms as Record<string, { value: any }>;
    u.uTime!.value = t; u.uSea!.value = sea; u.uAmpSum!.value = sum;
    // 中心を 1u の格子に合わせて動かす(波が「泳ぐ」のを減らす)
    u.uCenter!.value.set(Math.round(target.x), Math.round(target.z));
    u.uCam!.value.copy(cam);
  }
}

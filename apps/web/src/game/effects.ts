import * as THREE from "three";
import { type Shell, type SimEvent } from "@fleet/sim";

/**
 * 砲煙・水柱・爆発・砲弾の表示(R4)。1 つの Points(丸い点)に、砲弾と粒子をまとめて描く(描画命令 1 回)。
 * 粒子は描画側の時計で動く(sim の決定論には関係ない見た目だけのもの)。
 */
interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; grow: number; r: number; g: number; b: number; a: number; grav: number }

const MAX = 2400;
const VERT = `
attribute float aSize; attribute vec4 aCol;
varying vec4 vCol;
void main(){
  vCol = aCol;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * 420.0 / max(1.0, -mv.z), 1.5, 90.0);
}`;
const FRAG = `
varying vec4 vCol;
void main(){
  vec2 c = gl_PointCoord - 0.5; float d = length(c);
  float a = smoothstep(0.5, 0.15, d) * vCol.a;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vCol.rgb, a);
}`;

export class Effects {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private col = new Float32Array(MAX * 4);
  private ps: P[] = [];
  private half: number;
  private rs = 12345;
  /** 画面の端に出た音の代わりに、画面に映っているかどうかで粒子を減らす */
  budget = 1;

  constructor(half: number) {
    this.half = half;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aCol", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false }));
    this.points.frustumCulled = false; this.points.renderOrder = 6;
  }

  private rnd(): number { this.rs = (Math.imul(this.rs, 1664525) + 1013904223) | 0; return ((this.rs >>> 8) & 0xffff) / 0x10000; }

  private add(p: P): void { if (this.ps.length < MAX - 700) this.ps.push(p); }

  /** sim の 1 刻みで起きたこと */
  onEvents(ev: readonly SimEvent[], seaY: (x: number, z: number) => number): void {
    const h = this.half;
    for (const e of ev) {
      if (e.k === "fire") {
        const wx = e.x - h, wz = e.z - h;
        const n = Math.min(e.n, 4);
        for (let i = 0; i < n; i++) {
          const a = e.h + (this.rnd() - 0.5) * 1.2;
          const off = 0.6 + this.rnd() * 0.8;
          this.add({ x: wx + Math.cos(e.h) * off, y: 0.8, z: wz + Math.sin(e.h) * off, vx: Math.cos(a) * 1.5, vy: 0.4, vz: Math.sin(a) * 1.5, life: 0, max: 0.18, size: 1.1, grow: 4, r: 1, g: 0.8, b: 0.4, a: 1, grav: 0 });
          this.add({ x: wx + Math.cos(e.h) * off, y: 0.9, z: wz + Math.sin(e.h) * off, vx: Math.cos(a) * 0.5, vy: 0.5, vz: Math.sin(a) * 0.5, life: 0, max: 1.6, size: 0.9, grow: 1.2, r: 0.75, g: 0.75, b: 0.75, a: 0.5, grav: -0.1 });
        }
      } else if (e.k === "miss") {
        this.splash(e.x - h, e.z - h, seaY(e.x - h, e.z - h), 1);
      } else if (e.k === "hit" || e.k === "baseHit") {
        const x = e.x - h, z = e.z - h;
        for (let i = 0; i < 5; i++) this.add({ x, y: 0.9, z, vx: (this.rnd() - 0.5) * 3, vy: 1 + this.rnd() * 2, vz: (this.rnd() - 0.5) * 3, life: 0, max: 0.35, size: 0.9, grow: 3.5, r: 1, g: 0.55, b: 0.15, a: 1, grav: 6 });
        for (let i = 0; i < 3; i++) this.add({ x, y: 1, z, vx: (this.rnd() - 0.5), vy: 1 + this.rnd(), vz: (this.rnd() - 0.5), life: 0, max: 2.2, size: 1.1, grow: 1.8, r: 0.25, g: 0.25, b: 0.25, a: 0.7, grav: -0.3 });
      } else if (e.k === "sunk") {
        const x = e.x - h, z = e.z - h;
        for (let i = 0; i < 14; i++) this.add({ x: x + (this.rnd() - 0.5) * 2, y: 1, z: z + (this.rnd() - 0.5) * 2, vx: (this.rnd() - 0.5) * 3, vy: 1.5 + this.rnd() * 3, vz: (this.rnd() - 0.5) * 3, life: 0, max: 0.5 + this.rnd() * 0.3, size: 1.0, grow: 2.2, r: 1, g: 0.6, b: 0.2, a: 1, grav: 4 });
        for (let i = 0; i < 10; i++) this.add({ x: x + (this.rnd() - 0.5) * 2, y: 1, z: z + (this.rnd() - 0.5) * 2, vx: (this.rnd() - 0.5), vy: 1 + this.rnd() * 1.5, vz: (this.rnd() - 0.5), life: 0, max: 4 + this.rnd() * 2, size: 1.8, grow: 1.5, r: 0.2, g: 0.2, b: 0.2, a: 0.75, grav: -0.2 });
      } else if (e.k === "baseDown") {
        // 母港の位置は呼び出し側が出す
      }
    }
  }

  /** 傷ついた艦の煙(体力が少ないほど濃く、火も出る)。見た目だけなので Math.random でよい */
  smoke(x: number, y: number, z: number, fire: boolean): void {
    const r = () => Math.random() - 0.5;
    this.add({ x: x + r() * 0.8, y, z: z + r() * 0.8, vx: r() * 0.4 + 0.3, vy: 0.9 + Math.random() * 0.6, vz: r() * 0.4, life: 0, max: 3 + Math.random() * 2, size: 0.9, grow: 2.2, r: 0.16, g: 0.16, b: 0.17, a: 0.6, grav: -0.05 });
    if (fire) this.add({ x: x + r() * 0.8, y, z: z + r() * 0.8, vx: r() * 0.3, vy: 1.2, vz: r() * 0.3, life: 0, max: 0.5, size: 0.8, grow: 0.8, r: 1, g: 0.5, b: 0.1, a: 0.9, grav: 0 });
  }

  splash(x: number, z: number, y: number, k: number): void {
    for (let i = 0; i < 7 * k; i++) {
      const a = this.rnd() * 6.283, sp = 0.4 + this.rnd() * 1.1;
      this.add({ x, y: y + 0.1, z, vx: Math.cos(a) * sp, vy: 3.5 + this.rnd() * 2.5, vz: Math.sin(a) * sp, life: 0, max: 0.9, size: 0.65, grow: 0.5, r: 0.92, g: 0.97, b: 1, a: 0.9, grav: 11 });
    }
    this.add({ x, y: y + 0.15, z, vx: 0, vy: 0.3, vz: 0, life: 0, max: 1.4, size: 1.4, grow: 3, r: 0.9, g: 0.97, b: 1, a: 0.5, grav: 0 });
  }

  /** 毎フレーム。shells は飛んでいる砲弾(tick 間は alpha で補間)。tickNow は sim の刻み(小数を含む) */
  update(dt: number, shells: readonly Shell[], tickNow: number): void {
    let n = 0;
    const h = this.half;
    // 砲弾: 弧を描いて飛ぶ(高さは距離に比例)
    for (const s of shells) {
      if (n >= MAX) break;
      const k = Math.min(1, Math.max(0, (tickNow - s.t0) / Math.max(1, s.t1 - s.t0)));
      const x = s.fx + (s.tx - s.fx) * k - h, z = s.fz + (s.tz - s.fz) * k - h;
      const d = Math.hypot(s.tx - s.fx, s.tz - s.fz);
      const y = 1 + Math.sin(Math.PI * k) * d * 0.09;
      this.pos[n * 3] = x; this.pos[n * 3 + 1] = y; this.pos[n * 3 + 2] = z;
      this.size[n] = 0.38;
      this.col.set([1, 0.95, 0.7, 1], n * 4);
      n++;
    }
    const keep: P[] = [];
    for (const p of this.ps) {
      p.life += dt;
      if (p.life >= p.max) continue;
      p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.grav > 5 && p.y < 0.05) continue;
      keep.push(p);
      if (n >= MAX) continue;
      const k = p.life / p.max;
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z;
      this.size[n] = p.size + p.grow * k;
      this.col.set([p.r, p.g, p.b, p.a * (1 - k) * (k < 0.08 ? k / 0.08 : 1)], n * 4);
      n++;
    }
    this.ps = keep;
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    for (const a of ["position", "aSize", "aCol"]) g.getAttribute(a).needsUpdate = true;
  }
}

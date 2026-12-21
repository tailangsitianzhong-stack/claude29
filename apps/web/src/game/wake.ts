import * as THREE from "three";
import { HULLS, type HullId } from "@fleet/sim";
import { waveHeight, type Wave } from "../sea/waves";

/**
 * 航跡(艦尾から伸びて広がりながら消える白い帯)と船首の波(速いほど大きい白い三角)。
 * 全艦ぶんを 1 つのメッシュにまとめる(描画命令 1 回)。動いている艦だけを詰めて書き、drawRange で描く範囲を決める。
 * 帯は水面に沿わせる: 点ごとに、その時刻の波の高さを足す。
 */
const POINTS = 14;       // 1 隻あたりの履歴の点
const LIFE = 7;          // 航跡が消えるまで(秒)
const GAP = 0.5;         // 点を打つ間隔(u)
const VERTS = POINTS * 2 + 3; // 帯 + 船首の三角
const IDX = (POINTS - 1) * 6 + 3;
const MAX_SHIPS = 400;
const NEAR = 140;        // 注視点からこの距離(u)より遠い艦は書かない

interface Pt { x: number; z: number; h: number; t: number; k: number }

export class WakeView {
  readonly mesh: THREE.Mesh;
  private hist = new Map<number, Pt[]>();
  private pos = new Float32Array(MAX_SHIPS * VERTS * 3);
  private col = new Float32Array(MAX_SHIPS * VERTS * 4);
  private geo = new THREE.BufferGeometry();
  private posAttr: THREE.BufferAttribute;
  private colAttr: THREE.BufferAttribute;

  constructor(private half: number) {
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute("position", this.posAttr);
    this.geo.setAttribute("color", this.colAttr);
    const idx = new Uint32Array(MAX_SHIPS * IDX);
    for (let s = 0; s < MAX_SHIPS; s++) {
      const v0 = s * VERTS;
      let o = s * IDX;
      for (let i = 0; i < POINTS - 1; i++) {
        const a = v0 + i * 2;
        idx[o++] = a; idx[o++] = a + 1; idx[o++] = a + 2; idx[o++] = a + 1; idx[o++] = a + 3; idx[o++] = a + 2;
      }
      idx[o++] = v0 + POINTS * 2; idx[o++] = v0 + POINTS * 2 + 1; idx[o++] = v0 + POINTS * 2 + 2;
    }
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.raycast = () => {};
  }

  forget(id: number): void { this.hist.delete(id); }

  /** 艦ごとに毎フレーム呼ぶ前に、動いている艦の履歴を更新する(位置は世界座標) */
  record(id: number, x: number, z: number, h: number, v: number, hull: HullId, t: number): void {
    const hd = HULLS[hull];
    let a = this.hist.get(id);
    if (!a) this.hist.set(id, (a = []));
    while (a.length && t - a[0]!.t > LIFE) a.shift();
    if (v < 0.3) return;
    const sx = x - Math.cos(h) * hd.len * 0.45, sz = z - Math.sin(h) * hd.len * 0.45;
    const last = a[a.length - 1];
    if (last && Math.hypot(sx - last.x, sz - last.z) < GAP) return;
    a.push({ x: sx, z: sz, h, t, k: Math.min(1, v / hd.vmax) });
    if (a.length > POINTS - 1) a.shift();
  }

  /** 全艦ぶんの頂点を作り直す。ships は (id, 世界座標 x z, 向き, 速さ, 船体) */
  update(ships: readonly { id: number; x: number; z: number; h: number; v: number; hull: HullId }[], waves: readonly Wave[], t: number, focus: THREE.Vector3): void {
    let n = 0;
    for (const s of ships) {
      if (n >= MAX_SHIPS) break;
      const a = this.hist.get(s.id);
      const moving = s.v >= 0.3;
      if (!moving && (!a || !a.length)) continue;
      if (Math.hypot(s.x - focus.x, s.z - focus.z) > NEAR) continue;
      const hd = HULLS[s.hull];
      const vo = n * VERTS;
      let w = 0; // 書いた点の数
      const put = (px: number, pz: number, perpx: number, perpz: number, width: number, alpha: number) => {
        const i = vo + w * 2;
        const y = waveHeight(waves, px, pz, t) + 0.07;
        const hw = width / 2;
        this.pos.set([px + perpx * hw, y, pz + perpz * hw, px - perpx * hw, y, pz - perpz * hw], i * 3);
        this.col.set([1, 1, 1, alpha, 1, 1, 1, alpha], i * 4);
        w++;
      };
      // 先頭 = いまの艦尾(動いているときだけ。止まったら残りが消えるのを待つ)
      if (moving) {
        const k = Math.min(1, s.v / hd.vmax);
        put(s.x - Math.cos(s.h) * hd.len * 0.45, s.z - Math.sin(s.h) * hd.len * 0.45, -Math.sin(s.h), Math.cos(s.h), hd.beam * (1.2 + 0.4 * k), 0.7 * k);
      }
      if (a) {
        for (let i = a.length - 1; i >= 0 && w < POINTS; i--) {
          const p = a[i]!;
          const age = (t - p.t) / LIFE;
          if (age >= 1) break;
          const fade = Math.pow(1 - age, 1.4);
          put(p.x, p.z, -Math.sin(p.h), Math.cos(p.h), hd.beam * (1.1 + 2.4 * age) * (0.6 + 0.4 * p.k), 0.7 * p.k * fade);
        }
      }
      if (w < 2) { continue; }
      // 余った点は最後の点に重ねる(面積 0)
      const li = vo + (w - 1) * 2;
      for (let i = w; i < POINTS; i++) {
        const o = vo + i * 2;
        this.pos.copyWithin(o * 3, li * 3, li * 3 + 6);
        this.col.set([1, 1, 1, 0, 1, 1, 1, 0], o * 4);
      }
      // 船首の波: 艦首の先に白い三角(速いほど大きく濃く)
      const bi = vo + POINTS * 2;
      const k = moving ? Math.min(1, s.v / hd.vmax) : 0;
      const fx = Math.cos(s.h), fz = Math.sin(s.h), px = -fz, pz = fx;
      const tipx = s.x + fx * (hd.len * 0.5 + hd.len * 0.12 * k), tipz = s.z + fz * (hd.len * 0.5 + hd.len * 0.12 * k);
      const bx = s.x + fx * hd.len * 0.12, bz = s.z + fz * hd.len * 0.12;
      const sp = hd.beam * (0.7 + 0.8 * k);
      const y = waveHeight(waves, tipx, tipz, t) + 0.08;
      this.pos.set([tipx, y, tipz, bx + px * sp, y, bz + pz * sp, bx - px * sp, y, bz - pz * sp], bi * 3);
      this.col.set([1, 1, 1, 0.75 * k, 1, 1, 1, 0, 1, 1, 1, 0], bi * 4);
      n++;
    }
    this.geo.setDrawRange(0, n * IDX);
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.posAttr.updateRanges = [{ start: 0, count: n * VERTS * 3 }];
    this.colAttr.updateRanges = [{ start: 0, count: n * VERTS * 4 }];
  }
}

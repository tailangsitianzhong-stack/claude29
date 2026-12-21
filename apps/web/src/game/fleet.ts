import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HULL_IDS, HULLS, type HullId, type Ship } from "@fleet/sim";
import { waveTilt, type Wave } from "../sea/waves";
import { WakeView } from "./wake";

/**
 * 艦の表示(仮の形。R4b で実在艦の設計データから作る)。船体の種類ごとに InstancedMesh 1 つ(描画命令 4 回)。
 * sim の刻みの間は、前の刻みと今の刻みの位置・向きを補間する。波の高さと傾きを足す。
 */
export const OWNER_COLORS = [0x4aa8ff, 0xff5a4a, 0x4fdc7a, 0xffc93a];

function hullGeometry(hull: HullId): THREE.BufferGeometry {
  const h = HULLS[hull];
  const L = h.len, B = h.beam * 1.25;
  const parts: THREE.BufferGeometry[] = [];
  // 船体: 箱 + 艦首の楔(色は白 = インスタンスの色がそのまま出る)
  const body = new THREE.BoxGeometry(L * 0.8, 0.42, B).translate(-L * 0.08, 0.05, 0);
  const bow = new THREE.CylinderGeometry(B * 0.5, B * 0.5, 0.42, 3, 1).rotateY(Math.PI / 6).scale(L * 0.25 / B, 1, 1).translate(L * 0.32, 0.05, 0);
  parts.push(body, bow);
  // 上部構造と砲塔(明るい灰色は頂点色で)
  const sup = new THREE.BoxGeometry(L * 0.2, 0.45, B * 0.55).translate(-L * 0.02, 0.48, 0);
  const funnel = new THREE.CylinderGeometry(B * 0.14, B * 0.16, 0.5, 8).translate(-L * 0.18, 0.62, 0);
  const turrets = hull === "patrol" ? 1 : hull === "destroyer" ? 2 : 3;
  const ts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < turrets; i++) {
    const x = i === 0 ? L * 0.22 : i === 1 ? -L * 0.32 : L * 0.1;
    ts.push(new THREE.CylinderGeometry(B * 0.22, B * 0.25, 0.18, 10).translate(x, 0.35, 0));
    ts.push(new THREE.BoxGeometry(B * 0.5, 0.06, 0.06).translate(x + (i === 1 ? -B * 0.3 : B * 0.3), 0.37, 0));
  }
  const top = [sup, funnel, ...ts];
  // 色: 船体は灰色、甲板の帯と煙突の帯に勢力の色(aTeam = 1 のところだけインスタンスの色)
  const band = new THREE.BoxGeometry(L * 0.62, 0.05, B * 1.02).translate(-L * 0.06, 0.27, 0);
  const cap = new THREE.CylinderGeometry(B * 0.15, B * 0.15, 0.14, 8).translate(-L * 0.18, 0.88, 0);
  const paint = (g: THREE.BufferGeometry, k: number, team: number) => {
    const g2 = g.index ? g.toNonIndexed() : g;
    const n = g2.attributes.position!.count;
    g2.setAttribute("color", new THREE.Float32BufferAttribute(new Array(n * 3).fill(k), 3));
    g2.setAttribute("aTeam", new THREE.Float32BufferAttribute(new Array(n).fill(team), 1));
    g2.deleteAttribute("uv");
    return g2;
  };
  return mergeGeometries([...parts.map((p) => paint(p, 0.55, 0)), ...top.map((p) => paint(p, 0.86, 0)), paint(band, 1, 1), paint(cap, 1, 1)])!;
}

interface Track { px: number; pz: number; ph: number; x: number; z: number; h: number }

export class FleetView {
  readonly group = new THREE.Group();
  private meshes = new Map<HullId, THREE.InstancedMesh>();
  private tracks = new Map<number, Track>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, "YZX");
  private c = new THREE.Color();
  /** 描いた位置(選択の判定用)。id → 世界座標 */
  readonly drawn = new Map<number, THREE.Vector3>();
  readonly wake: WakeView;
  /** 沈んでいく艦(見た目だけ)。6 秒で消える */
  private ghosts: { x: number; z: number; h: number; hull: HullId; owner: number; t0: number; side: number }[] = [];

  constructor(private half: number, max = 600) {
    this.wake = new WakeView(half);
    this.group.add(this.wake.mesh);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    // インスタンスの色(勢力)は aTeam のところだけに効かせる(ふつうは全体に掛かる)
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aTeam;")
        .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n vColor.xyz = mix(color.xyz, instanceColor.xyz, aTeam);\n#endif");
    };
    for (const h of HULL_IDS) {
      const mesh = new THREE.InstancedMesh(hullGeometry(h), mat, max);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.meshes.set(h, mesh);
      this.group.add(mesh);
    }
  }

  /** sim が 1 刻み進んだあとに呼ぶ */
  onTick(ships: readonly Ship[]): void {
    const seen = new Set<number>();
    for (const s of ships) {
      seen.add(s.id);
      const t = this.tracks.get(s.id);
      if (t) { t.px = t.x; t.pz = t.z; t.ph = t.h; t.x = s.x; t.z = s.z; t.h = s.h; }
      else this.tracks.set(s.id, { px: s.x, pz: s.z, ph: s.h, x: s.x, z: s.z, h: s.h });
    }
    for (const id of [...this.tracks.keys()]) if (!seen.has(id)) { this.tracks.delete(id); this.drawn.delete(id); this.wake.forget(id); }
  }

  /** 沈没の表示を始める(t は描画の時計) */
  sink(e: { x: number; z: number; h: number; hull: string; owner: number }, t: number): void {
    this.ghosts.push({ x: e.x, z: e.z, h: e.h, hull: e.hull as HullId, owner: e.owner, t0: t, side: (e.x * 7.13 + e.z * 3.7) % 2 > 1 ? 1 : -1 });
  }

  /** alpha = 前の刻みから今の刻みまでの割合(0〜1) */
  draw(ships: readonly Ship[], alpha: number, waves: readonly Wave[], t: number, focus: THREE.Vector3): void {
    const counts = new Map<HullId, number>();
    const wk: { id: number; x: number; z: number; h: number; v: number; hull: HullId }[] = [];
    for (const s of ships) {
      const tr = this.tracks.get(s.id);
      if (!tr) continue;
      const x = tr.px + (tr.x - tr.px) * alpha, z = tr.pz + (tr.z - tr.pz) * alpha;
      let dh = tr.h - tr.ph; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI;
      const h = tr.ph + dh * alpha;
      const hd = HULLS[s.hull];
      const wx = x - this.half, wz = z - this.half;
      const tilt = waveTilt(waves, wx, wz, h, hd.len, hd.beam * 2, t);
      const damp = 1 / (1 + hd.len * 0.25);
      // 曲がるときは外側へ傾く(角速度 × 速さ)
      const heel = Math.max(-0.12, Math.min(0.12, -dh * 10 * s.v * 0.08));
      this.e.set(tilt.roll * damp * 1.4 + heel, -h, tilt.pitch * damp * 1.4);
      this.q.setFromEuler(this.e);
      const p = new THREE.Vector3(wx, tilt.y * (0.5 + 0.5 * damp), wz);
      this.m.compose(p, this.q, new THREE.Vector3(1, 1, 1));
      const mesh = this.meshes.get(s.hull)!;
      const i = counts.get(s.hull) ?? 0;
      counts.set(s.hull, i + 1);
      mesh.setMatrixAt(i, this.m);
      mesh.setColorAt(i, this.c.setHex(OWNER_COLORS[s.owner % 4]!));
      this.drawn.set(s.id, p);
      this.wake.record(s.id, wx, wz, h, s.v, s.hull, t);
      wk.push({ id: s.id, x: wx, z: wz, h, v: s.v, hull: s.hull });
    }
    // 沈んでいく艦: 横に傾いて、艦首か艦尾から沈む
    this.ghosts = this.ghosts.filter((g) => t - g.t0 < 6);
    for (const g of this.ghosts) {
      const k = (t - g.t0) / 6, hd = HULLS[g.hull];
      const wx = g.x - this.half, wz = g.z - this.half;
      const tilt = waveTilt(waves, wx, wz, g.h, hd.len, hd.beam * 2, t);
      this.e.set(tilt.roll * 0.3 + g.side * Math.min(1.3, k * 2.2), -g.h, tilt.pitch * 0.3 - Math.min(0.5, k * 0.9));
      this.q.setFromEuler(this.e);
      this.m.compose(new THREE.Vector3(wx, tilt.y * 0.3 - k * k * 2.2, wz), this.q, new THREE.Vector3(1, 1, 1));
      const mesh = this.meshes.get(g.hull)!;
      const i = counts.get(g.hull) ?? 0;
      counts.set(g.hull, i + 1);
      mesh.setMatrixAt(i, this.m);
      mesh.setColorAt(i, this.c.setHex(OWNER_COLORS[g.owner % 4]!).multiplyScalar(1 - k * 0.6));
    }
    this.wake.update(wk, waves, t, focus);
    for (const [h, mesh] of this.meshes) {
      mesh.count = counts.get(h) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

import * as THREE from "three";
import { COMBAT, HULL_IDS, HULLS, type HullId, type Ship } from "@fleet/sim";
import { buildKit, type ShipKit } from "./shipgen";
import { waveTilt, type Wave } from "../sea/waves";
import { WakeView } from "./wake";

/**
 * 艦の表示(仮の形。R4b で実在艦の設計データから作る)。船体の種類ごとに InstancedMesh 1 つ(描画命令 4 回)。
 * sim の刻みの間は、前の刻みと今の刻みの位置・向きを補間する。波の高さと傾きを足す。
 */
export const OWNER_COLORS = [0x4aa8ff, 0xff5a4a, 0x4fdc7a, 0xffc93a];

const SHIP_GLSL = `
float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hh(i), hh(i+vec2(1,0)), f.x), mix(hh(i+vec2(0,1)), hh(i+vec2(1,1)), f.x), f.y); }
float seamLine(vec2 f, float w){ return 1.0 - smoothstep(0.0, w, min(min(f.x, 1.0-f.x), min(f.y, 1.0-f.y))); }
vec3 shipSurface(vec3 c){
  float s = vSurf;
  if (s > 3.5) return c;                       // 勢力の色
  float fp = length(fwidth(vP));              // 1 画素の大きさ(u)。遠いほど細部を消す
  float fade = 1.0 - smoothstep(0.035, 0.14, fp);
  vec3 col = c;
  if (s < 0.5) {                               // 船体の鋼板
    vec2 pc = vec2(vP.x / 0.55, vP.y / 0.16);
    pc.x += floor(pc.y) * 0.5;
    vec2 id = floor(pc), f = fract(pc);
    float w = max(0.04, fp / 0.16 * 1.3);
    col *= 1.0 - 0.32 * seamLine(f, w) * fade;
    col *= mix(1.0, 0.88 + 0.22 * hh(id), fade);
    // 迷彩(駆逐艦・哨戒艇): 明暗のくさび形の斑
    if (s > 0.2) { float dz = vn(vec2(vP.x * 2.2 + vP.y * 4.0, vP.y * 5.0 - vP.x * 1.3)); col *= mix(1.0, 0.72 + 0.5 * step(0.5, dz), fade); }
    // 錆の筋(喫水線のあたりに濃く)
    float rust = smoothstep(0.55, 0.9, vn(vec2(vP.x * 4.0, vP.y * 0.9 + 3.0 * hh(vec2(floor(vP.x * 4.0), 1.0))))) * (1.0 - clamp((vP.y + 0.1) / 0.45, 0.0, 1.0));
    col = mix(col, vec3(0.42, 0.22, 0.12), rust * 0.55 * fade);
    // 喫水線の下は赤い塗装(ボトムペイント)、境目に藻
    col = mix(col, vec3(0.42, 0.1, 0.09), smoothstep(0.02, -0.02, vP.y));
  } else if (s < 1.5) {                        // 甲板の板張り
    float pz = vP.z / 0.045, pid = floor(pz);
    float fz = fract(pz), bx = vP.x / 0.7 + hh(vec2(pid, 2.0)) * 3.0;
    float seam = (1.0 - smoothstep(0.0, max(0.06, fp / 0.045), min(fz, 1.0 - fz))) * 0.45 + (1.0 - smoothstep(0.0, 0.03, min(fract(bx), 1.0 - fract(bx)))) * 0.25;
    col *= (1.0 - 0.45 * seam * fade) * mix(1.0, 0.85 + 0.3 * hh(vec2(pid, floor(bx))), fade);
  } else if (s < 2.5) {                        // 上部構造: 横の窓の帯と鋼板の目地
    float vert = 1.0 - smoothstep(0.35, 0.65, abs(vN.y));
    vec2 wp = vec2((vP.x + vP.z) / 0.11, vP.y / 0.15);
    float win = step(0.5, fract(wp.y)) * step(0.35, hh(vec2(floor(wp.x), floor(wp.y)))) * step(fract(wp.x), 0.7);
    col = mix(col, vec3(0.1, 0.13, 0.17), win * vert * 0.55 * fade);
    col *= mix(1.0, 0.9 + 0.2 * hh(floor(vec2(vP.x / 0.2, vP.y / 0.2))), fade);
  } else {                                     // 金属(砲・マスト・煙突)
    col *= 0.9 + 0.2 * vn(vP.xz * 9.0 + vP.y * 5.0) * fade + (1.0 - fade) * 0.0;
  }
  // 損傷: すすけて黒ずむ(傷が深いほど広く)。沈む艦は全体が焼けている
  float soot = smoothstep(0.1, 0.6, vDmg) * (0.45 + 0.55 * smoothstep(0.35, 0.75, vn(vP.xz * 5.0 + vP.y * 3.0)));
  col = mix(col, col * 0.18, soot * 0.85);
  return col;
}
`;

interface Track { px: number; pz: number; ph: number; x: number; z: number; h: number }

export class FleetView {
  readonly group = new THREE.Group();
  private meshes = new Map<HullId, THREE.InstancedMesh[]>();
  private turrets = new Map<HullId, THREE.InstancedMesh>();
  private kits = new Map<HullId, ShipKit>();
  /** 砲塔の向き: 撃った方向を向き、5 秒撃たなければ元に戻る。反動も持つ */
  private aim = new Map<number, { b: number; t: number; ang: number[]; rec: number }>();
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
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aTeam; attribute float aSurf; attribute float aDamage;\nvarying vec3 vP; varying vec3 vN; varying float vSurf; varying float vDmg;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvP = position; vN = normal; vSurf = aSurf; vDmg = aDamage;")
        .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n vColor.xyz = mix(color.xyz, instanceColor.xyz, aTeam);\n#endif");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vP; varying vec3 vN; varying float vSurf; varying float vDmg;\n" + SHIP_GLSL)
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n diffuseColor.rgb = shipSurface(diffuseColor.rgb);");
    };
    for (const h of HULL_IDS) {
      const kit = buildKit(h);
      this.kits.set(h, kit);
      const lod: THREE.InstancedMesh[] = kit.lod.map((g) => this.instanced(g, mat, max));
      const tur = this.instanced(kit.turret.geo, mat, max * Math.max(1, kit.mountPos.length));
      this.meshes.set(h, lod); this.turrets.set(h, tur);
      this.group.add(...lod, tur);
    }
  }

  private instanced(g: THREE.BufferGeometry, mat: THREE.Material, n: number): THREE.InstancedMesh {
    g.setAttribute("aDamage", new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.InstancedMesh(g, mat, n);
    m.count = 0; m.frustumCulled = false;
    return m;
  }

  /** sim が 1 刻み進んだあとに呼ぶ */
  onTick(ships: readonly Ship[]): void {
    const seen = new Set<number>();
    for (const s of ships) {
      seen.add(s.id); this.hullOf.set(s.id, s.hull);
      const t = this.tracks.get(s.id);
      if (t) { t.px = t.x; t.pz = t.z; t.ph = t.h; t.x = s.x; t.z = s.z; t.h = s.h; }
      else this.tracks.set(s.id, { px: s.x, pz: s.z, ph: s.h, x: s.x, z: s.z, h: s.h });
    }
    for (const id of [...this.tracks.keys()]) if (!seen.has(id)) { this.tracks.delete(id); this.drawn.delete(id); this.wake.forget(id); this.aim.delete(id); this.hullOf.delete(id); }
  }

  /** 沈没の表示を始める(t は描画の時計) */
  sink(e: { x: number; z: number; h: number; hull: string; owner: number }, t: number): void {
    this.ghosts.push({ x: e.x, z: e.z, h: e.h, hull: e.hull as HullId, owner: e.owner, t0: t, side: (e.x * 7.13 + e.z * 3.7) % 2 > 1 ? 1 : -1 });
  }

  /** alpha = 前の刻みから今の刻みまでの割合(0〜1) */
  draw(ships: readonly Ship[], alpha: number, waves: readonly Wave[], t: number, focus: THREE.Vector3, cam: THREE.Vector3, dt = 0.016): void {
    this.counts.clear(); this.tcounts.clear();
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
      this.place(s.hull, s.owner, p, 1 - s.hp / COMBAT[s.hull].hp, s.id, h, t, dt, cam, 1);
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
      this.place(g.hull, g.owner, new THREE.Vector3(wx, tilt.y * 0.3 - k * k * 2.2, wz), 1, -1, g.h, t, dt, cam, 1 - k * 0.6);
    }
    this.wake.update(wk, waves, t, focus);
    for (const [hid, lods] of this.meshes) {
      const h = HULL_IDS.indexOf(hid);
      lods.forEach((mesh, lv) => {
        mesh.count = this.counts.get(h * 3 + lv) ?? 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        (mesh.geometry.getAttribute("aDamage") as THREE.BufferAttribute).needsUpdate = true;
      });
      const tm = this.turrets.get(hid)!;
      tm.count = this.tcounts.get(h) ?? 0;
      tm.instanceMatrix.needsUpdate = true;
      if (tm.instanceColor) tm.instanceColor.needsUpdate = true;
      (tm.geometry.getAttribute("aDamage") as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  private counts = new Map<number, number>();
  private tcounts = new Map<number, number>();
  private tm = new THREE.Matrix4();
  private tq = new THREE.Quaternion();
  private ax = new THREE.Vector3(0, 1, 0);
  private tv = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);

  /** 艦 1 隻を、距離に合った詳細度の船体と、砲塔のインスタンスとして並べる(this.m に艦の行列が入っている) */
  private place(hull: HullId, owner: number, p: THREE.Vector3, dmg: number, id: number, h: number, t: number, dt: number, cam: THREE.Vector3, shade: number): void {
    const hi = HULL_IDS.indexOf(hull);
    const dist = p.distanceTo(cam);
    const lv = dist < 85 ? 0 : dist < 180 ? 1 : 2;
    const key = hi * 3 + lv;
    const i = this.counts.get(key) ?? 0;
    this.counts.set(key, i + 1);
    const mesh = this.meshes.get(hull)![lv]!;
    mesh.setMatrixAt(i, this.m);
    mesh.setColorAt(i, this.c.setHex(OWNER_COLORS[owner % 4]!).multiplyScalar(shade));
    (mesh.geometry.getAttribute("aDamage") as THREE.BufferAttribute).setX(i, dmg);
    if (lv === 2) return;
    // 砲塔: 撃った方向を向く(旋回 1.1 rad/s)。撃っていなければ元の向きへ。撃った直後は反動で少し引く
    const kit = this.kits.get(hull)!;
    const tur = this.turrets.get(hull)!;
    let st = id >= 0 ? this.aim.get(id) : undefined;
    if (id >= 0 && !st) { st = { b: 0, t: -99, ang: kit.mountPos.map((m) => m.face * Math.PI), rec: 0 }; this.aim.set(id, st); }
    const aiming = !!st && t - st.t < 5;
    const j0 = this.tcounts.get(hi) ?? 0;
    kit.mountPos.forEach((mp, k) => {
      let want = mp.face * Math.PI;
      if (st && aiming) { let r = st.b - h; r = Math.atan2(Math.sin(r), Math.cos(r)); want = r; }
      if (st) {
        let da = want - st.ang[k]!; da = Math.atan2(Math.sin(da), Math.cos(da));
        const step = 1.1 * dt;
        st.ang[k] = st.ang[k]! + Math.max(-step, Math.min(step, da));
      }
      const ang = st ? st.ang[k]! : want;
      const rec = st ? Math.max(0, st.rec) : 0;
      this.tq.setFromAxisAngle(this.ax, -ang);
      this.tv.set(mp.x - Math.cos(ang) * rec * 0.12 * mp.s, mp.y, -Math.sin(ang) * 0 + 0);
      this.tm.compose(this.tv, this.tq, this.tmScale.setScalar(mp.s));
      this.tm.premultiply(this.m);
      const ti = j0 + k;
      tur.setMatrixAt(ti, this.tm);
      tur.setColorAt(ti, this.c.setHex(OWNER_COLORS[owner % 4]!).multiplyScalar(shade));
      (tur.geometry.getAttribute("aDamage") as THREE.BufferAttribute).setX(ti, dmg);
    });
    this.tcounts.set(hi, j0 + kit.mountPos.length);
    if (st) st.rec -= dt * 3;
  }
  private tmScale = new THREE.Vector3(1, 1, 1);

  /** 砲撃の知らせ(撃った艦の砲塔を、撃った方向へ向けて、反動を付ける) */
  onFire(id: number, bearing: number, t: number): void {
    const hullOf = this.hullOf.get(id);
    let st = this.aim.get(id);
    if (!st) { const kit = hullOf ? this.kits.get(hullOf) : undefined; st = { b: bearing, t, ang: kit ? kit.mountPos.map((m) => m.face * Math.PI) : [], rec: 0 }; this.aim.set(id, st); }
    st.b = bearing; st.t = t; st.rec = 1;
  }
  hullOf = new Map<number, HullId>();
}

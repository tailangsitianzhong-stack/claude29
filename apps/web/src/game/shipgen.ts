import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { HullId } from "@fleet/sim";
import { HULLS } from "@fleet/sim";

/**
 * 艦の形を設計データから作る(R4b)。docs/r4b-ships.md
 * 船体は断面(艦首〜艦尾の「ステーション」)を並べた曲面で、舷弧(艦首・艦尾が高い)・艦首の傾き・フレア・艦尾の絞りを持つ。
 * 上部構造(艦橋の段、煙突、マスト、カタパルトなど)は箱と筒の組み合わせ。砲塔は別メッシュ(旋回・反動のため)。
 * 板の継ぎ目・甲板の板張り・窓・錆・喫水線は、形ではなくシェーダ(fleet.ts)で描く。aSurf で面の種類を伝える:
 *   0 船体の鋼板 / 0.25 迷彩つきの鋼板 / 1 甲板 / 2 上部構造 / 3 金属(砲・マスト) / 4 勢力の色
 * 向きは +x が艦首、y が上(喫水線が 0)。単位は u。
 */
export const SURF = { hull: 0, camo: 0.25, deck: 1, sup: 2, metal: 3, team: 4 };

interface Tier { x: number; l: number; w: number; y0: number; h: number; z?: number; surf?: number }
interface Funnel { x: number; y0: number; h: number; r: number; rake: number }
interface Mast { x: number; y0: number; h: number; r: number; yard?: number }
export interface Mount { x: number; y0: number; face: 0 | 1; s: number }
interface Design {
  /** 船体: 幅 B、喫水 draft、乾舷 free、舷弧 sheer、艦首の傾き rake、フレア、船体の色と迷彩 */
  B: number; draft: number; free: number; sheer: number; rake: number; flare: number;
  hullCol: [number, number, number]; deckCol: [number, number, number]; supCol: [number, number, number]; camo: boolean;
  tiers: Tier[]; funnels: Funnel[]; masts: Mast[]; mounts: Mount[];
  /** 砲塔: 半径・高さ・砲身の数・砲身の長さ */
  turret: { r: number; h: number; n: number; barrel: number };
}

const DESIGNS: Record<HullId, Design> = {
  // 哨戒艇: 小型の高速艇。前に単装砲、艦橋と短いマスト
  patrol: {
    B: 0.55, draft: 0.12, free: 0.13, sheer: 0.3, rake: 0.8, flare: 0.25,
    hullCol: [0.3, 0.36, 0.42], deckCol: [0.5, 0.48, 0.42], supCol: [0.62, 0.66, 0.68], camo: false,
    tiers: [{ x: 0.06, l: 0.22, w: 0.62, y0: 0, h: 0.16 }, { x: 0.1, l: 0.14, w: 0.45, y0: 0.16, h: 0.12 }, { x: -0.2, l: 0.14, w: 0.5, y0: 0, h: 0.07, surf: 3 }],
    funnels: [{ x: -0.07, y0: 0.1, h: 0.17, r: 0.045, rake: 0.2 }],
    masts: [{ x: 0.08, y0: 0.28, h: 0.3, r: 0.012, yard: 0.14 }],
    mounts: [{ x: 0.3, y0: 0, face: 0, s: 1 }],
    turret: { r: 0.07, h: 0.07, n: 1, barrel: 0.2 },
  },
  // 駆逐艦(吹雪型風): 細長い船体、背負い式の前部砲塔 2 基と後部 1 基、煙突 2 本、三脚マスト
  destroyer: {
    B: 0.72, draft: 0.16, free: 0.18, sheer: 0.38, rake: 1.0, flare: 0.4,
    hullCol: [0.36, 0.4, 0.45], deckCol: [0.42, 0.42, 0.4], supCol: [0.55, 0.58, 0.6], camo: true,
    tiers: [
      { x: 0.1, l: 0.14, w: 0.55, y0: 0, h: 0.2 }, { x: 0.1, l: 0.1, w: 0.4, y0: 0.2, h: 0.17 }, { x: 0.1, l: 0.07, w: 0.3, y0: 0.37, h: 0.1 },
      { x: -0.09, l: 0.12, w: 0.4, y0: 0, h: 0.1 }, { x: -0.27, l: 0.07, w: 0.45, y0: 0, h: 0.09, surf: 3 },
    ],
    funnels: [{ x: -0.01, y0: 0.1, h: 0.3, r: 0.085, rake: 0.2 }, { x: -0.15, y0: 0.1, h: 0.27, r: 0.085, rake: 0.22 }],
    masts: [{ x: 0.1, y0: 0.47, h: 0.34, r: 0.016, yard: 0.2 }, { x: -0.3, y0: 0.1, h: 0.3, r: 0.012 }],
    mounts: [{ x: 0.32, y0: 0, face: 0, s: 1 }, { x: 0.21, y0: 0.11, face: 0, s: 1 }, { x: -0.34, y0: 0, face: 1, s: 1 }],
    turret: { r: 0.11, h: 0.1, n: 2, barrel: 0.32 },
  },
  // 巡洋艦(最上型風): 重ねた艦橋の塔、煙突 1 本、前後 2 基ずつの 3 連装砲塔、後部にカタパルト
  cruiser: {
    B: 0.95, draft: 0.2, free: 0.22, sheer: 0.36, rake: 1.0, flare: 0.4,
    hullCol: [0.4, 0.43, 0.47], deckCol: [0.55, 0.47, 0.34], supCol: [0.6, 0.63, 0.65], camo: false,
    tiers: [
      { x: 0.0, l: 0.16, w: 0.5, y0: 0, h: 0.24 }, { x: 0.0, l: 0.12, w: 0.4, y0: 0.24, h: 0.22 }, { x: 0.0, l: 0.1, w: 0.32, y0: 0.46, h: 0.2 }, { x: 0.01, l: 0.08, w: 0.26, y0: 0.66, h: 0.16 },
      { x: -0.13, l: 0.1, w: 0.36, y0: 0, h: 0.1 }, { x: -0.36, l: 0.12, w: 0.4, y0: 0, h: 0.08, surf: 3 },
    ],
    funnels: [{ x: -0.12, y0: 0.1, h: 0.42, r: 0.12, rake: 0.3 }],
    masts: [{ x: 0.01, y0: 0.82, h: 0.4, r: 0.016, yard: 0.22 }, { x: -0.25, y0: 0.1, h: 0.34, r: 0.014 }],
    mounts: [{ x: 0.3, y0: 0, face: 0, s: 1 }, { x: 0.2, y0: 0.14, face: 0, s: 1 }, { x: -0.26, y0: 0, face: 1, s: 1 }, { x: -0.18, y0: 0.14, face: 1, s: 1 }],
    turret: { r: 0.17, h: 0.13, n: 3, barrel: 0.5 },
  },
  // 戦艦(大和型風): 巨大なパゴダ型の艦橋、太い煙突、前 2 基(背負い式)後ろ 1 基の 3 連装主砲
  battleship: {
    B: 1.42, draft: 0.3, free: 0.3, sheer: 0.32, rake: 1.1, flare: 0.45,
    hullCol: [0.38, 0.41, 0.45], deckCol: [0.56, 0.47, 0.33], supCol: [0.6, 0.63, 0.65], camo: false,
    tiers: [
      { x: -0.06, l: 0.2, w: 0.55, y0: 0, h: 0.3 }, { x: -0.06, l: 0.15, w: 0.45, y0: 0.3, h: 0.28 }, { x: -0.06, l: 0.12, w: 0.36, y0: 0.58, h: 0.26 },
      { x: -0.06, l: 0.1, w: 0.3, y0: 0.84, h: 0.24 }, { x: -0.055, l: 0.1, w: 0.36, y0: 1.08, h: 0.15 }, { x: -0.05, l: 0.06, w: 0.2, y0: 1.23, h: 0.14 },
      { x: -0.2, l: 0.06, w: 0.2, y0: 0, h: 0.16, z: 0.42 }, { x: -0.2, l: 0.06, w: 0.2, y0: 0, h: 0.16, z: -0.42 },
      { x: -0.38, l: 0.14, w: 0.42, y0: 0, h: 0.1, surf: 3 },
    ],
    funnels: [{ x: -0.18, y0: 0.3, h: 0.5, r: 0.2, rake: 0.25 }],
    masts: [{ x: -0.05, y0: 1.37, h: 0.55, r: 0.02, yard: 0.3 }, { x: -0.29, y0: 0.3, h: 0.7, r: 0.018, yard: 0.2 }],
    mounts: [{ x: 0.3, y0: 0, face: 0, s: 1 }, { x: 0.17, y0: 0.2, face: 0, s: 1 }, { x: -0.31, y0: 0, face: 1, s: 1 }],
    turret: { r: 0.3, h: 0.22, n: 3, barrel: 0.95 },
  },
  // 採掘艦: 角ばった広い船体、後ろに艦橋、前に荷役のクレーンと船倉の蓋(砲塔なし)
  miner: {
    B: 1.05, draft: 0.2, free: 0.2, sheer: 0.08, rake: 0.5, flare: 0.1,
    hullCol: [0.42, 0.3, 0.26], deckCol: [0.34, 0.38, 0.36], supCol: [0.84, 0.82, 0.76], camo: false,
    tiers: [
      { x: -0.3, l: 0.17, w: 0.66, y0: 0, h: 0.26 }, { x: -0.3, l: 0.13, w: 0.5, y0: 0.26, h: 0.2 }, { x: -0.3, l: 0.07, w: 0.3, y0: 0.46, h: 0.1 },
      { x: 0.12, l: 0.16, w: 0.62, y0: 0, h: 0.05, surf: 3 }, { x: -0.07, l: 0.16, w: 0.62, y0: 0, h: 0.05, surf: 3 }, { x: 0.31, l: 0.12, w: 0.5, y0: 0, h: 0.05, surf: 3 },
    ],
    funnels: [{ x: -0.37, y0: 0.2, h: 0.3, r: 0.07, rake: 0.1 }],
    masts: [{ x: 0.2, y0: 0.05, h: 0.62, r: 0.022, yard: 0.5 }, { x: 0.02, y0: 0.05, h: 0.62, r: 0.022, yard: 0.5 }, { x: -0.3, y0: 0.56, h: 0.3, r: 0.012 }],
    mounts: [],
    turret: { r: 0.05, h: 0.05, n: 1, barrel: 0.1 },
  },
};

type Rgb = [number, number, number];
class Builder {
  parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, col: Rgb, surf: number, team = 0): void {
    const g2 = g.index ? g.toNonIndexed() : g;
    const n = g2.attributes.position!.count;
    const c: number[] = [], sf: number[] = [], tm: number[] = [];
    for (let i = 0; i < n; i++) { c.push(col[0], col[1], col[2]); sf.push(surf); tm.push(team); }
    g2.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    g2.setAttribute("aSurf", new THREE.Float32BufferAttribute(sf, 1));
    g2.setAttribute("aTeam", new THREE.Float32BufferAttribute(tm, 1));
    g2.deleteAttribute("uv");
    this.parts.push(g2);
  }
  build(): THREE.BufferGeometry { return mergeGeometries(this.parts)!; }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 艦の中心線での甲板の高さ(x は艦首が +) */
export function deckY(d: Design, L: number, x: number): number {
  const s = Math.min(1, Math.max(0, x / L + 0.5)), e = 2 * s - 1;
  return d.free * (1 + d.sheer * e * e * (s > 0.5 ? 1.35 : 1));
}

function hullGeometry(d: Design, L: number, nx: number, nt: number): { pos: number[]; deckPos: number[] } & { geo: THREE.BufferGeometry; deck: THREE.BufferGeometry } {
  const rows = 2 * nt + 1;
  const pos: number[] = [];
  const deckPos: number[] = [];
  const halfB = (s: number) => {
    if (s < 0.16) { const u = s / 0.16; return lerp(0.58, 1, u * u * (3 - 2 * u)); }
    if (s <= 0.55) return 1;
    const u = (s - 0.55) / 0.45;
    return Math.max(0, 1 - Math.pow(u, 2.1));
  };
  for (let i = 0; i <= nx; i++) {
    const s = i / nx, hb = (d.B / 2) * halfB(s);
    const free = deckY(d, L, (s - 0.5) * L);
    const bowU = s > 0.55 ? (s - 0.55) / 0.45 : 0;
    for (let k = 0; k < rows; k++) {
      const side = k < nt ? -1 : k === nt ? 0 : 1;
      const j = k <= nt ? nt - k : k - nt;
      const t = j / nt;
      const sect = Math.pow(Math.sin(Math.min(1, t / 0.6) * Math.PI / 2), 0.85) * (1 + d.flare * 0.5 * bowU * Math.max(0, t - 0.5));
      const y = -d.draft + t * (d.draft + free);
      const x = (s - 0.5) * L + d.rake * t * Math.pow(bowU, 3) * L * 0.045;
      pos.push(x, y, side * hb * sect);
    }
    // 甲板の縁(左右)
    if (i <= nx) deckPos.push(((s - 0.5) * L) + d.rake * Math.pow(bowU, 3) * L * 0.045, free, -hb, ((s - 0.5) * L) + d.rake * Math.pow(bowU, 3) * L * 0.045, free, hb);
  }
  const idx: number[] = [];
  for (let i = 0; i < nx; i++)
    for (let k = 0; k < rows - 1; k++) {
      const a = i * rows + k, b = a + 1, c = a + rows, e = c + 1;
      idx.push(a, c, b, b, c, e);
    }
  // 艦尾の板(トランサム)
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // 甲板
  const di: number[] = [];
  for (let i = 0; i < nx; i++) { const a = i * 2; di.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute("position", new THREE.Float32BufferAttribute(deckPos, 3));
  dg.setIndex(di);
  dg.computeVertexNormals();
  // 向きをそろえる(上向き)
  const n = dg.attributes.normal!;
  for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setY(i, -n.getY(i));
  return { pos, deckPos, geo: g, deck: dg };
}

/** 船体の向き(外向きの法線)をそろえる: 三角形の向きが逆なら反転 */
function fixWinding(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.attributes.position!, ix = g.index!;
  let c = 0;
  for (let i = 0; i < ix.count; i += 3) {
    const a = ix.getX(i), b = ix.getX(i + 1), cc = ix.getX(i + 2);
    const ux = p.getX(b) - p.getX(a), uy = p.getY(b) - p.getY(a), uz = p.getZ(b) - p.getZ(a);
    const vx = p.getX(cc) - p.getX(a), vy = p.getY(cc) - p.getY(a), vz = p.getZ(cc) - p.getZ(a);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    // 外向き = 中心線から離れる向き(z の符号と同じ)か、艦底では下向き
    const zc = (p.getZ(a) + p.getZ(b) + p.getZ(cc)) / 3;
    c += nz * zc > 0 ? 1 : -1;
  }
  if (c < 0) {
    for (let i = 0; i < ix.count; i += 3) { const t = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, t); }
    g.computeVertexNormals();
  }
  return g;
}

export interface TurretDef { geo: THREE.BufferGeometry; mounts: Mount[]; y: number[] }
export interface ShipKit {
  lod: THREE.BufferGeometry[];
  turret: TurretDef;
  /** 砲塔の位置(艦の中心からの x、甲板の高さ y)を、LOD ごとの艦の長さ L のぶんだけ求めたもの */
  mountPos: { x: number; y: number; face: 0 | 1; s: number }[];
  /** 砲口の位置(艦の中心から、砲塔の向きに沿って): 砲煙の出る場所 */
  muzzle: number;
}

export function turretGeometry(d: Design): THREE.BufferGeometry {
  const t = d.turret, b = new Builder();
  const metal: Rgb = [0.34, 0.36, 0.39], dark: Rgb = [0.22, 0.23, 0.25];
  b.add(new THREE.CylinderGeometry(t.r, t.r * 1.08, t.h, 14).translate(0, t.h / 2, 0), metal, SURF.metal);
  // 砲塔の前面(傾斜した箱)と砲身
  b.add(new THREE.BoxGeometry(t.r * 1.6, t.h * 0.55, t.r * 1.7).translate(t.r * 0.15, t.h * 1.0, 0), [0.4, 0.42, 0.45], SURF.metal);
  b.add(new THREE.BoxGeometry(t.r * 0.5, t.h * 0.1, t.r * 1.2).translate(-t.r * 0.35, t.h * 1.3, 0), [1, 1, 1], SURF.team, 1);
  const sp = t.n === 1 ? 0 : (t.r * 1.5) / (t.n - 1);
  for (let i = 0; i < t.n; i++) {
    const z = t.n === 1 ? 0 : -t.r * 0.75 + i * sp;
    b.add(new THREE.CylinderGeometry(t.r * 0.09, t.r * 0.11, t.barrel, 6).rotateZ(-Math.PI / 2).translate(t.r * 0.8 + t.barrel / 2, t.h * 1.0, z), dark, SURF.metal);
  }
  return b.build();
}

/** 設計から LOD 3 段階の船体と砲塔を作る */
export function buildKit(hull: HullId): ShipKit {
  const d = DESIGNS[hull], L = HULLS[hull].len;
  const lods: THREE.BufferGeometry[] = [];
  for (const lv of [0, 1, 2]) {
    const b = new Builder();
    const nx = [28, 12, 6][lv]!, nt = [5, 3, 2][lv]!;
    const h = hullGeometry(d, L, nx, nt);
    b.add(fixWinding(h.geo), d.hullCol, d.camo ? SURF.camo : SURF.hull);
    b.add(h.deck, d.deckCol, SURF.deck);
    // 艦尾の板(最初のステーションを扇形でふさぐ)
    {
      const rows = 2 * nt + 1, cp: number[] = [];
      const P = (k: number) => [h.pos[k * 3]!, h.pos[k * 3 + 1]!, h.pos[k * 3 + 2]!];
      for (let k = 0; k < rows - 1; k++) cp.push(...P(nt), ...P(k), ...P(k + 1));
      const cg = new THREE.BufferGeometry();
      cg.setAttribute("position", new THREE.Float32BufferAttribute(cp, 3));
      cg.computeVertexNormals();
      b.add(cg, d.hullCol, d.camo ? SURF.camo : SURF.hull);
    }
    const dy = (x: number) => deckY(d, L, x);
    const tiers = lv === 0 ? d.tiers : lv === 1 ? d.tiers.filter((t) => t.z === undefined && (t.surf ?? 2) === 2).slice(0, 4) : d.tiers.filter((t) => t.z === undefined && (t.surf ?? 2) === 2).slice(0, 2);
    for (const t of tiers) {
      const x = t.x * L;
      b.add(new THREE.BoxGeometry(t.l * L, t.h, t.w * d.B).translate(x, dy(x) + t.y0 + t.h / 2, (t.z ?? 0) * d.B / 2), t.surf === 3 ? [0.4, 0.42, 0.44] : d.supCol, t.surf ?? SURF.sup);
    }
    // 識別の帯: 艦首側と艦尾側の甲板に、勢力の色の板(遠くからでも陣営が分かる)
    if (lv < 2) for (const sx of [0.4, -0.4]) b.add(new THREE.BoxGeometry(L * 0.07, 0.012, d.B * 0.56).translate(sx * L, dy(sx * L) + 0.008, 0), [1, 1, 1], SURF.team, 1);
    for (const f of d.funnels) {
      const x = f.x * L;
      const g = new THREE.CylinderGeometry(f.r * 0.8, f.r, f.h, lv === 0 ? 14 : 6).translate(0, f.h / 2, 0).rotateZ(f.rake).translate(x, dy(x) + f.y0, 0);
      b.add(g, [0.16, 0.17, 0.19], SURF.metal);
      // 勢力の色の帯(煙突の上)
      const topX = x - Math.sin(f.rake) * f.h * 0.9;
      b.add(new THREE.CylinderGeometry(f.r * 0.82, f.r * 0.86, f.h * 0.16, lv === 0 ? 14 : 6).translate(topX, dy(x) + f.y0 + f.h * 0.78, 0), [1, 1, 1], SURF.team, 1);
    }
    if (lv < 2) for (const m of d.masts) {
      const x = m.x * L, y = dy(x) + m.y0;
      b.add(new THREE.CylinderGeometry(m.r * 0.6, m.r, m.h, 5).translate(x, y + m.h / 2, 0), [0.25, 0.27, 0.3], SURF.metal);
      if (m.yard && lv === 0) b.add(new THREE.BoxGeometry(m.r * 1.2, m.r * 1.2, m.yard).translate(x, y + m.h * 0.7, 0), [0.25, 0.27, 0.3], SURF.metal);
      // 旗(勢力の色)
      if (lv === 0 && m === d.masts[0]) b.add(new THREE.BoxGeometry(m.r * 0.5, m.h * 0.12, m.h * 0.28).translate(x - m.r * 2, y + m.h * 0.88, 0), [1, 1, 1], SURF.team, 1);
    }
    lods.push(b.build());
  }
  return {
    lod: lods,
    turret: { geo: turretGeometry(d), mounts: d.mounts, y: [] },
    mountPos: d.mounts.map((m) => ({ x: m.x * L, y: deckY(d, L, m.x * L) + m.y0, face: m.face, s: m.s })),
    muzzle: d.turret.r * 0.8 + d.turret.barrel,
  };
}

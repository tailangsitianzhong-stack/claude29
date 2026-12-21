/**
 * 経路探索: 1 u の格子の A*(8 方向、角は切らない)+ 見通しでの間引き。
 * 通れるマス = 艦の navR 以上、陸(深い艦は浅瀬も)から離れているマス。
 * 陸に近いマスは少し高くつけて、海の真ん中を通りやすくする。
 * 同点は「f が小さい → 入った順」で決める(決定論)。
 */
import { HULLS, type HullId } from "./classes";
import { dlen } from "./dmath";
import { type MapData } from "./map";

const SQ2 = Math.SQRT2;
/** 陸の近くの割り増し: この距離(u)より近いと、1 マスごとに最大 NEAR_COST 足す */
const NEAR_DIST = 4;
const NEAR_COST = 0.6;
/** 見積もりの重み(1 より大きいと速いが、少し遠回りを許す。見通しの間引きで目立たない) */
const HW = 1.25;

export function passable(m: MapData, i: number, hull: HullId): boolean {
  const h = HULLS[hull];
  return (h.deep ? m.distShoal[i]! : m.distLand[i]!) >= h.navR;
}

/** 線分 a→b が、ずっと通れるマスの上を通るか(0.35 u ごとに調べる) */
export function lineClear(m: MapData, ax: number, az: number, bx: number, bz: number, hull: HullId): boolean {
  const d = dlen(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(d / 0.35));
  for (let k = 0; k <= n; k++) {
    const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
    const cx = Math.floor(x), cz = Math.floor(z);
    if (cx < 0 || cz < 0 || cx >= m.size || cz >= m.size) return false;
    if (!passable(m, cz * m.size + cx, hull)) return false;
  }
  return true;
}

/** 目的のマスが通れなければ、近い順(リングを広げる)に通れるマスを探す */
export function nearestPassable(m: MapData, x: number, z: number, hull: HullId, maxR = 40): { x: number; z: number } | null {
  const cx = Math.floor(x), cz = Math.floor(z);
  for (let r = 0; r <= maxR; r++) {
    let best: { x: number; z: number; d: number } | null = null;
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= m.size || nz >= m.size) continue;
        if (!passable(m, nz * m.size + nx, hull)) continue;
        const ex = nx + 0.5 - x, ez = nz + 0.5 - z;
        const d = ex * ex + ez * ez;
        if (!best || d < best.d) best = { x: nx + 0.5, z: nz + 0.5, d };
      }
    if (best) return r === 0 ? { x, z } : { x: best.x, z: best.z };
  }
  return null;
}

/** 使い回す作業領域(マップの大きさごと) */
class Scratch {
  g: Float64Array; from: Int32Array; stamp: Uint32Array; closed: Uint32Array; gen = 0;
  heap: number[] = []; hf: number[] = []; hseq: number[] = []; seq = 0;
  constructor(n: number) { this.g = new Float64Array(n); this.from = new Int32Array(n); this.stamp = new Uint32Array(n); this.closed = new Uint32Array(n); }
}
const scratch = new Map<number, Scratch>();

function push(s: Scratch, i: number, f: number): void {
  const h = s.heap, hf = s.hf, hq = s.hseq;
  let k = h.length; const q = s.seq++;
  h.push(i); hf.push(f); hq.push(q);
  while (k > 0) {
    const p = (k - 1) >> 1;
    if (hf[p]! < f || (hf[p] === f && hq[p]! < q)) break;
    h[k] = h[p]!; hf[k] = hf[p]!; hq[k] = hq[p]!; k = p;
  }
  h[k] = i; hf[k] = f; hq[k] = q;
}
function pop(s: Scratch): number {
  const h = s.heap, hf = s.hf, hq = s.hseq;
  const top = h[0]!;
  const li = h.pop()!, lf = hf.pop()!, lq = hq.pop()!;
  const n = h.length;
  if (n > 0) {
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= n) break;
      if (c + 1 < n && (hf[c + 1]! < hf[c]! || (hf[c + 1] === hf[c] && hq[c + 1]! < hq[c]!))) c++;
      if (lf < hf[c]! || (lf === hf[c] && lq < hq[c]!)) break;
      h[k] = h[c]!; hf[k] = hf[c]!; hq[k] = hq[c]!; k = c;
    }
    h[k] = li; hf[k] = lf; hq[k] = lq;
  }
  return top;
}

export interface PathStats { expanded: number }

/**
 * (sx, sz) から (gx, gz) への経路(折れ点の列 [x0, z0, x1, z1, …]。始点は含まず、最後は目的地)。
 * 見通しが通れば直線。見つからなければ null。
 */
export function findPath(m: MapData, sx: number, sz: number, gx: number, gz: number, hull: HullId, stats?: PathStats): number[] | null {
  const goal = nearestPassable(m, gx, gz, hull);
  if (!goal) return null;
  gx = goal.x; gz = goal.z;
  if (lineClear(m, sx, sz, gx, gz, hull)) return [gx, gz];
  const N = m.size;
  let s = scratch.get(N * N);
  if (!s) scratch.set(N * N, (s = new Scratch(N * N)));
  s.gen++; s.heap.length = 0; s.hf.length = 0; s.hseq.length = 0; s.seq = 0;
  // 出発点が通れない(陸に寄りすぎ)なら、近くの通れるマスから探す
  const st = passable(m, Math.floor(sz) * N + Math.floor(sx), hull) ? { x: sx, z: sz } : nearestPassable(m, sx, sz, hull, 6);
  if (!st) return null;
  const si = Math.floor(st.z) * N + Math.floor(st.x), gi = Math.floor(gz) * N + Math.floor(gx);
  const gcx = gi % N, gcz = (gi - gcx) / N;
  const H = (i: number) => { const x = i % N, z = (i - x) / N; const dx = Math.abs(x - gcx), dz = Math.abs(z - gcz); return dx + dz + (SQ2 - 2) * Math.min(dx, dz); };
  s.g[si] = 0; s.stamp[si] = s.gen; s.from[si] = -1;
  push(s, si, H(si) * HW);
  const dist = HULLS[hull].deep ? m.distShoal : m.distLand;
  let expanded = 0, found = false;
  while (s.heap.length) {
    const i = pop(s);
    if (s.closed[i] === s.gen) continue;
    s.closed[i] = s.gen;
    expanded++;
    if (i === gi) { found = true; break; }
    const x = i % N, z = (i - x) / N;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const j = nz * N + nx;
        if (s.closed[j] === s.gen || !passable(m, j, hull)) continue;
        if (dx && dz && (!passable(m, z * N + nx, hull) || !passable(m, nz * N + x, hull))) continue;
        const near = dist[j]! < NEAR_DIST ? NEAR_COST * (1 - dist[j]! / NEAR_DIST) : 0;
        const ng = s.g[i]! + (dx && dz ? SQ2 : 1) + near;
        if (s.stamp[j] === s.gen && ng >= s.g[j]!) continue;
        s.stamp[j] = s.gen; s.g[j] = ng; s.from[j] = i;
        push(s, j, ng + H(j) * HW);
      }
  }
  if (stats) stats.expanded = expanded;
  if (!found) return null;
  // マスの列 → 中心の点の列(始点 → 目的)
  const cellsRev: number[] = [];
  for (let i = gi; i !== -1; i = s.from[i]!) cellsRev.push(i);
  const pts: number[] = [];
  for (let k = cellsRev.length - 1; k >= 0; k--) { const i = cellsRev[k]!; const x = i % N; pts.push(x + 0.5, (i - x) / N + 0.5); }
  pts[pts.length - 2] = gx; pts[pts.length - 1] = gz;
  // 見通しで間引く(今の点から、見通せるいちばん遠い点へ)
  const out: number[] = [];
  let cx = sx, cz = sz, k = 0;
  const n = pts.length / 2;
  while (k < n) {
    let far = k;
    while (far + 1 < n && lineClear(m, cx, cz, pts[2 * (far + 1)]!, pts[2 * (far + 1) + 1]!, hull)) far++;
    cx = pts[2 * far]!; cz = pts[2 * far + 1]!;
    out.push(cx, cz);
    k = far + 1;
  }
  return out;
}

/**
 * 隊形の計算(画面には触らない純粋な関数。input/formation.test.ts で確かめる)。docs/r3-controls.md
 *
 * 向きの約束は sim と同じ: 向き h は (cos h, sin h) の方向。座標は sim の世界座標(0..N)。
 */
export type FormationKind = "line" | "column" | "wedge" | "ring";
export const FORMATIONS: { kind: FormationKind; name: string }[] = [
  { kind: "line", name: "横陣" },
  { kind: "column", name: "縦陣" },
  { kind: "wedge", name: "楔形" },
  { kind: "ring", name: "輪形" },
];

/** 隊形を組む艦。len は船体の長さ、r は通るのに要る半径(sim の navR) */
export interface Unit { id: number; x: number; z: number; h: number; len: number; r: number }
export interface Slot { id: number; x: number; z: number; h: number }
export interface P { x: number; z: number }

/** 横に並ぶときの最小の間隔(艦の中心どうし) */
export const abreastGap = (us: readonly Unit[]) => Math.max(...us.map((u) => 2 * u.r + 1));
/** 縦に並ぶときの最小の間隔 */
export const columnGap = (us: readonly Unit[]) => Math.max(...us.map((u) => u.len + 2.5));

function centroid(us: readonly { x: number; z: number }[]): P {
  let x = 0, z = 0;
  for (const u of us) { x += u.x; z += u.z; }
  return { x: x / us.length, z: z / us.length };
}

/** 角度を -π..π に */
export function wrap(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/**
 * 線 a→b に隊形を組む。
 * - 横陣・楔形・輪形: 線に直角で、艦隊の今いる側から見て向こう向き(線を越えて進む向き)。
 * - 縦陣: 線に沿って a→b の向き。先頭は b の側。
 * 線が短すぎるとき(タップだけ)は、艦隊の重心からその点へ向かう向きを使い、最小の間隔で並べる。
 * 艦の割り当ては、線の方向へ投影した順(交差しにくい)。輪形は近い順。
 */
export function formation(kind: FormationKind, units: readonly Unit[], a: P, b: P): Slot[] {
  const n = units.length;
  if (!n) return [];
  const c = centroid(units);
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  let dx = b.x - a.x, dz = b.z - a.z;
  let L = Math.hypot(dx, dz);
  // 前向き(線に直角、艦隊の重心から離れる側)
  let fx: number, fz: number;
  if (L < 1) {
    fx = mid.x - c.x; fz = mid.z - c.z;
    const k = Math.hypot(fx, fz);
    if (k < 1e-6) { fx = Math.cos(units[0]!.h); fz = Math.sin(units[0]!.h); } else { fx /= k; fz /= k; }
    // 線の向きは前向きの右手
    dx = -fz; dz = fx; L = 0;
  } else {
    dx /= L; dz /= L;
    fx = -dz; fz = dx;
    if ((mid.x - c.x) * fx + (mid.z - c.z) * fz < 0) { fx = -fx; fz = -fz; }
  }
  const face = Math.atan2(fz, fx);

  if (kind === "column") {
    const gap = Math.max(columnGap(units), n > 1 ? L / (n - 1) : 0);
    const head = L < 1 ? face : Math.atan2(dz, dx);
    const hx = Math.cos(head), hz = Math.sin(head);
    // 先頭(b 側)から後ろへ。線より長くなるときは中点を中心に伸ばす
    const span = gap * (n - 1);
    const order = byProjection(units, hx, hz).reverse(); // 前にいる艦ほど先頭へ
    return order.map((u, i) => ({ id: u.id, x: mid.x + hx * (span / 2 - i * gap), z: mid.z + hz * (span / 2 - i * gap), h: head }));
  }

  if (kind === "line") {
    const gap = Math.max(abreastGap(units), n > 1 ? L / (n - 1) : 0);
    const span = gap * (n - 1);
    const order = byProjection(units, dx, dz);
    return order.map((u, i) => ({ id: u.id, x: mid.x + dx * (-span / 2 + i * gap), z: mid.z + dz * (-span / 2 + i * gap), h: face }));
  }

  if (kind === "wedge") {
    // 先頭は線の中点の前。左右交互に、斜め後ろへ下がる。翼の幅が線の長さになるようにする
    const kmax = Math.ceil((n - 1) / 2);
    const minG = abreastGap(units);
    const side = Math.max(minG * 0.75, kmax ? L / (2 * kmax) : 0);
    const back = Math.max(columnGap(units) * 0.5, minG * 0.75);
    const depth = kmax * back;
    const pts: P[] = [];
    for (let i = 0; i < n; i++) {
      const k = Math.ceil(i / 2), sgn = i === 0 ? 0 : i % 2 ? -1 : 1;
      const s = sgn * k * side, f = depth / 2 - k * back; // 中点が楔の奥行きの真ん中
      pts.push({ x: mid.x + dx * s + fx * f, z: mid.z + dz * s + fz * f });
    }
    return assignByProjection(units, pts, dx, dz, face);
  }

  // 輪形: 大きい艦を中心に、残りを輪の上に。輪の大きさは線の長さ(最低でも並べられる大きさ)
  const sorted = [...units].sort((p, q) => q.len - p.len || p.id - q.id);
  const center = n >= 4 ? [sorted[0]!] : [];
  const ring = n >= 4 ? sorted.slice(1) : sorted;
  const gap = abreastGap(units);
  const minR = ring.length > 1 ? (gap * ring.length) / (2 * Math.PI) : gap;
  const R = Math.max(L / 2, minR, center.length ? gap * 1.2 : 0);
  const pts: P[] = ring.map((_, i) => {
    const a = face + (2 * Math.PI * i) / ring.length;
    return { x: mid.x + Math.cos(a) * R, z: mid.z + Math.sin(a) * R };
  });
  const out = greedy(ring, pts, face);
  for (const u of center) out.push({ id: u.id, x: mid.x, z: mid.z, h: face });
  return out;
}

function byProjection<T extends { x: number; z: number; id: number }>(us: readonly T[], dx: number, dz: number): T[] {
  return [...us].sort((p, q) => p.x * dx + p.z * dz - (q.x * dx + q.z * dz) || p.id - q.id);
}

function assignByProjection(units: readonly Unit[], pts: P[], dx: number, dz: number, h: number): Slot[] {
  const us = byProjection(units, dx, dz);
  const ps = [...pts].sort((p, q) => p.x * dx + p.z * dz - (q.x * dx + q.z * dz));
  return us.map((u, i) => ({ id: u.id, x: ps[i]!.x, z: ps[i]!.z, h }));
}

/** 近い組から順に決める(艦が少ないので総当たりで十分) */
function greedy(units: readonly Unit[], pts: P[], h: number): Slot[] {
  const pairs: { d: number; u: number; p: number }[] = [];
  units.forEach((u, i) => pts.forEach((p, j) => pairs.push({ d: (u.x - p.x) ** 2 + (u.z - p.z) ** 2, u: i, p: j })));
  pairs.sort((a, b) => a.d - b.d || a.u - b.u || a.p - b.p);
  const uu = new Set<number>(), pp = new Set<number>(), out: Slot[] = [];
  for (const q of pairs) {
    if (uu.has(q.u) || pp.has(q.p)) continue;
    uu.add(q.u); pp.add(q.p);
    out.push({ id: units[q.u]!.id, x: pts[q.p]!.x, z: pts[q.p]!.z, h });
  }
  return out;
}

/**
 * 矢印の命令: つかんだ艦 lead が tip へ、向き h で着く。ほかの選んだ艦は lead との位置関係を保ったまま、
 * 艦隊の向きの変わりぶんだけ回す。広がりすぎているときは縮める(sim の groupTargets と同じ考え)。
 */
export function arrowOrders(units: readonly Unit[], leadId: number, tip: P, h: number): Slot[] {
  const lead = units.find((u) => u.id === leadId) ?? units[0];
  if (!lead) return [];
  // 艦隊の向き = 向きの平均(円の平均)
  let sx = 0, sz = 0;
  for (const u of units) { sx += Math.cos(u.h); sz += Math.sin(u.h); }
  const mean = Math.hypot(sx, sz) > 1e-6 ? Math.atan2(sz, sx) : lead.h;
  const rot = wrap(h - mean);
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const maxSpread = 3.5 * Math.sqrt(units.length) + 2;
  let far = 0;
  for (const u of units) far = Math.max(far, Math.hypot(u.x - lead.x, u.z - lead.z));
  const k = far > maxSpread * 1.6 ? (maxSpread * 1.6) / far : 1;
  return units.map((u) => {
    const ox = (u.x - lead.x) * k, oz = (u.z - lead.z) * k;
    return { id: u.id, x: tip.x + ox * cr - oz * sr, z: tip.z + ox * sr + oz * cr, h };
  });
}

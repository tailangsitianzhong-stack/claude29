/**
 * 地形の格子(1 u = 1 マス)。0 = 海、1 = 浅瀬、2 = 陸。
 * 距離の場: 各マスの中心から、陸まで(distLand)・陸か浅瀬まで(distShoal)の距離(u)。
 * R2 の試験用の生成器。本番の生成(鉱区・母港・対称性の検証)は R5。
 */
import { dcos, dsin, dlen, TAU } from "./dmath";
import { makeRng, rnd, type Rng } from "./rng";

export const SEA = 0, SHOAL = 1, LAND = 2;

export interface MapData {
  size: number;
  cells: Uint8Array;
  distLand: Float32Array;
  distShoal: Float32Array;
  /** 母港の位置(各象限) */
  bases: { x: number; z: number }[];
}

export function cellAt(m: MapData, x: number, z: number): number {
  const cx = Math.floor(x), cz = Math.floor(z);
  if (cx < 0 || cz < 0 || cx >= m.size || cz >= m.size) return LAND;
  return m.cells[cz * m.size + cx]!;
}

/** 距離の場を、マスの中心の値から双一次で補間した値(マスの境目でも連続。外は 0) */
export function sampleDist(m: MapData, field: Float32Array, x: number, z: number): number {
  const N = m.size;
  const fx = x - 0.5, fz = z - 0.5;
  const x0 = Math.floor(fx), z0 = Math.floor(fz);
  const tx = fx - x0, tz = fz - z0;
  const g = (cx: number, cz: number) => (cx < 0 || cz < 0 || cx >= N || cz >= N ? 0 : field[cz * N + cx]!);
  const a = g(x0, z0), b = g(x0 + 1, z0), c = g(x0, z0 + 1), d = g(x0 + 1, z0 + 1);
  return a * (1 - tx) * (1 - tz) + b * tx * (1 - tz) + c * (1 - tx) * tz + d * tx * tz;
}

/** (x, z) の地点で、半径 r の艦が浮かべるか(deep = 浅瀬に入れない) */
export function clearAt(m: MapData, x: number, z: number, r: number, deep: boolean): boolean {
  const cx = Math.floor(x), cz = Math.floor(z);
  if (cx < 0 || cz < 0 || cx >= m.size || cz >= m.size) return false;
  const i = cz * m.size + cx;
  return (deep ? m.distShoal[i]! : m.distLand[i]!) >= r;
}

/** 2 パスの面取り距離変換(1 と √2)。対象のマスは 0。結果は u 単位。マップの外は対象とみなす */
function distanceField(size: number, isTarget: (i: number) => boolean): Float32Array {
  const INF = 1e9, D = Math.SQRT2;
  const d = new Float32Array(size * size);
  for (let i = 0; i < d.length; i++) d[i] = isTarget(i) ? 0 : INF;
  const at = (x: number, z: number) => (x < 0 || z < 0 || x >= size || z >= size ? 0 : d[z * size + x]!);
  for (let z = 0; z < size; z++)
    for (let x = 0; x < size; x++) {
      const i = z * size + x;
      let v = d[i]!;
      v = Math.min(v, at(x - 1, z) + 1, at(x, z - 1) + 1, at(x - 1, z - 1) + D, at(x + 1, z - 1) + D);
      d[i] = v;
    }
  for (let z = size - 1; z >= 0; z--)
    for (let x = size - 1; x >= 0; x--) {
      const i = z * size + x;
      let v = d[i]!;
      v = Math.min(v, at(x + 1, z) + 1, at(x, z + 1) + 1, at(x + 1, z + 1) + D, at(x - 1, z + 1) + D);
      d[i] = v;
    }
  // マスの中心から縁までの分(0.5)を引く: 隣が陸なら 0.5 u しか空いていない
  for (let i = 0; i < d.length; i++) d[i] = Math.max(0, d[i]! - 0.5);
  return d;
}

export function finishMap(size: number, cells: Uint8Array, bases: { x: number; z: number }[]): MapData {
  return {
    size, cells, bases,
    distLand: distanceField(size, (i) => cells[i] === LAND),
    distShoal: distanceField(size, (i) => cells[i] !== SEA),
  };
}

interface Blob { x: number; z: number; r: number; harm: { a: number; k: number; p: number }[] }

function makeBlob(rng: Rng, x: number, z: number, r: number): Blob {
  const harm = [];
  for (let k = 2; k <= 5; k++) harm.push({ a: (rnd(rng) * 0.35) / (k - 1), k, p: rnd(rng) * TAU });
  return { x, z, r, harm };
}

/** 角度でゆがんだ円。中心からの距離が半径の何倍か(1 未満なら中) */
function blobRatio(b: Blob, x: number, z: number): number {
  const dx = x - b.x, dz = z - b.z;
  const d = dlen(dx, dz);
  if (d < 1e-9) return 0;

  const c = dx / d, s = dz / d;
  // 角度 θ を求めずに、cos kθ・sin kθ を単位ベクトルの掛け算で作り、cos(kθ + p) を足す
  let ck = 1, sk = 0, wob = 1;
  for (let k = 1; k <= 5; k++) {
    const nc = ck * c - sk * s, ns = sk * c + ck * s;
    ck = nc; sk = ns;
    for (const h of b.harm) if (h.k === k) wob += h.a * (ck * dcos(h.p) - sk * dsin(h.p));
  }
  return d / (b.r * wob);
}

/**
 * 試験用マップ: 一辺 size、4 回の回転対称。各象限の角寄りに母港の安全域を空け、島の塊をいくつか置く。
 * 浅瀬は島のまわりに 1〜2 マス。閉じた水域は陸で埋める。
 */
export function generateTestMap(seed: number, size = 256): MapData {
  const rng = makeRng(seed);
  const half = size / 2;
  const base = { x: size * 0.14, z: size * 0.14 };
  for (let attempt = 0; attempt < 50; attempt++) {
    const blobs: Blob[] = [];
    const n = 7 + Math.floor(rnd(rng) * 4);
    while (blobs.length < n) {
      const x = 4 + rnd(rng) * (half - 4), z = 4 + rnd(rng) * (half - 4);
      const r = 3 + rnd(rng) * (blobs.length < 2 ? 14 : 8);
      if (dlen(x - base.x, z - base.z) < r + 22) continue;
      blobs.push(makeBlob(rng, x, z, r));
    }
    // 中央の島(大鉱脈の予定地の近く)。中心からずらして 4 つに見えるように
    const center = makeBlob(rng, half - 9, half - 9, 4 + rnd(rng) * 3);
    blobs.push(center);
    const q0 = new Float32Array(half * half);
    for (let z = 0; z < half; z++)
      for (let x = 0; x < half; x++) {
        let m = 9;
        for (const b of blobs) m = Math.min(m, blobRatio(b, x + 0.5, z + 0.5));
        q0[z * half + x] = m;
      }
    const cells = new Uint8Array(size * size);
    for (let z = 0; z < size; z++)
      for (let x = 0; x < size; x++) {
        // 象限 0 へ回して戻す: R(x, z) = (size-1-z, x)
        let ax = x, az = z;
        for (let r = 0; r < 4 && (ax >= half || az >= half); r++) { const t = ax; ax = az; az = size - 1 - t; }
        const m = q0[az * half + ax]!;
        cells[z * size + x] = m < 1 ? LAND : m < 1.18 ? SHOAL : SEA;
      }
    // 母港から深い艦が行ける海だけを残す(閉じた水域を埋める)
    const reach = new Uint8Array(size * size);
    const start = Math.floor(base.z) * size + Math.floor(base.x);
    const stack = [start];
    reach[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % size, z = (i - x) / size;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        const j = nz * size + nx;
        if (!reach[j] && cells[j] !== LAND) { reach[j] = 1; stack.push(j); }
      }
    }
    let water = 0, reached = 0;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] !== LAND) { water++; if (reach[i]) reached++; else cells[i] = LAND; }
    }
    const bases = [0, 1, 2, 3].map((r) => {
      let x = base.x, z = base.z;
      for (let k = 0; k < r; k++) { const t = x; x = size - z; z = t; }
      return { x, z };
    });
    // ほとんどの海がつながっていなければ作り直す(乱数の続きで。決定論のまま)
    if (reached / water > 0.97) return finishMap(size, cells, bases);
  }
  throw new Error("map generation failed");
}


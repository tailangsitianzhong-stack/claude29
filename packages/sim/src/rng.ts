/** 決定論の乱数(mulberry32)。状態は 32 bit 整数 1 つなので、state に保存できる。 */
export interface Rng { s: number }

export function makeRng(seed: number): Rng {
  return { s: (seed >>> 0) ^ 0x9e3779b9 };
}

/** [0, 1) */
export function rnd(r: Rng): number {
  r.s = (r.s + 0x6d2b79f5) | 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** [lo, hi] の整数 */
export function rndInt(r: Rng, lo: number, hi: number): number {
  return lo + Math.floor(rnd(r) * (hi - lo + 1));
}

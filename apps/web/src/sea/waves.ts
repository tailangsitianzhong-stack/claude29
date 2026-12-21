/**
 * 波の定義(ゲルストナー波 4 本)。GPU(water.ts のシェーダ)と CPU(艦の揺れ)で同じ式を使う。
 * 海況 0〜8 と風向から、波ごとの向き・波数・角速度・振幅を決める。振幅は波長に比例(傾きを一定に)。
 * docs/r1-sea.md
 */
export interface Wave { dx: number; dz: number; k: number; w: number; a: number }

const LENGTHS = [26, 15, 9, 5.5];
const DIR_OFFSET = [0, 0.38, -0.55, 0.95];
/** 重力(世界の単位 u に合わせた値。波の進む速さの見た目用) */
const G = 2.2;
/** 海況 8 のときの傾き(振幅 × 波数)。波 1 本あたり */
const STEEP_MAX = 0.15;

/** 海況 → 振幅の係数(0 でも少しは揺れる) */
export function ampK(sea: number): number {
  return 0.05 + 0.95 * Math.pow(Math.min(8, Math.max(0, sea)) / 8, 1.3);
}

export function buildWaves(sea: number, windAngle: number, out: Wave[] = []): Wave[] {
  const k0 = ampK(sea);
  for (let i = 0; i < 4; i++) {
    const L = LENGTHS[i]! * (1 + sea * 0.04);
    const k = (2 * Math.PI) / L;
    const ang = windAngle + DIR_OFFSET[i]!;
    const wv = (out[i] ??= { dx: 0, dz: 0, k: 0, w: 0, a: 0 });
    wv.dx = Math.cos(ang); wv.dz = Math.sin(ang); wv.k = k; wv.w = Math.sqrt(G * k);
    wv.a = (STEEP_MAX * k0) / k;
  }
  return out;
}

/** 水平のずれも含めた波面の高さ。(x, z) の真下の水面。水平のずれは 2 回の反復で逆算する */
export function waveHeight(waves: readonly Wave[], x: number, z: number, t: number): number {
  let px = x, pz = z;
  for (let it = 0; it < 2; it++) {
    let ox = 0, oz = 0;
    for (const v of waves) {
      const c = Math.cos(v.k * (v.dx * px + v.dz * pz) - v.w * t) * v.a;
      ox += v.dx * c; oz += v.dz * c;
    }
    px = x - ox; pz = z - oz;
  }
  let h = 0;
  for (const v of waves) h += Math.sin(v.k * (v.dx * px + v.dz * pz) - v.w * t) * v.a;
  return h;
}

/** 艦の姿勢: 位置の高さ、船首方向(yaw)に対するピッチとロール */
export function waveTilt(waves: readonly Wave[], x: number, z: number, yaw: number, len: number, beam: number, t: number) {
  const fx = Math.cos(yaw), fz = Math.sin(yaw);
  const hb = waveHeight(waves, x + fx * len / 2, z + fz * len / 2, t);
  const hs = waveHeight(waves, x - fx * len / 2, z - fz * len / 2, t);
  const hp = waveHeight(waves, x - fz * beam / 2, z + fx * beam / 2, t);
  const hq = waveHeight(waves, x + fz * beam / 2, z - fx * beam / 2, t);
  return { y: (hb + hs + hp + hq) / 4, pitch: Math.atan2(hb - hs, len), roll: Math.atan2(hp - hq, beam) };
}

export const SEA_NAMES = ["凪", "さざ波", "穏やか", "やや波", "波", "やや荒れ", "荒れ", "大荒れ", "嵐"];

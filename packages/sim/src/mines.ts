/**
 * 鉱区の配置(R5)。母港 0 の側で候補を探し、残りは 90° 回転で写す(対称)。中央に大鉱脈を 1 つ。
 * 決定論: 探す順番は固定。母港から深い艦(巡洋艦)が行けることを経路探索で確かめる。
 */
import { sampleDist, type MapData } from "./map";
import { dlen, dcos, dsin, datan2 } from "./dmath";
import { findPath } from "./path";
import type { Mine } from "./economy";

export type MineKind = "gold" | "iron" | "both";
interface Tpl { kind: MineKind; r: number; stock: number; d: number; a: number }

/** 母港 → 中央 の向きを基準にした (距離 u, 角度 rad) */
const TEMPLATES: Tpl[] = [
  { kind: "gold", r: 5, stock: 3000, d: 24, a: 0.95 },
  { kind: "iron", r: 5, stock: 3000, d: 24, a: -0.95 },
  { kind: "gold", r: 9, stock: 8000, d: 62, a: 0.5 },
  { kind: "iron", r: 9, stock: 8000, d: 62, a: -0.5 },
];

export function placeMines(m: MapData): Mine[] {
  const N = m.size, half = N / 2;
  const b = m.bases[0]!;
  const toC = datan2(half - b.z, half - b.x);
  const picked: Mine[] = [];
  const ok = (x: number, z: number, r: number, minLand: number): boolean => {
    if (x < 3 || z < 3 || x > N - 3 || z > N - 3) return false;
    if (sampleDist(m, m.distLand, x, z) < minLand) return false;
    for (const o of picked) if (dlen(o.x - x, o.z - z) < o.r + r + 3) return false;
    if (dlen(b.x - x, b.z - z) < 14) return false;
    return !!findPath(m, b.x, b.z, x, z, "cruiser");
  };
  const search = (ix: number, iz: number, r: number, minLand: number, maxOff: number): { x: number; z: number } | null => {
    for (let off = 0; off <= maxOff; off += 2)
      for (let k = 0; k < (off === 0 ? 1 : 12); k++) {
        const ang = (k / 12) * 6.283185307179586;
        const x = ix + dcos(ang) * off, z = iz + dsin(ang) * off;
        if (ok(x, z, r, minLand)) return { x, z };
      }
    return null;
  };
  // 中央の大鉱脈を先に(取りにくい場所なので優先)
  const vein = search(half, half, 14, 3, 40);
  const at0: Mine[] = [];
  for (const t of TEMPLATES) {
    const p = search(b.x + dcos(toC + t.a) * t.d, b.z + dsin(toC + t.a) * t.d, t.r, t.r * 0.55, 18);
    if (!p) continue;
    const mine: Mine = { id: 0, kind: t.kind, x: p.x, z: p.z, r: t.r, stock: t.stock, max: t.stock, portOwner: -1, level: 0, hp: 0 };
    picked.push(mine); at0.push(mine);
  }
  const out: Mine[] = [];
  if (vein) out.push({ id: 0, kind: "both", x: vein.x, z: vein.z, r: 14, stock: 20000, max: 20000, portOwner: -1, level: 0, hp: 0 });
  for (let p = 0; p < 4; p++)
    for (const t of at0) {
      let x = t.x, z = t.z;
      for (let k = 0; k < p; k++) { const tt = x; x = N - z; z = tt; }
      out.push({ ...t, x, z });
    }
  out.forEach((mn, i) => (mn.id = i));
  return out;
}

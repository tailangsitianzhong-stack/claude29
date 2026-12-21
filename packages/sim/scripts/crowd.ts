/**
 * 密集の試験: 4 人 × 75 隻を、岸に近い同じ点へ向かわせ続け、船体のどこかが陸に入った(艦,刻み)を数える。
 * 使い方: npx vite-node scripts/crowd.ts [seed] [秒]
 */
import { HULL_IDS, HULLS } from "../src/classes";
import { LAND, clearAt } from "../src/map";
import { addShip, createWorld, hullViolation, step, TICK_HZ, type Command } from "../src/world";

const seed = Number(process.argv[2] ?? 1), secs = Number(process.argv[3] ?? 180);
const w = createWorld(seed);
const m = w.map;
w.map.bases.forEach((b, p) => {
  for (let i = 0; i < 75; i++) {
    const a = (i / 75) * 6.283, rr = 4 + (i % 15) * 1.6;
    addShip(w, p, HULL_IDS[i % 4]!, b.x + Math.cos(a) * rr * 0.9 + 8, b.z + Math.sin(a) * rr * 0.9 + 8, a);
  }
});
w.state.ships = w.state.ships.filter((s) => clearAt(m, s.x, s.z, HULLS[s.hull].beam * 0.5, HULLS[s.hull].deep));
// 目的地: 陸のすぐそば(陸マスの隣の海)を 6 か所選ぶ
const spots: { x: number; z: number }[] = [];
for (let z = 20; z < m.size / 2 && spots.length < 6; z += 11)
  for (let x = 20; x < m.size / 2 && spots.length < 6; x++) {
    if (m.cells[z * m.size + x] === LAND) { spots.push({ x: x - 0.5, z: z + 0.5 }); break; }
  }
let viol = 0, worst = 0, inLand = 0, outside = 0, margin = 0, firstOut = -1;
for (let t = 0; t < secs * TICK_HZ; t++) {
  const cmds: Command[] = [];
  if (t % (20 * TICK_HZ) === 0) {
    const sp = spots[(t / (20 * TICK_HZ)) % spots.length]!;
    for (let p = 0; p < 4; p++) cmds.push({ t: "move", player: p, ids: w.state.ships.filter((s) => s.owner === p).map((s) => s.id), x: sp.x, z: sp.z });
  }
  step(w, cmds);
  for (const s of w.state.ships) {
    const v = hullViolation(m, s);
    if (v > 0) { viol++; worst = Math.max(worst, v); if (v >= 1) { outside++; if (firstOut < 0) { firstOut = t; console.log('out', t, s.id, s.hull, s.x.toFixed(1), s.z.toFixed(1), s.h.toFixed(2), s.v.toFixed(2)); } } else { margin++; if (margin < 4) console.log('margin', t, s.id, s.hull, s.x.toFixed(2), s.z.toFixed(2), s.h.toFixed(2), s.v.toFixed(2), v.toFixed(2)); } }
    if (m.cells[Math.floor(s.z) * m.size + Math.floor(s.x)] === LAND) { inLand++; if (inLand < 4) console.log('land', t, s.id, s.hull, s.x.toFixed(2), s.z.toFixed(2), s.v.toFixed(2), !!s.goal); }
  }
}
console.log(JSON.stringify({ seed, ships: w.state.ships.length, spots: spots.length, shipTicksOnLand: viol, outsideMap: outside, marginOnly: margin, centerOnLand: inLand, worstDepth: +worst.toFixed(2) }));

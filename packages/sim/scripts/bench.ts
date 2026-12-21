/**
 * 重さと詰まりの計測: 4 人 × 75 隻 = 300 隻に、数秒ごとにまとめて移動命令を出し続ける。
 * 使い方: npx vite-node scripts/bench.ts [隻数/人] [秒] [seed]
 */
import { HULL_IDS, HULLS } from "../src/classes";
import { clearAt } from "../src/map";
import { makeRng, rnd } from "../src/rng";
import { addShip, createWorld, step, TICK_HZ, type Command } from "../src/world";

const per = Number(process.argv[2] ?? 75), secs = Number(process.argv[3] ?? 180), seed = Number(process.argv[4] ?? 1);
const t0 = performance.now();
const w = createWorld(seed);
const tMap = performance.now() - t0;
const r = makeRng(seed);
w.map.bases.forEach((b, p) => {
  for (let i = 0; i < per; i++) {
    const hull = HULL_IDS[i % 4]!;
    const a = (i / per) * 6.283, rr = 4 + (i % 15) * 1.6;
    addShip(w, p, hull, b.x + Math.cos(a) * rr * 0.9 + 8, b.z + Math.sin(a) * rr * 0.9 + 8, a);
  }
});
w.state.ships = w.state.ships.filter((s) => clearAt(w.map, s.x, s.z, HULLS[s.hull].beam * 0.5, HULLS[s.hull].deep));
const orderedAt = new Map<number, number>();
const times: number[] = [];
let late = 0, gaveUp = 0;
for (let t = 0; t < secs * TICK_HZ; t++) {
  const cmds: Command[] = [];
  if (t % (4 * TICK_HZ) === 0) {
    const p = (t / (4 * TICK_HZ)) % 4;
    const mine = w.state.ships.filter((s) => s.owner === p);
    // 半分ずつ 2 つの群れにして、別々の場所へ
    for (let g = 0; g < 2; g++) {
      const ids = mine.filter((_, i) => i % 2 === g).map((s) => s.id);
      cmds.push({ t: "move", player: p, ids, x: 16 + rnd(r) * 224, z: 16 + rnd(r) * 224, h: g ? rnd(r) * 6.28 : null });
      for (const id of ids) orderedAt.set(id, t);
    }
  }
  const a = performance.now();
  step(w, cmds);
  times.push(performance.now() - a);
  for (const s of w.state.ships) {
    if (s.goal && t - (orderedAt.get(s.id) ?? t) > 90 * TICK_HZ) { late++; orderedAt.set(s.id, t); }
    if (s.goal && s.stuck >= 3) gaveUp++;
  }
}
times.sort((a, b) => a - b);
const avg = times.reduce((a, b) => a + b, 0) / times.length;
let overlap = 0;
const ships = w.state.ships;
for (let i = 0; i < ships.length; i++) for (let j = i + 1; j < ships.length; j++) {
  const a = ships[i]!, b = ships[j]!;
  if (Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2) < (HULLS[a.hull].len + HULLS[b.hull].len) * 0.42 * 0.5) overlap++;
}
console.log(JSON.stringify({ ships: ships.length, mapMs: +tMap.toFixed(1), tickAvgMs: +avg.toFixed(2), p50: +times[Math.floor(times.length * 0.5)]!.toFixed(2), p99: +times[Math.floor(times.length * 0.99)]!.toFixed(2), max: +times[times.length - 1]!.toFixed(2), late90s: late, gaveUpTicks: gaveUp, deepOverlaps: overlap }));

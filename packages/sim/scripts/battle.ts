/** 大乱戦の重さ: 2 陣営 150 隻ずつが射程内で撃ち合う(1 刻みの時間を見る) */
import { HULL_IDS } from "../src/classes";
import { addShip, createWorld, step } from "../src/world";
const w = createWorld(1);
const b = w.map.bases[0]!;
for (let i = 0; i < 300; i++) {
  const p = i % 2, hull = HULL_IDS[(i >> 1) % 4]!;
  addShip(w, p, hull, b.x + 6 + (p ? 24 : 0) + ((i >> 1) % 10) * 0.5, b.z + 6 + Math.floor(i / 20) * 1.6, p ? Math.PI : 0);
}
const t: number[] = [];
let shellsMax = 0;
for (let i = 0; i < 300; i++) { const a = performance.now(); step(w); t.push(performance.now() - a); shellsMax = Math.max(shellsMax, w.state.shells.length); }
t.sort((x, y) => x - y);
console.log(JSON.stringify({ left: w.state.ships.length, avg: +(t.reduce((x, y) => x + y) / t.length).toFixed(2), p99: +t[Math.floor(t.length * 0.99)]!.toFixed(2), max: +t[t.length - 1]!.toFixed(1), shellsMax }));

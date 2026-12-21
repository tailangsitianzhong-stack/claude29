/** AI の経済の確認: 4 勢力すべてを AI にして 6 分進め、港・艦・資源を見る(戦闘なし相当: 近づかない) */
import { createWorld, step, addShip, HULLS, clearAt, type Command } from "../src/index";
import { aiEconomy } from "../../../apps/web/src/ai";
const w = createWorld(Number(process.argv[2] ?? 1));
const N = w.map.size, H = N / 2;
w.map.bases.forEach((b, p) => {
  const toC = Math.atan2(H - b.z, H - b.x);
  for (const hull of ["patrol", "destroyer", "cruiser", "battleship"] as const) addShip(w, p, hull, b.x + Math.cos(toC) * 8 + (hull.length % 5) * 2, b.z + Math.sin(toC) * 8 - 3, toC);
  for (let k = 0; k < 2; k++) for (let r = 3; r < 12; r += 1.5) {
    const x = b.x + Math.cos(toC + (k ? 0.8 : -0.8)) * r, z = b.z + Math.sin(toC + (k ? 0.8 : -0.8)) * r;
    if (clearAt(w.map, x, z, HULLS.miner.navR, false)) { addShip(w, p, "miner", x, z, toC); break; }
  }
});
const pend: Command[] = [];
for (let t = 0; t <= 360 * 10; t++) {
  if (t % 30 === 0) aiEconomy(w, pend, [0, 1, 2, 3]);
  step(w, pend.splice(0));
  if (t % 600 === 0) console.log(`${t / 10}s`, w.state.players.map((p, i) => `P${i} 金${p.gold | 0} 鉄${p.iron | 0} 艦${w.state.ships.filter((s) => s.owner === i).length} 港${w.state.mines.filter((m) => m.portOwner === i).length}`).join(" | "));
}

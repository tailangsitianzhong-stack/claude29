/**
 * 経済(R5): 資源(金・鉄)、造船、艦隊の上限、鉱区の港と採掘。決定論(docs/r5-economy.md)。
 * 案 A: 採掘艦が港のある鉱区に着いて止まっているあいだ、1 隻につき毎秒の収入が入る(運搬はしない)。
 */
import { COST, ECON, HULLS, type HullId } from "./classes";
import { dcos, dlen, dsin, datan2 } from "./dmath";
import { clearAt } from "./map";
import type { MineKind } from "./mines";
import { TICK_HZ, addShip, type World } from "./world";

export interface Mine {
  id: number;
  kind: MineKind;
  x: number; z: number; r: number;
  stock: number; max: number;
  /** 港: 持ち主(-1 = なし)、Lv(0 = なし)、体力 */
  portOwner: number; level: number; hp: number;
}
export interface PlayerEcon {
  gold: number; iron: number;
  /** 造船の待ち行列(先頭から順に造る)。left = 残りの刻み */
  queue: { hull: HullId; left: number }[];
}

/** 港を狙う命令の目標番号 */
export const portTargetId = (mine: number) => -(100 + mine);
export const isPortTarget = (t: number) => t <= -100;

export function newPlayers(n: number): PlayerEcon[] {
  return Array.from({ length: n }, () => ({ gold: ECON.startGold, iron: ECON.startIron, queue: [] }));
}

export function popUsed(w: World, owner: number): number {
  let n = 0;
  for (const s of w.state.ships) if (s.owner === owner) n += COST[s.hull].pop;
  for (const q of w.state.players[owner]?.queue ?? []) n += COST[q.hull].pop;
  return n;
}
export function portCount(w: World, owner: number): number {
  let n = 0;
  for (const m of w.state.mines) if (m.portOwner === owner) n++;
  return n;
}
export function popCap(w: World, owner: number): number {
  return Math.min(ECON.popMax, ECON.popBase + ECON.popPerPort * portCount(w, owner));
}
export const canAfford = (p: PlayerEcon, c: { gold: number; iron: number }) => p.gold >= c.gold && p.iron >= c.iron;

/** 鉱区の中にいる、持ち主の艦(止まっているか、ゆっくり動いている) */
export function shipsInMine(w: World, m: Mine, owner: number, onlyHull?: HullId): number {
  let n = 0;
  for (const s of w.state.ships) {
    if (s.owner !== owner || (onlyHull && s.hull !== onlyHull)) continue;
    if (dlen(s.x - m.x, s.z - m.z) < m.r) n++;
  }
  return n;
}

export function buildCmd(w: World, player: number, hull: HullId): boolean {
  const p = w.state.players[player];
  const base = w.state.bases[player];
  if (!p || !base?.alive || !COST[hull] || p.queue.length >= ECON.queueMax) return false;
  const c = COST[hull];
  if (!canAfford(p, c) || popUsed(w, player) + c.pop > popCap(w, player)) return false;
  p.gold -= c.gold; p.iron -= c.iron;
  p.queue.push({ hull, left: Math.round(c.time * TICK_HZ) });
  return true;
}

/** 最後に入れたものを取り消して、費用を返す */
export function cancelBuildCmd(w: World, player: number): void {
  const p = w.state.players[player];
  const q = p?.queue.pop();
  if (!p || !q) return;
  p.gold += COST[q.hull].gold; p.iron += COST[q.hull].iron;
}

export function buildPortCmd(w: World, player: number, mineId: number): boolean {
  const m = w.state.mines[mineId], p = w.state.players[player];
  if (!m || !p || m.portOwner >= 0 || !canAfford(p, ECON.portCost)) return false;
  if (!w.state.bases[player]?.alive || shipsInMine(w, m, player) === 0) return false;
  p.gold -= ECON.portCost.gold; p.iron -= ECON.portCost.iron;
  m.portOwner = player; m.level = 1; m.hp = ECON.portHp;
  w.events.push({ k: "portBuilt", mine: m.id, owner: player });
  return true;
}

export function upgradePortCmd(w: World, player: number, mineId: number): boolean {
  const m = w.state.mines[mineId], p = w.state.players[player];
  if (!m || !p || m.portOwner !== player || m.level >= 3) return false;
  const c = ECON.upgradeCost[m.level];
  if (!c || !canAfford(p, c) || shipsInMine(w, m, player) === 0) return false;
  p.gold -= c.gold; p.iron -= c.iron;
  m.level++; m.hp = Math.min(ECON.portHp * (1 + 0.4 * (m.level - 1)), m.hp + ECON.portHp * 0.4);
  return true;
}

/** 港の受け入れ数(停泊枠)と、いま採掘している採掘艦の数 */
export function berthsUsed(w: World, m: Mine): number {
  if (m.portOwner < 0) return 0;
  return Math.min(ECON.berths[m.level]!, shipsInMine(w, m, m.portOwner, "miner"));
}

/** 母港のそばの、艦を出せる海(母港から中央へ向かう側を優先) */
function spawnSpot(w: World, owner: number, hull: HullId): { x: number; z: number; h: number } | null {
  const b = w.state.bases[owner]!, half = w.map.size / 2;
  const toC = datan2(half - b.z, half - b.x);
  const hd = HULLS[hull];
  for (let r = 6; r <= 16; r += 2.5)
    for (let k = 0; k < 9; k++) {
      const a = toC + (k % 2 ? 1 : -1) * Math.floor((k + 1) / 2) * 0.35;
      const x = b.x + dcos(a) * r, z = b.z + dsin(a) * r;
      if (!clearAt(w.map, x, z, hd.navR + 0.3, hd.deep)) continue;
      let free = true;
      for (const s of w.state.ships) if (dlen(s.x - x, s.z - z) < hd.len * 0.5 + HULLS[s.hull].len * 0.5) { free = false; break; }
      if (free) return { x, z, h: toC };
    }
  return null;
}

/** 1 刻み: 造船(先頭だけ進む)、1 秒ごとの収入 */
export function economyStep(w: World): void {
  const st = w.state;
  st.players.forEach((p, owner) => {
    const q = p.queue[0];
    if (!q || !st.bases[owner]!.alive) return;
    if (q.left > 0) { q.left--; return; }
    const spot = spawnSpot(w, owner, q.hull);
    if (!spot) return; // 出す場所が空くまで待つ
    const s = addShip(w, owner, q.hull, spot.x, spot.z, spot.h);
    p.queue.shift();
    w.events.push({ k: "built", id: s.id, owner, x: s.x, z: s.z });
  });
  if (st.tick % TICK_HZ !== 0) return;
  // 収入(1 秒に 1 度)
  st.players.forEach((p, owner) => {
    if (st.bases[owner]!.alive) { p.gold += ECON.baseIncome; p.iron += ECON.baseIncome; }
  });
  for (const m of st.mines) {
    if (m.portOwner < 0 || m.stock <= 0) continue;
    const n = berthsUsed(w, m);
    if (!n) continue;
    const p = st.players[m.portOwner]!;
    const amt = Math.min(m.stock, n * ECON.rate[m.level]!);
    m.stock -= amt;
    if (m.kind === "gold") p.gold += amt;
    else if (m.kind === "iron") p.iron += amt;
    else { p.gold += amt / 2; p.iron += amt / 2; }
  }
}

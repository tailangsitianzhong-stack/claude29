import { COST, ECON, canAfford, dlen, shipsInMine, berthsUsed, type Command, type HullId, type World } from "@fleet/sim";

/**
 * 相手(仮の AI)の経済(R5)。3 秒ごとに呼ぶ。
 * - 採掘艦を、港のない(または空きのある自分の)鉱区へ送る。着いたら港を建て、お金があれば強化する。
 * - 母港で艦を造る: 採掘艦を港の数に合わせて確保し、あとは駆逐艦・巡洋艦・哨戒艇・戦艦を順に。
 */
export function aiEconomy(w: World, out: Command[], players: number[]): void {
  const st = w.state;
  const claimed = new Set<number>();
  for (const p of players) {
    const ps = st.players[p]!;
    if (!st.bases[p]!.alive) continue;
    // 港を建てる・強化する
    for (const m of st.mines) {
      if (m.portOwner === -1 && m.stock > 0 && canAfford(ps, ECON.portCost) && shipsInMine(w, m, p) > 0) {
        out.push({ t: "buildPort", player: p, mine: m.id });
        claimed.add(m.id);
        break;
      }
      if (m.portOwner === p && m.level < 3) {
        const c = ECON.upgradeCost[m.level];
        if (c && ps.gold >= c.gold + 60 && ps.iron >= c.iron + 60 && shipsInMine(w, m, p) > 0) { out.push({ t: "upgradePort", player: p, mine: m.id }); break; }
      }
    }
    // 採掘艦を鉱区へ
    const own = st.ships.filter((s) => s.owner === p);
    const base = st.bases[p]!;
    for (const s of own) {
      if (s.hull !== "miner" || s.goal) continue;
      const here = st.mines.find((m) => dlen(m.x - s.x, m.z - s.z) < m.r);
      if (here && (here.portOwner === -1 || (here.portOwner === p && berthsUsed(w, here) <= ECON.berths[here.level]!))) {
        // すでにここで掘っている(または港を建てる)
        if (here.portOwner === p && berthsUsed(w, here) < ECON.berths[here.level]!) continue;
        if (here.portOwner === -1) continue;
      }
      let best = -1, bd = 1e9;
      for (const m of st.mines) {
        if (m.stock <= 0 || claimed.has(m.id)) continue;
        if (m.portOwner >= 0 && m.portOwner !== p) continue;
        if (m.portOwner === p && own.filter((o) => o.hull === "miner" && dlen(o.x - m.x, o.z - m.z) < m.r).length >= ECON.berths[m.level]!) continue;
        // 余っているほうの資源の鉱区は後回し
        const pen = (m.kind === "gold" && ps.gold > ps.iron * 1.0) || (m.kind === "iron" && ps.iron > ps.gold * 1.0) ? 90 : 0;
        const d = dlen(m.x - base.x, m.z - base.z) + (m.kind === "both" ? 60 : 0) + pen;
        if (d < bd) { bd = d; best = m.id; }
      }
      if (best >= 0) {
        const m = st.mines[best]!;
        out.push({ t: "move", player: p, ids: [s.id], x: m.x + (s.id % 3 - 1) * 1.5, z: m.z + ((s.id >> 2) % 3 - 1) * 1.5, h: null });
        claimed.add(best);
      }
    }
    // 艦を造る
    if (ps.queue.length < 2) {
      const miners = own.filter((s) => s.hull === "miner").length + ps.queue.filter((q) => q.hull === "miner").length;
      const ports = st.mines.filter((m) => m.portOwner === p).length;
      const order: HullId[] = ["destroyer", "cruiser", "patrol", "battleship", "cruiser"];
      const want: HullId = miners < Math.min(2 + ports, 6) && miners < 2 * ports + 2 ? "miner" : order[(own.length + ps.queue.length) % order.length]!;
      // 欲しいものが買えなければ、順番の次に買えるもの(止まらないように)
      const cand: HullId[] = want === "miner" ? ["miner", ...order] : [want, ...order];
      // 港が少ないうちは、港の費用を取っておく(港が収入のもと)
      const res = ports < 3 ? ECON.portCost : { gold: 0, iron: 0 };
      const pick = cand.find((h) => canAfford(ps, { gold: COST[h].gold + res.gold, iron: COST[h].iron + res.iron }));
      if (pick) out.push({ t: "build", player: p, hull: pick });
    }
  }
}

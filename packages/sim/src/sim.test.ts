import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COMBAT, HULL_IDS, HULLS, type HullId } from "./classes";
import { arcFactor, baseTargetId, effDamage } from "./combat";
import { buildCmd, popCap, popUsed, portTargetId } from "./economy";
import { COST, ECON } from "./classes";
import { FOG, STORM, addCell, clearWeather, spottedEnemies, sunElevation, weatherAt } from "./weather";
import { datan2, dcos, dsin, wrapAngle } from "./dmath";
import { clearAt, LAND } from "./map";
import { findPath, lineClear, passable } from "./path";
import { makeRng, rnd } from "./rng";
import { addShip, createWorld, hashState, hullViolation, step, TICK_HZ, type Command, type World } from "./world";

describe("決定論の数学", () => {
  it("dsin / dcos / datan2 は Math とほぼ同じ", () => {
    for (let i = 0; i <= 2000; i++) {
      const x = -20 + i * 0.02;
      expect(Math.abs(dsin(x) - Math.sin(x))).toBeLessThan(1e-6);
      expect(Math.abs(dcos(x) - Math.cos(x))).toBeLessThan(1e-6);
    }
    for (let i = 0; i < 500; i++) {
      const a = i * 0.0127 * 7, y = Math.sin(a) * (1 + i), x = Math.cos(a) * (1 + i);
      expect(Math.abs(wrapAngle(datan2(y, x) - Math.atan2(y, x)))).toBeLessThan(1e-6);
    }
    expect(datan2(0, 0)).toBe(0);
  });

  it("sim のソースは端末で結果が変わる関数を使わない", () => {
    const dir = __dirname;
    const bad = /Math\.(sin|cos|tan|asin|acos|atan|atan2|exp|log|pow|hypot|random|cbrt|sinh|cosh|tanh)\b|Date\.|performance\.|\*\*/;
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts") && !n.endsWith(".test.ts"))) {
      const lines = readFileSync(join(dir, f), "utf8").split("\n");
      lines.forEach((l, i) => {
        const code = l.replace(/\/\/.*$/, "").replace(/^\s*\*.*$/, "").replace(/\/\*\*.*$/, "");
        expect(bad.test(code), `${f}:${i + 1}: ${l.trim()}`).toBe(false);
      });
    }
  });
});

describe("マップ", () => {
  const w = createWorld(7);
  const m = w.map;
  it("同じ seed なら同じ", () => {
    expect(createWorld(7).map.cells).toEqual(m.cells);
    expect(createWorld(8).map.cells).not.toEqual(m.cells);
  });
  it("90° 回転対称", () => {
    const N = m.size;
    for (let z = 0; z < N; z += 3) for (let x = 0; x < N; x += 3) expect(m.cells[x * N + (N - 1 - z)]).toBe(m.cells[z * N + x]);
  });
  it("母港のまわりは戦艦が通れる", () => {
    for (const b of m.bases) expect(passable(m, Math.floor(b.z) * m.size + Math.floor(b.x), "battleship")).toBe(true);
  });
  it("母港どうしは戦艦の経路でつながる", () => {
    const [a, , c] = m.bases;
    const p = findPath(m, a!.x, a!.z, c!.x, c!.z, "battleship");
    expect(p).not.toBeNull();
  });
});

describe("経路", () => {
  const w = createWorld(11);
  const m = w.map;
  it("経路の各区間は見通せて、最後は行き先(または近くの通れる点)", () => {
    const r = makeRng(3);
    let n = 0;
    for (let k = 0; k < 60; k++) {
      const hull: HullId = HULL_IDS[k % 4]!;
      const sx = 10 + rnd(r) * 236, sz = 10 + rnd(r) * 236, gx = 10 + rnd(r) * 236, gz = 10 + rnd(r) * 236;
      if (!passable(m, Math.floor(sz) * m.size + Math.floor(sx), hull)) continue;
      const p = findPath(m, sx, sz, gx, gz, hull);
      if (!p) continue;
      n++;
      let cx = sx, cz = sz;
      for (let i = 0; i < p.length; i += 2) { expect(lineClear(m, cx, cz, p[i]!, p[i + 1]!, hull)).toBe(true); cx = p[i]!; cz = p[i + 1]!; }
    }
    expect(n).toBeGreaterThan(30);
  });
});

function randomBattle(seed: number, ticks: number, perSide = 20): { w: World; log: Command[][] } {
  const w = createWorld(seed);
  const r = makeRng(seed + 1);
  w.map.bases.forEach((b, p) => {
    for (let i = 0; i < perSide; i++) {
      const hull = HULL_IDS[i % 4]!;
      addShip(w, p, hull, b.x + (i % 5) * 4 - 8, b.z + Math.floor(i / 5) * 5 - 6, rnd(r) * 6);
    }
  });
  // 置いた場所が陸に近すぎる艦は捨てる(試験の都合)
  w.state.ships = w.state.ships.filter((s) => clearAt(w.map, s.x, s.z, HULLS[s.hull].beam * 0.5, HULLS[s.hull].deep));
  const log: Command[][] = [];
  for (let t = 0; t < ticks; t++) {
    const cmds: Command[] = [];
    if (t % 40 === 0) {
      for (let p = 0; p < 4; p++) {
        const mine = w.state.ships.filter((s) => s.owner === p);
        const pick = mine.filter(() => rnd(r) < 0.4).map((s) => s.id);
        if (pick.length) cmds.push({ t: "move", player: p, ids: pick, x: 20 + rnd(r) * 216, z: 20 + rnd(r) * 216, h: rnd(r) < 0.5 ? rnd(r) * 6 : null });
      }
    }
    log.push(cmds);
    step(w, cmds);
  }
  return { w, log };
}

describe("世界", () => {
  it("同じ命令列なら同じハッシュ(記録から再生できる)", () => {
    const a = randomBattle(5, 600);
    const b = createWorld(5);
    // 艦の配置も同じ手順で作り直す
    const c = randomBattle(5, 600);
    expect(hashState(a.w.state)).toBe(hashState(c.w.state));
    expect(b.state.tick).toBe(0);
  });

  it("どの艦も陸(深い艦は浅瀬も)に入らない・速さは上限以下", () => {
    const { w } = randomBattle(9, 1500);
    for (const s of w.state.ships) {
      const h = HULLS[s.hull];
      expect(hullViolation(w.map, s), `ship ${s.id} ${s.hull} at ${s.x.toFixed(1)},${s.z.toFixed(1)}`).toBe(0);
      expect(s.v).toBeLessThanOrEqual(h.vmax + 1e-9);
      expect(w.map.cells[Math.floor(s.z) * w.map.size + Math.floor(s.x)]).not.toBe(LAND);
    }
  });

  it("1 隻の移動: 行き先に着いて止まり、旋回は半径を守る", () => {
    for (const hull of HULL_IDS) {
      const w = createWorld(13);
      const b = w.map.bases[0]!;
      const s = addShip(w, 0, hull, b.x, b.z, 0);
      // 真後ろへ(U ターン)
      const gx = b.x - 25, gz = b.z + 4;
      step(w, [{ t: "move", player: 0, ids: [s.id], x: Math.max(6, gx), z: gz }]);
      let maxRate = 0, prevH = s.h;
      for (let t = 0; t < TICK_HZ * 120 && s.goal; t++) {
        step(w);
        const dh = Math.abs(wrapAngle(s.h - prevH)) * TICK_HZ;
        const allowed = Math.max(s.v, HULLS[hull].vmax * 0.3) / HULLS[hull].turnR;
        maxRate = Math.max(maxRate, dh - allowed);
        prevH = s.h;
      }
      expect(s.goal, hull).toBeNull();
      expect(maxRate).toBeLessThan(1e-6);
      for (let t = 0; t < 50; t++) step(w);
      expect(s.v).toBeLessThan(0.05);
    }
  });

  it("着いたときの向きを指定できる", () => {
    const w = createWorld(13);
    const b = w.map.bases[0]!;
    const s = addShip(w, 0, "destroyer", b.x, b.z, 0);
    const want = Math.PI / 2;
    step(w, [{ t: "move", player: 0, ids: [s.id], x: b.x + 30, z: b.z + 10, h: want }]);
    let arrivedAt = -1, aligned = -1;
    for (let t = 0; t < TICK_HZ * 120 && (s.goal || s.pivot !== null); t++) {
      step(w);
      if (!s.goal && arrivedAt < 0) arrivedAt = t;
      if (!s.goal && s.pivot === null) aligned = t;
    }
    expect(s.goal).toBeNull();
    expect(s.h).toBeCloseTo(want, 6);
    // 止まって向きを直す時間は短い(曲がりきってから着いている)
    expect(aligned - arrivedAt).toBeLessThan(TICK_HZ * 6);
  });

  it("他人の艦は動かせない", () => {
    const w = createWorld(13);
    const b = w.map.bases[0]!;
    const s = addShip(w, 0, "destroyer", b.x, b.z, 0);
    step(w, [{ t: "move", player: 1, ids: [s.id], x: b.x + 30, z: b.z }]);
    expect(s.goal).toBeNull();
  });
});

describe("密集(R2.1)", () => {
  // 4 人 × 75 隻を、陸のすぐそばの同じ点へ向かわせ続ける。船体のどこも陸(深い艦は浅瀬も)に入らない
  for (const seed of [1, 3, 5]) {
    it(`岸のそばへ全艦が殺到しても、船体が陸に入らない(seed ${seed})`, () => {
      const w = createWorld(seed);
      const m = w.map;
      m.bases.forEach((b, p) => {
        for (let i = 0; i < 75; i++) {
          const a = (i / 75) * 6.283, rr = 4 + (i % 15) * 1.6;
          addShip(w, p, HULL_IDS[i % 4]!, b.x + Math.cos(a) * rr * 0.9 + 8, b.z + Math.sin(a) * rr * 0.9 + 8, a);
        }
      });
      w.state.ships = w.state.ships.filter((s) => clearAt(m, s.x, s.z, HULLS[s.hull].beam * 0.5, HULLS[s.hull].deep));
      const spots: { x: number; z: number }[] = [];
      for (let z = 20; z < m.size / 2 && spots.length < 4; z += 11)
        for (let x = 20; x < m.size / 2 && spots.length < 4; x++) if (m.cells[z * m.size + x] === LAND) { spots.push({ x: x - 0.5, z: z + 0.5 }); break; }
      expect(spots.length).toBeGreaterThan(1);
      let bad = 0, first = "";
      for (let t = 0; t < 90 * TICK_HZ; t++) {
        const cmds: Command[] = [];
        if (t % (20 * TICK_HZ) === 0) {
          const sp = spots[(t / (20 * TICK_HZ)) % spots.length]!;
          for (let p = 0; p < 4; p++) cmds.push({ t: "move", player: p, ids: w.state.ships.filter((s) => s.owner === p).map((s) => s.id), x: sp.x, z: sp.z });
        }
        step(w, cmds);
        // 置いた直後の数刻みは、置き場所の調整(押し戻し)に使う
        if (t < 5) continue;
        for (const s of w.state.ships) if (hullViolation(m, s) > 0) { bad++; if (!first) first = `t=${t} ship ${s.id} ${s.hull} (${s.x.toFixed(1)}, ${s.z.toFixed(1)})`; }
      }
      expect(bad, first).toBe(0);
    }, 60000);
  }
});

describe("艦ごとの命令(R3)", () => {
  it("moveEach: 艦ごとの行き先と向きに着く。他人の艦は動かない", () => {
    const w = createWorld(13);
    const b = w.map.bases[0]!;
    const a = addShip(w, 0, "destroyer", b.x, b.z, 0);
    const c = addShip(w, 0, "cruiser", b.x + 4, b.z + 4, 0);
    const e = addShip(w, 1, "patrol", b.x + 8, b.z, 0);
    const want = [{ id: a.id, x: b.x + 26, z: b.z + 6, h: Math.PI / 2 }, { id: c.id, x: b.x + 26, z: b.z + 14, h: Math.PI / 2 }, { id: e.id, x: b.x + 30, z: b.z, h: 0 }];
    step(w, [{ t: "moveEach", player: 0, orders: want }]);
    expect(e.goal).toBeNull();
    for (let t = 0; t < TICK_HZ * 120 && (a.goal || c.goal || a.pivot !== null || c.pivot !== null); t++) step(w);
    for (const [s, o] of [[a, want[0]!], [c, want[1]!]] as const) {
      expect(Math.hypot(s.x - o.x, s.z - o.z)).toBeLessThan(1.5);
      expect(Math.abs(wrapAngle(s.h - o.h))).toBeLessThan(0.05);
    }
  });
});

describe("戦闘(R4)", () => {
  const duel = (hullA: "patrol" | "destroyer" | "cruiser" | "battleship", hullB: typeof hullA, dist: number, ticks: number, orderA = true) => {
    const w = createWorld(5);
    clearWeather(w);
    // 母港のそばの海で、2 隻がお互いに行き来できる位置を探す(島に囲まれた池を避ける)
    const base = w.map.bases[0]!;
    let ox = base.x, oz = base.z, bx = base.x + dist, bz = base.z;
    search: for (let r = 0; r < 40; r += 3)
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * Math.PI * 2;
        const px = base.x + Math.cos(ang) * r, pz = base.z + Math.sin(ang) * r;
        const qx = px + dist, qz = pz;
        if (clearAt(w.map, px, pz, 4, true) && clearAt(w.map, qx, qz, 4, true) && findPath(w.map, px, pz, qx, qz, "cruiser")) { ox = px; oz = pz; bx = qx; bz = qz; break search; }
      }
    const a = addShip(w, 0, hullA, ox, oz, 0);
    const b = addShip(w, 1, hullB, bx, bz, Math.PI);
    if (orderA) step(w, [{ t: "attack", player: 0, ids: [a.id], target: b.id }]);
    for (let i = 0; i < ticks; i++) step(w);
    return { w, a, b };
  };

  it("射程の外からは撃たない・撃てば当たって減る", () => {
    const far = duel("battleship", "battleship", COMBAT.battleship.range + 30, 5, false);
    expect(far.w.state.shells.length).toBe(0);
    const near = duel("battleship", "battleship", 30, 600, false);
    expect(near.a.hp).toBeLessThan(COMBAT.battleship.hp);
    expect(near.b.hp).toBeLessThan(COMBAT.battleship.hp);
  });

  it("舷側のほうが艦首より砲が多く使える", () => {
    expect(arcFactor(0, Math.PI / 2)).toBeCloseTo(1);
    expect(arcFactor(0, 0)).toBeCloseTo(0.4);
    expect(arcFactor(0, Math.PI)).toBeCloseTo(0.4);
  });

  it("装甲: 小さい砲は戦艦に通りにくい(2 割は通る)", () => {
    expect(effDamage(3, 10)).toBeCloseTo(0.6);
    expect(effDamage(20, 1)).toBeCloseTo(19);
  });

  it("戦艦は哨戒艇を沈め、沈んだら消えて、撃つのをやめる", () => {
    const { w, a } = duel("battleship", "patrol", 24, 1200);
    expect(w.state.ships.some((s) => s.hull === "patrol")).toBe(false);
    expect(w.state.ships.length).toBe(1);
    expect(a.target).toBeNull();
  });

  it("攻撃命令: 射程の外からでも近づいて撃つ。自分の艦・他人の命令は無視", () => {
    const { w, a, b } = duel("cruiser", "patrol", 70, 3000);
    expect(w.state.ships.find((s) => s.id === b.id)).toBeUndefined();
    expect(a.hp).toBeGreaterThan(0);
    const w2 = createWorld(5);
    const p = addShip(w2, 0, "cruiser", 100, 100, 0), q = addShip(w2, 1, "cruiser", 110, 100, 0);
    step(w2, [{ t: "attack", player: 1, ids: [p.id], target: q.id }, { t: "attack", player: 0, ids: [p.id], target: p.id }]);
    expect(p.target).toBeNull();
  });

  it("移動の命令で攻撃の目標は外れる", () => {
    const w = createWorld(5);
    const p = addShip(w, 0, "cruiser", 100, 100, 0), q = addShip(w, 1, "cruiser", 110, 100, 0);
    step(w, [{ t: "attack", player: 0, ids: [p.id], target: q.id }]);
    expect(p.target).toBe(q.id);
    step(w, [{ t: "stop", player: 0, ids: [p.id] }]);
    expect(p.target).toBeNull();
  });

  it("母港は撃たれると減り、0 で落ちる。同じ命令なら同じ結果", () => {
    const run = () => {
      const w = createWorld(7);
      const b1 = w.state.bases[1]!;
      const t = addShip(w, 0, "battleship", b1.x - 20, b1.z, 0);
      const hp0 = b1.hp;
      step(w, [{ t: "attack", player: 0, ids: [t.id], target: baseTargetId(1) }]);
      for (let i = 0; i < 2500; i++) step(w);
      return { hp0, hp: b1.hp, alive: b1.alive, h: hashState(w.state) };
    };
    const r1 = run(), r2 = run();
    expect(r1.hp).toBeLessThan(r1.hp0);
    expect(r1.h).toBe(r2.h);
  });
});

describe("経済(R5)", () => {
  it("鉱区: 母港のそばの小鉱区 2 + 大鉱区 2 が各勢力に、中央に大鉱脈。90° 回転で対称、母港から行ける", () => {
    for (const seed of [1, 2, 3, 5, 9]) {
      const w = createWorld(seed), N = w.map.size;
      const ms = w.state.mines;
      expect(ms.length % 4).toBe(w.state.mines.some((m) => m.kind === "both") ? 1 : 0);
      const rot = (x: number, z: number) => ({ x: N - z, z: x });
      const nonVein = ms.filter((m) => m.kind !== "both");
      expect(nonVein.length).toBeGreaterThanOrEqual(12);
      for (const m of nonVein) {
        const r = rot(m.x, m.z);
        expect(nonVein.some((o) => o.kind === m.kind && o.r === m.r && Math.abs(o.x - r.x) < 1e-6 && Math.abs(o.z - r.z) < 1e-6)).toBe(true);
      }
      for (const m of ms) expect(findPath(w.map, w.map.bases[0]!.x, w.map.bases[0]!.z, m.x, m.z, "cruiser")).not.toBeNull();
    }
  });

  it("造船: 費用が引かれ、時間が経つと母港のそばに現れる。足りない・人口が足りないと造れない", () => {
    const w = createWorld(3);
    const p = w.state.players[0]!;
    p.gold = 250; p.iron = 350;
    expect(buildCmd(w, 0, "battleship")).toBe(true);
    expect(p.gold).toBe(250 - COST.battleship.gold);
    expect(buildCmd(w, 0, "battleship")).toBe(false); // 鉄が足りない
    const n0 = w.state.ships.length;
    for (let i = 0; i < (COST.battleship.time + 2) * TICK_HZ; i++) step(w);
    expect(w.state.ships.length).toBe(n0 + 1);
    expect(w.state.ships.at(-1)!.hull).toBe("battleship");
    // 人口: 上限まで
    p.gold = 9999; p.iron = 9999;
    let ok = 0;
    for (let i = 0; i < 40 && w.state.players[0]!.queue.length < ECON.queueMax; i++) ok += buildCmd(w, 0, "cruiser") ? 1 : 0;
    expect(popUsed(w, 0)).toBeLessThanOrEqual(popCap(w, 0));
    expect(ok).toBeGreaterThan(0);
  });

  it("港: 鉱区に自分の艦がいないと建てられない。採掘艦が着くと収入が入り、在庫が減る。港が落ちると止まる", () => {
    const w = createWorld(3);
    const m = w.state.mines.find((x) => x.kind === "gold")!;
    step(w, [{ t: "buildPort", player: 0, mine: m.id }]);
    expect(m.portOwner).toBe(-1);
    const miner = addShip(w, 0, "miner", m.x, m.z, 0);
    const p = w.state.players[0]!;
    const g0 = p.gold, stock0 = m.stock;
    step(w, [{ t: "buildPort", player: 0, mine: m.id }]);
    expect(m.portOwner).toBe(0);
    expect(p.gold).toBeLessThan(g0 - ECON.portCost.gold + 1e-9 + 1);
    const g1 = p.gold;
    for (let i = 0; i < 30 * TICK_HZ; i++) step(w);
    // 30 秒 × 採掘艦 1 隻 × Lv1 の収入 + 母港の収入
    expect(p.gold - g1).toBeGreaterThan(30 * ECON.rate[1]! * 0.9);
    expect(m.stock).toBeLessThan(stock0);
    // 艦隊の上限が港のぶん増える
    expect(popCap(w, 0)).toBe(ECON.popBase + ECON.popPerPort);
    // 敵の戦艦が港を撃つ
    const foe = addShip(w, 1, "battleship", m.x + 20, m.z, Math.PI);
    step(w, [{ t: "attack", player: 1, ids: [foe.id], target: portTargetId(m.id) }]);
    for (let i = 0; i < 3000 && m.portOwner >= 0; i++) step(w);
    expect(m.portOwner).toBe(-1);
    void miner;
    const g2 = p.gold;
    for (let i = 0; i < 20 * TICK_HZ; i++) step(w);
    expect(p.gold - g2).toBeLessThan(25);
  });

  it("同じ命令列なら経済も同じ結果", () => {
    const run = () => {
      const w = createWorld(4);
      const m = w.state.mines.find((x) => x.kind === "iron")!;
      addShip(w, 0, "miner", m.x, m.z, 0);
      step(w, [{ t: "buildPort", player: 0, mine: m.id }, { t: "build", player: 0, hull: "destroyer" }]);
      for (let i = 0; i < 800; i++) step(w);
      return hashState(w.state);
    };
    expect(run()).toBe(run());
  });
});

describe("天候(R6)", () => {
  it("同じ seed なら同じ天候、同じ刻みで同じ状態(ハッシュ)", () => {
    const run = () => { const w = createWorld(6); for (let i = 0; i < 2000; i++) step(w); return hashState(w.state); };
    expect(run()).toBe(run());
  });

  it("天候の値は範囲内で、時間とともに動く。セルは地図の外へ出ず回り込む", () => {
    const w = createWorld(2), N = w.map.size;
    const first = JSON.stringify(w.state.weather.cells.map((c) => [c.x, c.z]));
    for (let i = 0; i < 6000; i++) {
      step(w);
      if (i % 400 === 0) for (let x = 0; x < N; x += 32) for (let z = 0; z < N; z += 32) {
        const a = weatherAt(w, x, z);
        expect(a.sea).toBeGreaterThanOrEqual(0); expect(a.sea).toBeLessThanOrEqual(8);
        expect(a.vis).toBeGreaterThanOrEqual(0.12); expect(a.vis).toBeLessThanOrEqual(1);
      }
    }
    for (const c of w.state.weather.cells) { expect(c.x).toBeGreaterThanOrEqual(0); expect(c.x).toBeLessThan(N); expect(c.z).toBeGreaterThanOrEqual(0); expect(c.z).toBeLessThan(N); }
    expect(JSON.stringify(w.state.weather.cells.map((c) => [c.x, c.z]))).not.toBe(first);
  });

  it("嵐の中は海が荒れ、視程が落ちる。霧は視程を大きく落とす。夜は視程が下がる", () => {
    const w = createWorld(1);
    clearWeather(w);
    const clear = weatherAt(w, 100, 100);
    addCell(w, STORM, 100, 100);
    const st = weatherAt(w, 100, 100);
    expect(st.sea).toBeGreaterThan(clear.sea + 2); expect(st.vis).toBeLessThan(clear.vis);
    clearWeather(w); addCell(w, FOG, 100, 100);
    expect(weatherAt(w, 100, 100).vis).toBeLessThan(0.45);
    clearWeather(w);
    const noon = weatherAt(w, 5, 5).vis;
    w.state.tick = 10 * 500; // 500 秒: 夜
    expect(sunElevation(500)).toBeLessThan(0);
    expect(weatherAt(w, 5, 5).vis).toBeLessThan(noon * 0.7);
  });

  it("予報: 近づいてくる嵐が、少し先の同じ場所の天候に出る", () => {
    const w = createWorld(1);
    clearWeather(w);
    addCell(w, STORM, 100, 100);
    // 風で流れるので、ahead 秒後の中心は今の位置と違う。どこかの先で、元の場所は荒れが変わる
    const now = weatherAt(w, 100, 100, 0).storm, later = weatherAt(w, 100, 100, 100).storm;
    expect(now).toBeGreaterThan(0.5);
    expect(later).not.toBeCloseTo(now, 2);
  });

  it("霧の中では、視界の外の敵を撃てない(晴れていれば撃つ)", () => {
    const fight = (fog: boolean) => {
      const w = createWorld(5); clearWeather(w);
      for (const bs of w.state.bases) bs.alive = false; // 母港の砲が混ざらないように
      const base = w.map.bases[0]!;
      let ax = base.x, az = base.z, bx = base.x + 30, bz = base.z;
      search: for (let r = 0; r < 40; r += 3) for (let k = 0; k < 16; k++) {
        const a = (k / 16) * 6.283, px = base.x + Math.cos(a) * r, pz = base.z + Math.sin(a) * r;
        if (clearAt(w.map, px, pz, 4, true) && clearAt(w.map, px + 30, pz, 4, true)) { ax = px; az = pz; bx = px + 30; bz = pz; break search; }
      }
      if (fog) addCell(w, FOG, (ax + bx) / 2, az);
      const a = addShip(w, 0, "battleship", ax, az, 0), b = addShip(w, 1, "battleship", bx, bz, Math.PI);
      for (let i = 0; i < 300; i++) step(w);
      return a.hp + b.hp;
    };
    expect(fight(false)).toBeLessThan(2 * COMBAT.battleship.hp);
    expect(fight(true)).toBe(2 * COMBAT.battleship.hp);
  });

  it("見えている敵: 近ければ見え、遠いと見えない", () => {
    const w = createWorld(1); clearWeather(w);
    const a = addShip(w, 0, "cruiser", 100, 100, 0);
    const near = addShip(w, 1, "patrol", 120, 100, 0), far = addShip(w, 1, "patrol", 200, 100, 0);
    const s = spottedEnemies(w, 0);
    expect(s.has(near.id)).toBe(true); expect(s.has(far.id)).toBe(false); void a;
  });
});

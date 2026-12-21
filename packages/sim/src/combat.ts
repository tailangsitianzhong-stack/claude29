/**
 * 戦闘(R4)。sim の一部で、決定論(docs/r4-combat.md)。
 * - 砲は舷側に向けたとき全門が使え、艦首・艦尾を向けると 4 割に減る(T 字戦法が効く)。
 * - 砲弾は飛ぶのに時間がかかり、動いている相手には「先読み」で撃つ。撃ったあとに針路を変えれば外れる。
 * - 命中は、着弾地点が相手の船体(長さの 45%)に入ったとき。散らばりは距離に比例。
 */
import { BASE, COMBAT, ECON, HULLS, SHELL_SPEED, SPREAD } from "./classes";
import type { Mine } from "./economy";
import { dcos, dlen, dsin, wrapAngle } from "./dmath";
import { rnd } from "./rng";
import { SIGHT, SIZE_K, weatherAt } from "./weather";
import { TICK_HZ, type Base, type Ship, type World } from "./world";

export interface Shell {
  owner: number;
  /** 撃った位置 → 着弾する位置(表示用に両方持つ) */
  fx: number; fz: number; tx: number; tz: number;
  t0: number; t1: number;
  dmg: number;
}

export type SimEvent =
  | { k: "fire"; id: number; x: number; z: number; h: number; hull: string; n: number; b: number }
  | { k: "hit"; x: number; z: number; id: number; dmg: number }
  | { k: "miss"; x: number; z: number }
  | { k: "sunk"; id: number; x: number; z: number; h: number; hull: string; owner: number }
  | { k: "baseHit"; owner: number; x: number; z: number }
  | { k: "baseDown"; owner: number }
  | { k: "portBuilt"; mine: number; owner: number }
  | { k: "portDown"; mine: number }
  | { k: "built"; id: number; owner: number; x: number; z: number };

const CELL = 16;
const SCAN_EVERY = 5;

/** 命令で指す目標の番号: 0 以上 = 艦の id、負 = 母港(-(持ち主 + 1)) */
export const baseTargetId = (owner: number) => -(owner + 1);

export function effDamage(dmg: number, armor: number): number {
  return Math.max(dmg * 0.2, dmg - armor);
}

/** 艦 s から見て、方位 b にある目標を撃てる砲の割合(舷側 = 1、艦首・艦尾 = 0.4) */
export function arcFactor(h: number, b: number): number {
  return 0.4 + 0.6 * Math.abs(dsin(wrapAngle(b - h)));
}

/** 目標の位置・速度(母港は動かない) */
interface Tgt { x: number; z: number; vx: number; vz: number }

function shoot(w: World, sid: number, owner: number, x: number, z: number, h: number, hullName: string, n: number, dmg: number, range: number, t: Tgt, spreadMul = 1): void {
  const st = w.state;
  const d = dlen(t.x - x, t.z - z);
  // 先読み: 飛んでいる間に相手が進む分(1 回だけ詰める)
  let flight = d / SHELL_SPEED;
  let ax = t.x + t.vx * flight, az = t.z + t.vz * flight;
  flight = dlen(ax - x, az - z) / SHELL_SPEED;
  ax = t.x + t.vx * flight; az = t.z + t.vz * flight;
  const dist = Math.min(range, dlen(ax - x, az - z));
  const sp = dist * SPREAD * spreadMul;
  const ft = Math.max(1, Math.round(flight * TICK_HZ));
  for (let i = 0; i < n; i++) {
    st.shells.push({
      owner, fx: x, fz: z,
      tx: ax + (rnd(st.rng) - 0.5) * 2 * sp, tz: az + (rnd(st.rng) - 0.5) * 2 * sp,
      t0: st.tick, t1: st.tick + ft + (i & 1), dmg,
    });
  }
  w.events.push({ k: "fire", id: sid, x, z, h, hull: hullName, n, b: datan(t.z - z, t.x - x) });
}

/** 敵(持ち主が違う艦・母港)で一番近いもの。range 以内 */
function nearestEnemy(w: World, grid: Map<number, Ship[]>, owner: number, x: number, z: number, range: number, withBases = true, sight = 1e9, visOf?: Map<number, number>): { id: number; x: number; z: number; d: number } | null {
  let best: { id: number; x: number; z: number; d: number } | null = null;
  const r = Math.ceil(range / CELL);
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  for (let ox = -r; ox <= r; ox++)
    for (let oz = -r; oz <= r; oz++) {
      const list = grid.get((cx + ox) * 4096 + cz + oz);
      if (!list) continue;
      for (const o of list) {
        if (o.owner === owner) continue;
        const d = dlen(o.x - x, o.z - z);
        if (d <= range && d <= sight * (visOf?.get(o.id) ?? 1) && (!best || d < best.d || (d === best.d && o.id < best.id))) best = { id: o.id, x: o.x, z: o.z, d };
      }
    }
  for (const b of withBases ? w.state.bases : []) {
    if (!b.alive || b.owner === owner) continue;
    const d = dlen(b.x - x, b.z - z);
    if (d <= range + BASE.radius && (!best || d < best.d)) best = { id: baseTargetId(b.owner), x: b.x, z: b.z, d };
  }
  if (withBases) for (const m of w.state.mines) {
    if (m.portOwner < 0 || m.portOwner === owner) continue;
    const d = dlen(m.x - x, m.z - z);
    if (d <= range && (!best || d < best.d)) best = { id: -(100 + m.id), x: m.x, z: m.z, d };
  }
  return best;
}

function sink(w: World, s: Ship): void {
  w.events.push({ k: "sunk", id: s.id, x: s.x, z: s.z, h: s.h, hull: s.hull, owner: s.owner });
}

/** 1 刻みの戦闘: 目標を決める → 撃つ → 砲弾が着く */
export function combatStep(w: World): void {
  const st = w.state;
  // 艦の格子
  const grid = new Map<number, Ship[]>();
  for (const s of st.ships) {
    const k = Math.floor(s.x / CELL) * 4096 + Math.floor(s.z / CELL);
    const a = grid.get(k);
    if (a) a.push(s); else grid.set(k, [s]);
  }
  const byId = new Map<number, Ship>();
  for (const s of st.ships) byId.set(s.id, s);
  // 視程(その艦のいる場所の天候。見られる側の視程で見える距離が決まる)
  const visOf = new Map<number, number>();
  for (const s of st.ships) visOf.set(s.id, weatherAt(w, s.x, s.z).vis);

  for (const s of st.ships) {
    if (s.reload > 0) s.reload--;
    const cd = COMBAT[s.hull];
    // 目標が消えた / 母港が落ちた → 解除
    if (s.target !== null) {
      const t = s.target;
      const live = t >= 0 ? byId.has(t) : t <= -100 ? (st.mines[-t - 100]?.portOwner ?? -1) >= 0 : !!st.bases[-t - 1]?.alive;
      if (!live) s.target = null;
    }
    let tgt: Tgt | null = null, tid: number | null = null;
    if (s.target !== null) {
      if (s.target >= 0) { const o = byId.get(s.target)!; tgt = { x: o.x, z: o.z, vx: dcos(o.h) * o.v, vz: dsin(o.h) * o.v }; }
      else if (s.target <= -100) { const m = st.mines[-s.target - 100]!; tgt = { x: m.x, z: m.z, vx: 0, vz: 0 }; }
      else { const b = st.bases[-s.target - 1]!; tgt = { x: b.x, z: b.z, vx: 0, vz: 0 }; }
      const d = dlen(tgt.x - s.x, tgt.z - s.z);
      // 追う: 射程の 85% まで近づく。入ったら止まって、舷側を向ける
      if (st.tick % 10 === (s.id % 10)) {
        const reach = cd.range * 0.85;
        if (d > reach) {
          s.chasing = true;
          s.goal = { x: tgt.x, z: tgt.z, h: null }; s.path = []; s.pi = 0; s.needPath = true; s.stuck = 0; s.pivot = null;
        } else if (s.chasing) {
          s.chasing = false; s.goal = null; s.path = []; s.needPath = false;
        }
        if (d <= reach && !s.goal) {
          const b = datan(tgt.z - s.z, tgt.x - s.x);
          const side = wrapAngle(b - s.h) >= 0 ? 1 : -1;
          const want = wrapAngle(b - side * 1.5707963267948966);
          if (Math.abs(dsin(wrapAngle(b - s.h))) < 0.9) s.pivot = want;
        }
      }
      // 艦は、視界(視界 × 相手のいる場所の視程)の中でないと撃てない。母港・港は動かないので見える
      const seen = s.target < 0 || d <= SIGHT[s.hull] * (visOf.get(s.target) ?? 1);
      if (d <= cd.range && seen) tid = s.target;
      else tgt = null;
    }
    if (s.reload > 0) continue;
    // 自動: 命令の目標がないか射程外なら、近くの敵を撃つ(5 刻みに 1 度だけ探す)
    if (tid === null && (st.tick + s.id) % SCAN_EVERY === 0) {
      const e = nearestEnemy(w, grid, s.owner, s.x, s.z, cd.range, true, SIGHT[s.hull], visOf);
      if (e) { tid = e.id; const o = e.id >= 0 ? byId.get(e.id)! : null; tgt = o ? { x: o.x, z: o.z, vx: dcos(o.h) * o.v, vz: dsin(o.h) * o.v } : { x: e.x, z: e.z, vx: 0, vz: 0 }; }
    }
    if (tid === null || !tgt) continue;
    const b = datan(tgt.z - s.z, tgt.x - s.x);
    const n = Math.max(1, Math.ceil(cd.guns * arcFactor(s.h, b)));
    const wx = weatherAt(w, s.x, s.z);
    shoot(w, s.id, s.owner, s.x, s.z, s.h, s.hull, n, cd.dmg, cd.range, tgt, 1 + (wx.sea * 0.07 + wx.rain * 0.3) * SIZE_K[s.hull]);
    s.reload = Math.round(cd.reload * TICK_HZ);
  }

  // 母港の砲
  for (const b of st.bases) {
    if (!b.alive) continue;
    if (b.reload > 0) { b.reload--; continue; }
    if ((st.tick + b.owner) % SCAN_EVERY !== 0) continue;
    const e = nearestEnemy(w, grid, b.owner, b.x, b.z, BASE.range, false, 40, visOf);
    if (!e) continue;
    const o = byId.get(e.id)!;
    shoot(w, -1, b.owner, b.x, b.z, 0, "base", BASE.guns, BASE.dmg, BASE.range, { x: o.x, z: o.z, vx: dcos(o.h) * o.v, vz: dsin(o.h) * o.v });
    b.reload = Math.round(BASE.reload * TICK_HZ);
  }

  // 着弾
  const rest: Shell[] = [];
  for (const sh of st.shells) {
    if (sh.t1 > st.tick) { rest.push(sh); continue; }
    let hitShip: Ship | null = null, bd = 1e9;
    // 艦は砲弾の位置から 1 格子(16 u)以内にしか当たらない。格子は撃ったあとの動きで少しずれるが、
    // 艦の速さ(最大 3.2 u/s)で 1 刻みに動く量は 0.32 u なので、格子はこの刻みの最初のものでよい
    const gx = Math.floor(sh.tx / CELL), gz = Math.floor(sh.tz / CELL);
    for (let ox = -1; ox <= 1; ox++)
      for (let oz = -1; oz <= 1; oz++) {
        const list = grid.get((gx + ox) * 4096 + gz + oz);
        if (!list) continue;
        for (const s of list) {
          if (s.owner === sh.owner) continue;
          const d = dlen(s.x - sh.tx, s.z - sh.tz);
          if (d < HULLS[s.hull].len * 0.45 + 0.25 && (d < bd || (d === bd && hitShip !== null && s.id < hitShip.id))) { bd = d; hitShip = s; }
        }
      }
    if (hitShip) {
      const dmg = effDamage(sh.dmg, COMBAT[hitShip.hull].armor);
      hitShip.hp -= dmg;
      w.events.push({ k: "hit", x: sh.tx, z: sh.tz, id: hitShip.id, dmg });
      continue;
    }
    let hitPort: Mine | null = null;
    for (const m of st.mines) if (m.portOwner >= 0 && m.portOwner !== sh.owner && dlen(m.x - sh.tx, m.z - sh.tz) < ECON.portRadius) hitPort = m;
    if (hitPort) {
      hitPort.hp -= effDamage(sh.dmg, ECON.portArmor);
      w.events.push({ k: "baseHit", owner: hitPort.portOwner, x: sh.tx, z: sh.tz });
      if (hitPort.hp <= 0) { hitPort.portOwner = -1; hitPort.level = 0; hitPort.hp = 0; w.events.push({ k: "portDown", mine: hitPort.id }); }
      continue;
    }
    let hitBase: Base | null = null;
    for (const b of st.bases) if (b.alive && b.owner !== sh.owner && dlen(b.x - sh.tx, b.z - sh.tz) < BASE.radius) hitBase = b;
    if (hitBase) {
      hitBase.hp -= effDamage(sh.dmg, BASE.armor);
      w.events.push({ k: "baseHit", owner: hitBase.owner, x: sh.tx, z: sh.tz });
      if (hitBase.hp <= 0) { hitBase.alive = false; hitBase.hp = 0; w.events.push({ k: "baseDown", owner: hitBase.owner }); }
      continue;
    }
    w.events.push({ k: "miss", x: sh.tx, z: sh.tz });
  }
  st.shells = rest;

  // 沈没
  if (st.ships.some((s) => s.hp <= 0)) {
    for (const s of st.ships) if (s.hp <= 0) sink(w, s);
    st.ships = st.ships.filter((s) => s.hp > 0);
  }
}

import { datan2 as datan } from "./dmath";

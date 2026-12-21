/**
 * sim の本体: 固定刻み(10 Hz)で進む、決定論のシミュレーション(docs/r2-sim.md)。
 * - 同じ seed・同じ命令列なら、どの端末でも同じ結果(hashState が一致)。
 * - 命令は「どの刻みで効くか」を持つ。オンライン(R11)では全員がその刻みに同じ命令を入れる。
 * - state は JSON にできる形だけ。map は seed から作り直せるので state に入れない。
 */
import { BASE, COMBAT, HULLS, STEERAGE, type HullId } from "./classes";
import { combatStep, type Shell, type SimEvent } from "./combat";
import { buildCmd, buildPortCmd, cancelBuildCmd, economyStep, newPlayers, upgradePortCmd, type Mine, type PlayerEcon } from "./economy";
import { placeMines } from "./mines";
import { SIZE_K, addCell, clearWeather, newWeather, weatherAt, weatherStep, type WeatherState } from "./weather";
import { clamp, datan2, dcos, dlen, dsin, wrapAngle } from "./dmath";
import { clearAt, generateTestMap, LAND, sampleDist, SHOAL, type MapData } from "./map";

function landDist(m: MapData, x: number, z: number, deep: boolean): number {
  const cx = Math.floor(x), cz = Math.floor(z);
  if (cx < 0 || cz < 0 || cx >= m.size || cz >= m.size) return 0;
  const i = cz * m.size + cx;
  return deep ? m.distShoal[i]! : m.distLand[i]!;
}
import { findPath } from "./path";
import { makeRng, type Rng } from "./rng";

export const TICK_HZ = 10;
export const DT = 1 / TICK_HZ;
/** 1 刻みで計算する経路の数の上限(重い刻みを作らない。数で決めるので決定論) */
export const PATHS_PER_TICK = 4;
/** 到着とみなす距離(u) */
export const ARRIVE_R = 0.6;
/** 押し合いで 1 刻みに動く量の上限(u)と、岸から戻す 1 回の量 */
const MAX_PUSH = 0.12;
const EJECT_STEPS = [0.2, 0.5, 1, 1.5, 2.5];

export interface Ship {
  id: number;
  owner: number;
  hull: HullId;
  x: number;
  z: number;
  /** 向き(ラジアン、+x が 0、+z へ回る向きが正) */
  h: number;
  /** 速さ(u/s) */
  v: number;
  /** 行き先と、着いたときの向き(null = 指定なし) */
  goal: { x: number; z: number; h: number | null } | null;
  /** 経路の折れ点 [x, z, …](最後が行き先)と、いま向かっている点 */
  path: number[];
  pi: number;
  /** 経路の計算待ち */
  needPath: boolean;
  /** 陸にぶつかって作り直した回数(つまったら諦めるため) */
  stuck: number;
  /** 着いたあと、止まったまま合わせる向き(null = なし)。曲がりきれなかった分だけをゆっくり直す */
  pivot: number | null;
  /** 戦闘: 体力、次に撃てるまでの刻み、攻撃の目標(艦の id / 負 = 母港 / null)、目標を追っている最中か */
  hp: number;
  reload: number;
  target: number | null;
  chasing: boolean;
}

export interface Base { owner: number; x: number; z: number; hp: number; reload: number; alive: boolean }

export interface GameState {
  tick: number;
  seed: number;
  rng: Rng;
  nextId: number;
  ships: Ship[];
  bases: Base[];
  shells: Shell[];
  mines: Mine[];
  players: PlayerEcon[];
  weather: WeatherState;
}

export type Command =
  | { t: "move"; player: number; ids: number[]; x: number; z: number; h?: number | null }
  | { t: "stop"; player: number; ids: number[] }
  /** 艦ごとに行き先と向きを決める(展開・隊形・取り消し)。自分の艦にだけ効く */
  | { t: "moveEach"; player: number; orders: { id: number; x: number; z: number; h: number | null }[] }
  /** 攻撃: target は艦の id、母港なら baseTargetId(持ち主) */
  | { t: "attack"; player: number; ids: number[]; target: number }
  | { t: "build"; player: number; hull: HullId }
  | { t: "cancelBuild"; player: number }
  | { t: "buildPort"; player: number; mine: number }
  | { t: "upgradePort"; player: number; mine: number }
  /** 調整用: 天候セルを作る(kind 0 雨 / 1 霧 / 2 嵐)、kind = -1 で全部消す */
  | { t: "weather"; kind: number; x: number; z: number }
  | { t: "spawn"; player: number; hull: HullId; x: number; z: number; h: number };

/** 止まっている艦の位置(4 u の格子)。行き先が混んでいるとき、後から来た艦が手前で止まるために使う */
const idleGrid = new Map<number, Ship[]>();
const IDLE_CELL = 4;
function buildIdleGrid(ships: readonly Ship[]): void {
  idleGrid.clear();
  for (const s of ships) {
    if (s.goal || s.v > 0.2) continue;
    const k = Math.floor(s.x / IDLE_CELL) * 4096 + Math.floor(s.z / IDLE_CELL);
    const a = idleGrid.get(k);
    if (a) a.push(s); else idleGrid.set(k, [s]);
  }
}
/** 行き先 (gx, gz) へ向かう s の前に、行き先に近い止まった艦が重なっているか */
function goalCrowded(s: Ship, gx: number, gz: number): boolean {
  const ra = HULLS[s.hull].len * 0.42;
  const dSelf = dlen(gx - s.x, gz - s.z);
  const cx = Math.floor(s.x / IDLE_CELL), cz = Math.floor(s.z / IDLE_CELL);
  for (let ox = -1; ox <= 1; ox++)
    for (let oz = -1; oz <= 1; oz++) {
      const list = idleGrid.get((cx + ox) * 4096 + cz + oz);
      if (!list) continue;
      for (const o of list) {
        if (o === s) continue;
        const touch = ra + HULLS[o.hull].len * 0.42 + 0.3;
        if (dlen(o.x - s.x, o.z - s.z) < touch && dlen(gx - o.x, gz - o.z) < dSelf) return true;
      }
    }
  return false;
}

export interface World {
  map: MapData;
  state: GameState;
  /** この刻みに起きたこと(表示用。state には入れない) */
  events: SimEvent[];
}

export interface WorldOptions { mapSize?: number }

export function createWorld(seed: number, opts: WorldOptions = {}): World {
  const map = generateTestMap(seed, opts.mapSize ?? 256);
  const state: GameState = { tick: 0, seed, rng: makeRng(seed ^ 0x5eed), nextId: 1, ships: [], bases: map.bases.map((b, i) => ({ owner: i, x: b.x, z: b.z, hp: BASE.hp, reload: 0, alive: true })), shells: [], mines: placeMines(map), players: newPlayers(map.bases.length), weather: newWeather(seed, map.size) };
  return { map, state, events: [] };
}

export function addShip(w: World, owner: number, hull: HullId, x: number, z: number, h: number): Ship {
  const s: Ship = { id: w.state.nextId++, owner, hull, x, z, h: wrapAngle(h), v: 0, goal: null, path: [], pi: 0, needPath: false, stuck: 0, pivot: null, hp: COMBAT[hull].hp, reload: 0, target: null, chasing: false };
  w.state.ships.push(s);
  return s;
}

/**
 * 複数の艦をまとめて動かすときの、艦ごとの行き先。
 * いまの並び(重心からのずれ)を保ち、広がりすぎていれば縮める。R3 で隊形(横陣など)に置き換える。
 */
export function groupTargets(ships: Ship[], x: number, z: number): { x: number; z: number }[] {
  if (ships.length === 1) return [{ x, z }];
  let cx = 0, cz = 0;
  for (const s of ships) { cx += s.x; cz += s.z; }
  cx /= ships.length; cz /= ships.length;
  const maxSpread = 3.5 * Math.sqrt(ships.length) + 2;
  let far = 0;
  for (const s of ships) far = Math.max(far, dlen(s.x - cx, s.z - cz));
  const k = far > maxSpread ? maxSpread / far : 1;
  return ships.map((s) => ({ x: x + (s.x - cx) * k, z: z + (s.z - cz) * k }));
}

function applyCommand(w: World, c: Command): void {
  const st = w.state;
  if (c.t === "spawn") { addShip(w, c.player, c.hull, c.x, c.z, c.h); return; }
  if (c.t === "moveEach") {
    const byId = new Map(st.ships.map((s) => [s.id, s]));
    for (const o of c.orders) {
      const s = byId.get(o.id);
      if (!s || s.owner !== c.player) continue;
      s.goal = { x: o.x, z: o.z, h: o.h };
      s.path = []; s.pi = 0; s.needPath = true; s.stuck = 0; s.pivot = null; s.target = null; s.chasing = false;
    }
    return;
  }
  if (c.t === "weather") { if (c.kind < 0) clearWeather(w); else addCell(w, c.kind, c.x, c.z); return; }
  if (c.t === "build") { buildCmd(w, c.player, c.hull); return; }
  if (c.t === "cancelBuild") { cancelBuildCmd(w, c.player); return; }
  if (c.t === "buildPort") { buildPortCmd(w, c.player, c.mine); return; }
  if (c.t === "upgradePort") { upgradePortCmd(w, c.player, c.mine); return; }
  const set = new Set(c.ids);
  const ships = st.ships.filter((s) => set.has(s.id) && s.owner === c.player);
  if (c.t === "stop") {
    for (const s of ships) { s.goal = null; s.path = []; s.needPath = false; s.pivot = null; s.target = null; s.chasing = false; }
    return;
  }
  if (c.t === "attack") {
    const mi = -c.target - 100;
    const ok = c.target >= 0 ? st.ships.some((o) => o.id === c.target && o.owner !== c.player)
      : c.target <= -100 ? (st.mines[mi]?.portOwner ?? -1) >= 0 && st.mines[mi]!.portOwner !== c.player
      : st.bases[-c.target - 1]?.alive === true && -c.target - 1 !== c.player;
    if (!ok) return;
    for (const s of ships) { s.target = c.target; s.chasing = false; s.goal = null; s.path = []; s.needPath = false; s.pivot = null; }
    return;
  }
  const targets = groupTargets(ships, c.x, c.z);
  ships.forEach((s, i) => {
    const t = targets[i]!;
    s.goal = { x: t.x, z: t.z, h: c.h ?? null };
    s.path = []; s.pi = 0; s.needPath = true; s.stuck = 0; s.pivot = null; s.target = null; s.chasing = false;
  });
}

/** 行き先の向きが決まっているときは、行き先の手前(旋回半径ぶん後ろ)を経由する */
function planPath(w: World, s: Ship): void {
  s.needPath = false;
  const g = s.goal;
  if (!g) return;
  const hd = HULLS[s.hull];
  let p = findPath(w.map, s.x, s.z, g.x, g.z, s.hull);
  if (p && g.h !== null) {
    const lead = hd.turnR * 1.2;
    const ax = g.x - dcos(g.h) * lead, az = g.z - dsin(g.h) * lead;
    const gx = p[p.length - 2]!, gz = p[p.length - 1]!;
    const pre = findPath(w.map, s.x, s.z, ax, az, s.hull);
    // 手前の点へ行けて、そこから行き先が真っすぐなら使う
    if (pre && dlen(pre[pre.length - 2]! - ax, pre[pre.length - 1]! - az) < 0.8 && dlen(s.x - g.x, s.z - g.z) > lead * 1.5) p = [...pre, gx, gz];
  }
  if (!p) { s.goal = null; s.path = []; return; }
  // 行き先が陸の上などで、近くの通れる点に変わったときは、行き先もそこにする
  g.x = p[p.length - 2]!; g.z = p[p.length - 1]!;
  s.path = p; s.pi = 0;
}

function steer(w: World, s: Ship): void {
  const hd = HULLS[s.hull];
  let vt = 0;
  let want = s.h;
  if (s.goal && s.path.length && !s.needPath) {
    const last = s.path.length / 2 - 1;
    let tx = s.path[2 * s.pi]!, tz = s.path[2 * s.pi + 1]!;
    let d = dlen(tx - s.x, tz - s.z);
    // いまの速さでの旋回半径(舵効きの下限より遅いと小さくなる)
    const rNow = (hd.turnR * s.v) / Math.max(s.v, hd.vmax * STEERAGE);
    // 折れ点の手前、曲がるのに要る長さ r・tan(θ/2) のところで次へ切り替える
    const turnLen = (r: number, th: number) => r * (dsin(th / 2) / Math.max(0.05, dcos(th / 2)));
    const cornerAngle = (k: number) => {
      const ax = s.path[2 * k]!, az = s.path[2 * k + 1]!;
      const px = k > s.pi ? s.path[2 * k - 2]! : s.x, pz = k > s.pi ? s.path[2 * k - 1]! : s.z;
      return Math.abs(wrapAngle(datan2(s.path[2 * k + 3]! - az, s.path[2 * k + 2]! - ax) - datan2(az - pz, ax - px)));
    };
    let sw = 1;
    while (s.pi < last) {
      sw = Math.max(1, turnLen(rNow, cornerAngle(s.pi)));
      if (d >= sw) break;
      s.pi++;
      tx = s.path[2 * s.pi]!; tz = s.path[2 * s.pi + 1]!;
      d = dlen(tx - s.x, tz - s.z);
    }
    // 最後の区間で向きの指定があれば、行き先を通る「指定の向きの線」に乗るように、線の上の少し先の点を追う
    const g = s.goal;
    let along = 0, cross = 0, onLine = false;
    if (s.pi === last && g.h !== null) {
      const ux = dcos(g.h), uz = dsin(g.h), rx = s.x - g.x, rz = s.z - g.z;
      along = rx * ux + rz * uz; cross = -rx * uz + rz * ux;
      if (along < 0.5) {
        onLine = true;
        const ca = Math.min(0, along + Math.max(1.5, hd.turnR * 0.7));
        tx = g.x + ux * ca; tz = g.z + uz * ca;
        d = dlen(g.x - s.x, g.z - s.z);
      }
    }
    want = datan2(tz - s.z, tx - s.x);
    const da = Math.abs(wrapAngle(want - s.h));
    // 曲がりがきついほど遅く(遅いほど小さく回れる)
    vt = hd.vmax * clamp(1 - (da / Math.PI) * 0.75, 0.3, 1);
    // 目標を通る円(いまの向きに接する)の半径 r = d / (2 sin da)。
    // 旋回半径がそれより大きいと、目標のまわりを回り続ける → 回れる速さまで落とす。
    // 遅いときの旋回半径は v・R / (STEERAGE・vmax)(舵効きの下限のため)
    if (s.pi === last || d < hd.turnR) {
      const sn = dsin(Math.min(da, Math.PI / 2));
      const rReq = sn > 1e-6 ? d / (2 * sn) : Infinity;
      if (rReq < hd.turnR) vt = Math.min(vt, Math.max(hd.vmax * 0.04, (rReq * 0.85 * STEERAGE * hd.vmax) / hd.turnR));
    }
    // 曲がり角の手前で減速: 次の区間へ角度 θ で曲がるには R・tan(θ/2) の余地が要る。
    // 足りなければ、舵効きの下限より遅くして半径を縮める(遅いときの半径は v に比例)
    if (s.pi < last) {
      const nx = s.path[2 * s.pi + 2]!, nz = s.path[2 * s.pi + 3]!;
      const th = cornerAngle(s.pi);
      // 次の区間の半分(最後の区間で向きの指定があれば、まっすぐ整える分を残して 4 割)まで使ってよい
      const room = dlen(nx - tx, nz - tz) * (s.pi + 1 === last && g.h !== null ? 0.4 : 0.5);
      const need = turnLen(hd.turnR, th);
      if (th > 0.15 && need > room) {
        const vc = Math.max(hd.vmax * 0.05, (STEERAGE * hd.vmax * room) / need);
        // 角の手前(切り替える距離)までに vc に落とす
        vt = Math.min(vt, Math.sqrt(vc * vc + 2 * hd.decel * Math.max(0, d - Math.max(1, turnLen((hd.turnR * vc) / Math.max(vc, hd.vmax * STEERAGE), th)))));
      }
    }
    if (s.pi === last) {
      // 止まれる速さ: v² = 2 a d
      vt = Math.min(vt, Math.sqrt(2 * hd.decel * Math.max(0, d - ARRIVE_R * 0.5)));
      // 行き先が混んでいて、すぐ前に止まった艦が重なっているなら、そこで着いたことにする(押し合いを減らす)
      const crowded = s.v < hd.vmax * 0.5 && goalCrowded(s, g.x, g.z);
      const arrived = d < ARRIVE_R || crowded || (onLine && along > -ARRIVE_R && Math.abs(cross) < 1.2);
      if (arrived) {
        if (g.h !== null && Math.abs(wrapAngle(g.h - s.h)) > 0.03) s.pivot = g.h;
        s.goal = null; s.path = []; vt = 0; want = s.h;
      }
    }
  }
  // 前方の見張り: 艦首の先(速さ 2 秒分)が陸に近ければ、空いている側へ切って減速する
  if (s.goal && s.v > 0.05) {
    const look = hd.len * 0.5 + s.v * 2;
    const probe = (a: number) => landDist(w.map, s.x + dcos(s.h + a) * look, s.z + dsin(s.h + a) * look, hd.deep);
    const ahead = probe(0);
    if (ahead < hd.beam) {
      const l = probe(0.6), r = probe(-0.6);
      want = s.h + (l >= r ? 1.2 : -1.2);
      vt = Math.min(vt, hd.vmax * STEERAGE * 0.6);
    }
  }
  // 岸のそばで、行きたい向きと大きく違う向きのまま前が塞がっていたら、進まずに先に向きを変える
  if (s.goal && Math.abs(wrapAngle(want - s.h)) > 0.35 && !bowClear(w.map, s, hd.len * 0.5 + 0.6)) vt = 0;
  let rate = (Math.max(s.v, hd.vmax * STEERAGE) / hd.turnR) * DT;
  if (!s.goal && s.pivot !== null) {
    // 止まって向きだけ直す(ふつうの旋回の半分の速さ)
    want = s.pivot; rate *= 0.5;
    if (Math.abs(wrapAngle(s.pivot - s.h)) <= rate) { s.h = s.pivot; s.pivot = null; }
  }
  const da = wrapAngle(want - s.h);
  // 止まっていて行き先もないときは回らない
  if (s.goal || s.pivot !== null || s.v > 0.05) s.h = wrapAngle(s.h + clamp(da, -rate, rate));
  // 荒れた海では、小さい艦ほど遅くなる(海況 3 を超えた分)
  const wmul = 1 - 0.05 * Math.max(0, weatherAt(w, s.x, s.z).sea - 3) * SIZE_K[s.hull];
  vt = Math.min(vt, hd.vmax * wmul);
  s.v = clamp(s.v + clamp(vt - s.v, -hd.decel * DT, hd.accel * DT), 0, hd.vmax * wmul);
}

/**
 * 船体の判定点(艦首・中央・艦尾 × 中心線と両舷)が、見た目の岸より陸に入っている深さ(u)。0 = 入っていない。
 * 見た目の岸は陸マスより約 0.5 u 海側へ張り出すので、判定点は陸から LAND_MARGIN 以上離す。深い艦は浅瀬(マス)にも入らない。
 */
export const LAND_MARGIN = 0.35;
const SHOAL_MARGIN = 0.1;
export function hullViolation(m: MapData, s: { x: number; z: number; h: number; hull: HullId }): number {
  const hd = HULLS[s.hull];
  const c = dcos(s.h), sn = dsin(s.h);
  let worst = 0;
  for (let a = -1; a <= 1; a++) {
    const along = a * hd.len * 0.45;
    for (let b = -1; b <= 1; b++) {
      const side = b * hd.beam * 0.5;
      const x = s.x + c * along - sn * side, z = s.z + sn * along + c * side;
      if (x < 0 || z < 0 || x >= m.size || z >= m.size) { worst = Math.max(worst, 1); continue; }
      worst = Math.max(worst, LAND_MARGIN - sampleDist(m, m.distLand, x, z));
      if (hd.deep) worst = Math.max(worst, SHOAL_MARGIN - sampleDist(m, m.distShoal, x, z));
      // 補間では 1 マスだけの島や浅瀬の中を捉えきれないので、いるマス自体も調べる
      const t = m.cells[Math.floor(z) * m.size + Math.floor(x)]!;
      if (t === LAND || (hd.deep && t === SHOAL)) worst = Math.max(worst, LAND_MARGIN + 0.2);
    }
  }
  // 0.02 u 未満は誤差として許す(補間の継ぎ目で止まり続けないように)
  return worst > 0.02 ? worst : 0;
}

/** 艦首から dist 先までに、船体の半分の幅が収まるか */
function bowClear(m: MapData, s: Ship, dist: number): boolean {
  const hd = HULLS[s.hull];
  return clearAt(m, s.x + dcos(s.h) * dist, s.z + dsin(s.h) * dist, hd.beam * 0.3, hd.deep);
}

function advance(w: World, s: Ship): void {
  if (s.v <= 0) return;
  const nx = s.x + dcos(s.h) * s.v * DT, nz = s.z + dsin(s.h) * s.v * DT;
  // 船体全体(艦首・艦尾・両舷)が見た目の岸に入らない位置へだけ進む。すでに入っているときは、悪くならない動きだけ許す
  const cur = hullViolation(w.map, s);
  const nxt = hullViolation(w.map, { x: nx, z: nz, h: s.h, hull: s.hull });
  if (nxt <= Math.max(0, cur - 1e-9) || nxt === 0) {
    s.x = nx; s.z = nz;
    return;
  }
  // ぶつかった: 止まる。行きたい向きを向いているのに進めないときだけ、経路を作り直す(3 回で諦める)。
  // 向きが違うだけなら、その場で向きを変えてから進む(steer が速さ 0 で向きだけ変える)
  s.v = 0;
  if (!s.goal || !s.path.length) return;
  const tx = s.path[2 * s.pi]!, tz = s.path[2 * s.pi + 1]!;
  if (Math.abs(wrapAngle(datan2(tz - s.z, tx - s.x) - s.h)) > 0.35) return;
  if (s.stuck < 3) { s.stuck++; s.needPath = true; }
  else { s.goal = null; s.path = []; }
}

/** 艦どうしの重なりを、やわらかく押し広げる(4 u の格子で近くだけ調べる。id の順で決定論) */
function separate(w: World): void {
  const ships = w.state.ships;
  const CELL = 4;
  const grid = new Map<number, number[]>();
  ships.forEach((s, i) => {
    const k = Math.floor(s.x / CELL) * 4096 + Math.floor(s.z / CELL);
    let a = grid.get(k);
    if (!a) grid.set(k, (a = []));
    a.push(i);
  });
  const push = new Float64Array(ships.length * 2);
  for (let i = 0; i < ships.length; i++) {
    const a = ships[i]!;
    const gx = Math.floor(a.x / CELL), gz = Math.floor(a.z / CELL);
    const ra = HULLS[a.hull].len * 0.42;
    for (let ox = -1; ox <= 1; ox++)
      for (let oz = -1; oz <= 1; oz++) {
        const list = grid.get((gx + ox) * 4096 + gz + oz);
        if (!list) continue;
        for (const j of list) {
          if (j <= i) continue;
          const b = ships[j]!;
          const rb = HULLS[b.hull].len * 0.42;
          const dx = b.x - a.x, dz = b.z - a.z;
          const d = dlen(dx, dz), min = ra + rb;
          if (d >= min) continue;
          // 同じ位置なら id の差で決まった向きへ
          const ux = d > 1e-6 ? dx / d : 1, uz = d > 1e-6 ? dz / d : 0;
          const over = (min - d) * 0.25;
          // 大きい艦ほど押されにくい
          const ma = HULLS[a.hull].len, mb = HULLS[b.hull].len;
          const ka = mb / (ma + mb), kb = ma / (ma + mb);
          push[2 * i] = push[2 * i]! - ux * over * ka; push[2 * i + 1] = push[2 * i + 1]! - uz * over * ka;
          push[2 * j] = push[2 * j]! + ux * over * kb; push[2 * j + 1] = push[2 * j + 1]! + uz * over * kb;
        }
      }
  }
  ships.forEach((s, i) => {
    let px = push[2 * i]!, pz = push[2 * i + 1]!;
    if (!px && !pz) return;
    // 1 刻みに押される量の上限
    const len = dlen(px, pz);
    if (len > MAX_PUSH) { px *= MAX_PUSH / len; pz *= MAX_PUSH / len; }
    // 岸を悪くする押し方はしない(押されない側になる)。成分ごとに試して、通るほうだけ使う
    const cur = hullViolation(w.map, s);
    for (const [ax, az] of [[px, pz], [px, 0], [0, pz]] as const) {
      if (!ax && !az) continue;
      if (hullViolation(w.map, { x: s.x + ax, z: s.z + az, h: s.h, hull: s.hull }) <= cur) { s.x += ax; s.z += az; break; }
    }
  });
}

/** 押し合いのあとの最終防壁: 岸に入った艦を、岸から遠ざかる向きへ戻す(押し合いより必ず優先) */
const EJECT_DIRS: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071067811865476, 0.7071067811865476], [-0.7071067811865476, 0.7071067811865476], [0.7071067811865476, -0.7071067811865476], [-0.7071067811865476, -0.7071067811865476]];
function eject(w: World): void {
  for (const s of w.state.ships) {
    let v = hullViolation(w.map, s);
    if (v <= 0) continue;
    // 違反の大きさはマス単位で変わるので、小さい歩幅で変わらなければ大きい歩幅(最大 1.5 u)で試す
    for (const step of EJECT_STEPS) {
      if (v <= 0) break;
      let best = v, bx = 0, bz = 0;
      for (const [dx, dz] of EJECT_DIRS) {
        const nv = hullViolation(w.map, { x: s.x + dx * step, z: s.z + dz * step, h: s.h, hull: s.hull });
        if (nv < best - 1e-9) { best = nv; bx = dx; bz = dz; }
      }
      if (!bx && !bz) continue;
      s.x += bx * step; s.z += bz * step; v = best;
      s.v = Math.min(s.v, 0.3);
    }
  }
}

/** 1 刻み進める。cmds はこの刻みに効く命令(並び順も結果に効くので、全員で同じ順にする) */
export function step(w: World, cmds: readonly Command[] = []): void {
  for (const c of cmds) applyCommand(w, c);
  weatherStep(w);
  buildIdleGrid(w.state.ships);
  let budget = PATHS_PER_TICK;
  for (const s of w.state.ships) {
    if (s.needPath && budget > 0) { planPath(w, s); budget--; }
  }
  for (const s of w.state.ships) steer(w, s);
  for (const s of w.state.ships) advance(w, s);
  separate(w);
  eject(w);
  w.events.length = 0;
  combatStep(w);
  economyStep(w);
  w.state.tick++;
}

/** 状態のハッシュ(FNV-1a、数値はビット列で)。オンラインで全員の一致を確かめる(R11) */
export function hashState(st: GameState): number {
  const f = new Float64Array(1), u = new Uint32Array(f.buffer);
  let h = 0x811c9dc5;
  const mix = (n: number) => { h ^= n >>> 0; h = Math.imul(h, 0x01000193); };
  const num = (x: number) => { f[0] = x; mix(u[0]!); mix(u[1]!); };
  num(st.tick); mix(st.rng.s); num(st.nextId);
  for (const s of st.ships) {
    num(s.id); num(s.owner); num(s.x); num(s.z); num(s.h); num(s.v); num(s.pi); num(s.path.length); num(s.pivot ?? -9);
    num(s.hp); num(s.reload); num(s.target ?? -999);
    for (const p of s.path) num(p);
  }
  for (const b of st.bases) { num(b.hp); num(b.reload); mix(b.alive ? 1 : 0); }
  for (const c of st.weather.cells) { num(c.x); num(c.z); num(c.age); num(c.kind); }
  mix(st.weather.rng.s);
  for (const p of st.players) { num(p.gold); num(p.iron); for (const q of p.queue) { mix(q.hull.length); num(q.left); } }
  for (const m of st.mines) { num(m.stock); num(m.portOwner); num(m.level); num(m.hp); }
  for (const sh of st.shells) { num(sh.tx); num(sh.tz); num(sh.t1); num(sh.dmg); }
  return h >>> 0;
}

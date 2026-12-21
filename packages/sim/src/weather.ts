/**
 * 天候(R6)。sim の状態として持ち、決定論(docs/r6-weather.md)。全員の端末で同じ天候になる。
 * - 風: 向きと強さがゆっくり変わる。海況の下地になる。
 * - 前線(天候セル): 雨・霧・嵐の円。風に流されて動き、強さは寿命の間にふくらんで消える。端から出たら反対側へ回り込む。
 * - 昼夜: 12 分で 1 日。夜は視界が狭くなる。
 * weatherAt(w, x, z, 先の秒数) で、その場所の 海況・視程・雨・霧・嵐 を返す(先の秒数を入れると予報)。
 */
import { type HullId } from "./classes";
import { clamp, dcos, dsin, TAU } from "./dmath";
import { makeRng, rnd, type Rng } from "./rng";
import { TICK_HZ, type World } from "./world";

export const RAIN = 0, FOG = 1, STORM = 2;
export interface WCell { kind: number; x: number; z: number; r: number; s: number; age: number; life: number }
export interface WeatherState { rng: Rng; phase: number; cells: WCell[] }

/** 1 日の長さ(秒)。ゲーム開始は朝 */
export const DAY_LEN = 720;
const START_OFFSET = 200;

/** 大きい艦ほど波・雨の影響を受けにくい(小さい艦ほど大きい) */
export const SIZE_K: Readonly<Record<HullId, number>> = { patrol: 1.6, destroyer: 1.3, cruiser: 1.0, battleship: 0.75, miner: 1.3 };
/** 視界(u)。霧・夜はこれに視程を掛ける。晴れた昼なら、どの艦も自分の射程より先まで見える */
export const SIGHT: Readonly<Record<HullId, number>> = { patrol: 26, destroyer: 30, cruiser: 36, battleship: 42, miner: 22 };

function makeCell(rng: Rng, N: number, kind: number, early: boolean): WCell {
  const r = kind === STORM ? 17 + rnd(rng) * 10 : kind === FOG ? 22 + rnd(rng) * 18 : 20 + rnd(rng) * 14;
  const life = 200 + rnd(rng) * 180;
  return { kind, x: rnd(rng) * N, z: rnd(rng) * N, r, s: 0.65 + rnd(rng) * 0.35, age: early ? rnd(rng) * life * 0.8 : 0, life };
}

export function newWeather(seed: number, N: number): WeatherState {
  const rng = makeRng(seed ^ 0xa11ce);
  const kinds = [RAIN, RAIN, RAIN, FOG, FOG, STORM, STORM];
  return { rng, phase: rnd(rng) * TAU, cells: kinds.map((k) => makeCell(rng, N, k, true)) };
}

/** 風の向き(rad)と強さ(0〜1)。時間(秒) */
export function windAt(w: World, sec: number): { dir: number; speed: number } {
  const ph = w.state.weather.phase;
  return { dir: ph + 0.7 * dsin(sec / 170 + ph), speed: 0.5 + 0.28 * dsin(sec / 230 + ph * 2) };
}

/** 昼夜: 0〜1(0.25 = 日の出、0.5 = 正午、0.75 = 日の入り)。太陽の高さ(-1〜1) */
export function timeOfDay(sec: number): number { const t = (sec + START_OFFSET) / DAY_LEN; return t - Math.floor(t); }
export function sunElevation(sec: number): number { return dsin(TAU * (timeOfDay(sec) - 0.25)); }

function torusD(a: number, b: number, N: number): number {
  let d = a - b;
  if (d > N / 2) d -= N; else if (d < -N / 2) d += N;
  return d;
}
const SPEED_K = [1.1, 0.35, 0.8];

export interface Wx { sea: number; vis: number; rain: number; fog: number; storm: number; wind: number }

/**
 * その場所の天候。ahead 秒先の予報も出せる(セルを風で流した位置・寿命の進みで評価)。
 * 視程 vis: 1 = 良好。霧・嵐・雨・夜で下がる(0.12 が下限)。
 */
export function weatherAt(w: World, x: number, z: number, ahead = 0): Wx {
  const st = w.state, N = w.map.size;
  const sec = st.tick / TICK_HZ + ahead;
  const wd = windAt(w, st.tick / TICK_HZ + ahead);
  let rain = 0, fog = 0, storm = 0;
  for (const c of st.weather.cells) {
    const k = SPEED_K[c.kind]! * wd.speed * 1.4;
    const cx = c.x + dcos(wd.dir) * k * ahead, cz = c.z + dsin(wd.dir) * k * ahead;
    const age = c.age + ahead;
    if (age >= c.life) continue;
    const dx = torusD(x, cx, N), dz = torusD(z, cz, N);
    const f = 1 - (dx * dx + dz * dz) / (c.r * c.r);
    if (f <= 0) continue;
    const env = dsin(Math.PI * (age / c.life));
    const v = f * c.s * env;
    if (c.kind === RAIN) rain += v; else if (c.kind === FOG) fog += v; else storm += v;
  }
  rain = clamp(rain + storm * 0.7, 0, 1); fog = clamp(fog, 0, 1); storm = clamp(storm, 0, 1);
  const sea = clamp(1 + wd.speed * 4.2 + storm * 3.6 + rain * 0.8, 0, 8);
  const dayK = clamp(sunElevation(sec) * 3 + 0.5, 0, 1);
  const vis = clamp((1 - 0.78 * fog - 0.28 * rain - 0.3 * storm) * (0.5 + 0.5 * dayK), 0.12, 1);
  return { sea, vis, rain, fog, storm, wind: wd.speed };
}

/** 1 刻み: セルを風で流し、寿命が来たら新しいセルに入れ替える(1 秒に 1 度だけ動かす) */
export function weatherStep(w: World): void {
  const st = w.state;
  if (st.tick % TICK_HZ !== 0) return;
  const N = w.map.size, wd = windAt(w, st.tick / TICK_HZ), ws = st.weather;
  for (let i = 0; i < ws.cells.length; i++) {
    const c = ws.cells[i]!;
    const k = SPEED_K[c.kind]! * wd.speed * 1.4;
    c.x += dcos(wd.dir) * k; c.z += dsin(wd.dir) * k;
    if (c.x < 0) c.x += N; else if (c.x >= N) c.x -= N;
    if (c.z < 0) c.z += N; else if (c.z >= N) c.z -= N;
    c.age += 1;
    if (c.age >= c.life) {
      const r = rnd(ws.rng);
      ws.cells[i] = makeCell(ws.rng, N, r < 0.4 ? RAIN : r < 0.7 ? FOG : STORM, false);
    }
  }
}

/** 試験・調整用: その場所に天候セルを作る(寿命 150 秒、すぐ最大になるよう途中から) */
export function addCell(w: World, kind: number, x: number, z: number): void {
  const life = 160;
  w.state.weather.cells.push({ kind, x, z, r: kind === STORM ? 24 : 30, s: 1, age: life * 0.25, life });
  if (w.state.weather.cells.length > 14) w.state.weather.cells.splice(0, w.state.weather.cells.length - 14);
}
export function clearWeather(w: World): void { w.state.weather.cells.length = 0; }

/** 見えている敵(持ち主 owner から)。距離が 視界 × その場所の視程 以内にいるもの。母港・港のそばも見える */
export function spottedEnemies(w: World, owner: number): Set<number> {
  const out = new Set<number>();
  const st = w.state;
  const mine = st.ships.filter((s) => s.owner === owner);
  for (const o of st.ships) {
    if (o.owner === owner) continue;
    const vis = weatherAt(w, o.x, o.z).vis;
    for (const s of mine) {
      const r = SIGHT[s.hull] * vis;
      if ((s.x - o.x) * (s.x - o.x) + (s.z - o.z) * (s.z - o.z) <= r * r) { out.add(o.id); break; }
    }
  }
  return out;
}

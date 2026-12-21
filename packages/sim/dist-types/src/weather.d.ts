/**
 * 天候(R6)。sim の状態として持ち、決定論(docs/r6-weather.md)。全員の端末で同じ天候になる。
 * - 風: 向きと強さがゆっくり変わる。海況の下地になる。
 * - 前線(天候セル): 雨・霧・嵐の円。風に流されて動き、強さは寿命の間にふくらんで消える。端から出たら反対側へ回り込む。
 * - 昼夜: 12 分で 1 日。夜は視界が狭くなる。
 * weatherAt(w, x, z, 先の秒数) で、その場所の 海況・視程・雨・霧・嵐 を返す(先の秒数を入れると予報)。
 */
import { type HullId } from "./classes";
import { type Rng } from "./rng";
import { type World } from "./world";
export declare const RAIN = 0, FOG = 1, STORM = 2;
export interface WCell {
    kind: number;
    x: number;
    z: number;
    r: number;
    s: number;
    age: number;
    life: number;
}
export interface WeatherState {
    rng: Rng;
    phase: number;
    cells: WCell[];
}
/** 1 日の長さ(秒)。ゲーム開始は朝 */
export declare const DAY_LEN = 720;
/** 大きい艦ほど波・雨の影響を受けにくい(小さい艦ほど大きい) */
export declare const SIZE_K: Readonly<Record<HullId, number>>;
/** 視界(u)。霧・夜はこれに視程を掛ける。晴れた昼なら、どの艦も自分の射程より先まで見える */
export declare const SIGHT: Readonly<Record<HullId, number>>;
export declare function newWeather(seed: number, N: number): WeatherState;
/** 風の向き(rad)と強さ(0〜1)。時間(秒) */
export declare function windAt(w: World, sec: number): {
    dir: number;
    speed: number;
};
/** 昼夜: 0〜1(0.25 = 日の出、0.5 = 正午、0.75 = 日の入り)。太陽の高さ(-1〜1) */
export declare function timeOfDay(sec: number): number;
export declare function sunElevation(sec: number): number;
export interface Wx {
    sea: number;
    vis: number;
    rain: number;
    fog: number;
    storm: number;
    wind: number;
}
/**
 * その場所の天候。ahead 秒先の予報も出せる(セルを風で流した位置・寿命の進みで評価)。
 * 視程 vis: 1 = 良好。霧・嵐・雨・夜で下がる(0.12 が下限)。
 */
export declare function weatherAt(w: World, x: number, z: number, ahead?: number): Wx;
/** 1 刻み: セルを風で流し、寿命が来たら新しいセルに入れ替える(1 秒に 1 度だけ動かす) */
export declare function weatherStep(w: World): void;
/** 試験・調整用: その場所に天候セルを作る(寿命 150 秒、すぐ最大になるよう途中から) */
export declare function addCell(w: World, kind: number, x: number, z: number): void;
export declare function clearWeather(w: World): void;
/** 見えている敵(持ち主 owner から)。距離が 視界 × その場所の視程 以内にいるもの。母港・港のそばも見える */
export declare function spottedEnemies(w: World, owner: number): Set<number>;

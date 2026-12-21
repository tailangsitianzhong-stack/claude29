/**
 * sim の本体: 固定刻み(10 Hz)で進む、決定論のシミュレーション(docs/r2-sim.md)。
 * - 同じ seed・同じ命令列なら、どの端末でも同じ結果(hashState が一致)。
 * - 命令は「どの刻みで効くか」を持つ。オンライン(R11)では全員がその刻みに同じ命令を入れる。
 * - state は JSON にできる形だけ。map は seed から作り直せるので state に入れない。
 */
import { type HullId } from "./classes";
import { type Shell, type SimEvent } from "./combat";
import { type Mine, type PlayerEcon } from "./economy";
import { type WeatherState } from "./weather";
import { type MapData } from "./map";
import { type Rng } from "./rng";
export declare const TICK_HZ = 10;
export declare const DT: number;
/** 1 刻みで計算する経路の数の上限(重い刻みを作らない。数で決めるので決定論) */
export declare const PATHS_PER_TICK = 4;
/** 到着とみなす距離(u) */
export declare const ARRIVE_R = 0.6;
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
    goal: {
        x: number;
        z: number;
        h: number | null;
    } | null;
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
export interface Base {
    owner: number;
    x: number;
    z: number;
    hp: number;
    reload: number;
    alive: boolean;
}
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
export type Command = {
    t: "move";
    player: number;
    ids: number[];
    x: number;
    z: number;
    h?: number | null;
} | {
    t: "stop";
    player: number;
    ids: number[];
}
/** 艦ごとに行き先と向きを決める(展開・隊形・取り消し)。自分の艦にだけ効く */
 | {
    t: "moveEach";
    player: number;
    orders: {
        id: number;
        x: number;
        z: number;
        h: number | null;
    }[];
}
/** 攻撃: target は艦の id、母港なら baseTargetId(持ち主) */
 | {
    t: "attack";
    player: number;
    ids: number[];
    target: number;
} | {
    t: "build";
    player: number;
    hull: HullId;
} | {
    t: "cancelBuild";
    player: number;
} | {
    t: "buildPort";
    player: number;
    mine: number;
} | {
    t: "upgradePort";
    player: number;
    mine: number;
}
/** 調整用: 天候セルを作る(kind 0 雨 / 1 霧 / 2 嵐)、kind = -1 で全部消す */
 | {
    t: "weather";
    kind: number;
    x: number;
    z: number;
} | {
    t: "spawn";
    player: number;
    hull: HullId;
    x: number;
    z: number;
    h: number;
};
export interface World {
    map: MapData;
    state: GameState;
    /** この刻みに起きたこと(表示用。state には入れない) */
    events: SimEvent[];
}
export interface WorldOptions {
    mapSize?: number;
}
export declare function createWorld(seed: number, opts?: WorldOptions): World;
export declare function addShip(w: World, owner: number, hull: HullId, x: number, z: number, h: number): Ship;
/**
 * 複数の艦をまとめて動かすときの、艦ごとの行き先。
 * いまの並び(重心からのずれ)を保ち、広がりすぎていれば縮める。R3 で隊形(横陣など)に置き換える。
 */
export declare function groupTargets(ships: Ship[], x: number, z: number): {
    x: number;
    z: number;
}[];
/**
 * 船体の判定点(艦首・中央・艦尾 × 中心線と両舷)が、見た目の岸より陸に入っている深さ(u)。0 = 入っていない。
 * 見た目の岸は陸マスより約 0.5 u 海側へ張り出すので、判定点は陸から LAND_MARGIN 以上離す。深い艦は浅瀬(マス)にも入らない。
 */
export declare const LAND_MARGIN = 0.35;
export declare function hullViolation(m: MapData, s: {
    x: number;
    z: number;
    h: number;
    hull: HullId;
}): number;
/** 1 刻み進める。cmds はこの刻みに効く命令(並び順も結果に効くので、全員で同じ順にする) */
export declare function step(w: World, cmds?: readonly Command[]): void;
/** 状態のハッシュ(FNV-1a、数値はビット列で)。オンラインで全員の一致を確かめる(R11) */
export declare function hashState(st: GameState): number;

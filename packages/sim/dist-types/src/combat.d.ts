import { type World } from "./world";
export interface Shell {
    owner: number;
    /** 撃った位置 → 着弾する位置(表示用に両方持つ) */
    fx: number;
    fz: number;
    tx: number;
    tz: number;
    t0: number;
    t1: number;
    dmg: number;
}
export type SimEvent = {
    k: "fire";
    id: number;
    x: number;
    z: number;
    h: number;
    hull: string;
    n: number;
    b: number;
} | {
    k: "hit";
    x: number;
    z: number;
    id: number;
    dmg: number;
} | {
    k: "miss";
    x: number;
    z: number;
} | {
    k: "sunk";
    id: number;
    x: number;
    z: number;
    h: number;
    hull: string;
    owner: number;
} | {
    k: "baseHit";
    owner: number;
    x: number;
    z: number;
} | {
    k: "baseDown";
    owner: number;
} | {
    k: "portBuilt";
    mine: number;
    owner: number;
} | {
    k: "portDown";
    mine: number;
} | {
    k: "built";
    id: number;
    owner: number;
    x: number;
    z: number;
};
/** 命令で指す目標の番号: 0 以上 = 艦の id、負 = 母港(-(持ち主 + 1)) */
export declare const baseTargetId: (owner: number) => number;
export declare function effDamage(dmg: number, armor: number): number;
/** 艦 s から見て、方位 b にある目標を撃てる砲の割合(舷側 = 1、艦首・艦尾 = 0.4) */
export declare function arcFactor(h: number, b: number): number;
/** 1 刻みの戦闘: 目標を決める → 撃つ → 砲弾が着く */
export declare function combatStep(w: World): void;

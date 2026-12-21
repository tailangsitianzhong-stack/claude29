/**
 * 船体ごとの操船の値(初期値。docs/r2-sim.md §3)。
 * 速度は 27 の移動力 × 0.4(docs/00-plan.md §4)。長さ・旋回半径はゲームの見やすさに合わせて誇張している。
 */
export type HullId = "patrol" | "destroyer" | "cruiser" | "battleship";
export interface HullDef {
    id: HullId;
    /** 長さ・幅(u) */
    len: number;
    beam: number;
    /** 最高速度(u/s)、加速・減速(u/s²) */
    vmax: number;
    accel: number;
    decel: number;
    /** 全速での旋回半径(u)。遅いほど小さく回れる(舵効きの下限は STEERAGE) */
    turnR: number;
    /** 経路探索で陸から空ける距離(u) */
    navR: number;
    /** 浅瀬に入れない */
    deep: boolean;
}
export declare const HULLS: Readonly<Record<HullId, HullDef>>;
export declare const HULL_IDS: HullId[];
/** 舵が効く最低の速さ(最高速度に対する割合)。止まっていても、この速さで進んでいるとして曲がれる */
export declare const STEERAGE = 0.3;
/**
 * 戦闘の値(初期値。docs/r4-combat.md)。27 の艦の強さの順(戦艦 > 巡洋艦 > 駆逐艦 > 哨戒艇)に合わせ、
 * 距離は 27 のマス → u の換算(1 マス = 3 u)よりやや短めにして、画面に収まるようにしている。
 * guns = 1 回の斉射の砲弾数、dmg = 1 発の威力、armor = 受けるとき 1 発ごとに引かれる量(最低 2 割は通る)。
 */
export interface CombatDef {
    hp: number;
    armor: number;
    range: number;
    guns: number;
    dmg: number;
    /** 再装填(秒) */
    reload: number;
}
export declare const COMBAT: Readonly<Record<HullId, CombatDef>>;
/** 母港 */
export declare const BASE: {
    hp: number;
    armor: number;
    range: number;
    guns: number;
    dmg: number;
    reload: number;
    radius: number;
};
/** 砲弾の速さ(u/s)と、散らばり(距離に対する割合) */
export declare const SHELL_SPEED = 14;
export declare const SPREAD = 0.045;

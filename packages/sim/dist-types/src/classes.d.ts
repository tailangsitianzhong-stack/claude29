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

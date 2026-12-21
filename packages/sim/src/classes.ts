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

export const HULLS: Readonly<Record<HullId, HullDef>> = {
  patrol: { id: "patrol", len: 2, beam: 0.45, vmax: 3.2, accel: 0.8, decel: 1.0, turnR: 3, navR: 0.9, deep: false },
  destroyer: { id: "destroyer", len: 3, beam: 0.6, vmax: 2.8, accel: 0.6, decel: 0.8, turnR: 5, navR: 1.2, deep: false },
  cruiser: { id: "cruiser", len: 4, beam: 0.8, vmax: 2.4, accel: 0.4, decel: 0.6, turnR: 7, navR: 1.5, deep: true },
  battleship: { id: "battleship", len: 5.5, beam: 1.1, vmax: 2.0, accel: 0.25, decel: 0.4, turnR: 9, navR: 1.9, deep: true },
};

export const HULL_IDS = Object.keys(HULLS) as HullId[];

/** 舵が効く最低の速さ(最高速度に対する割合)。止まっていても、この速さで進んでいるとして曲がれる */
export const STEERAGE = 0.3;

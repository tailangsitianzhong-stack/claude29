/**
 * 船体ごとの操船の値(初期値。docs/r2-sim.md §3)。
 * 速度は 27 の移動力 × 0.4(docs/00-plan.md §4)。長さ・旋回半径はゲームの見やすさに合わせて誇張している。
 */
export type HullId = "patrol" | "destroyer" | "cruiser" | "battleship" | "miner";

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
  patrol: { id: "patrol", len: 2, beam: 0.45, vmax: 3.2, accel: 0.8, decel: 1.0, turnR: 3, navR: 1.1, deep: false },
  destroyer: { id: "destroyer", len: 3, beam: 0.6, vmax: 2.8, accel: 0.6, decel: 0.8, turnR: 5, navR: 1.4, deep: false },
  cruiser: { id: "cruiser", len: 4, beam: 0.8, vmax: 2.4, accel: 0.4, decel: 0.6, turnR: 7, navR: 1.9, deep: true },
  battleship: { id: "battleship", len: 5.5, beam: 1.1, vmax: 2.0, accel: 0.25, decel: 0.4, turnR: 9, navR: 2.4, deep: true },
  // 採掘艦: 鉱区の港に着いて資源を掘る(R5)。遅くて打たれ弱い
  miner: { id: "miner", len: 3.4, beam: 0.85, vmax: 1.8, accel: 0.4, decel: 0.6, turnR: 6, navR: 1.7, deep: false },
};

export const HULL_IDS = Object.keys(HULLS) as HullId[];

/** 舵が効く最低の速さ(最高速度に対する割合)。止まっていても、この速さで進んでいるとして曲がれる */
export const STEERAGE = 0.3;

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
export const COMBAT: Readonly<Record<HullId, CombatDef>> = {
  patrol: { hp: 60, armor: 0, range: 14, guns: 2, dmg: 3, reload: 2.0 },
  destroyer: { hp: 110, armor: 1, range: 20, guns: 3, dmg: 5, reload: 2.5 },
  cruiser: { hp: 220, armor: 4, range: 28, guns: 6, dmg: 9, reload: 3.5 },
  battleship: { hp: 520, armor: 10, range: 38, guns: 8, dmg: 20, reload: 5.5 },
  miner: { hp: 90, armor: 1, range: 10, guns: 1, dmg: 2, reload: 3 },
};

/**
 * 経済の値(R5。初期値。docs/r5-economy.md)。gold / iron = 造るのに要る資源、time = 造る時間(秒)、pop = 艦隊の枠(人口)。
 */
export const COST: Readonly<Record<HullId, { gold: number; iron: number; time: number; pop: number }>> = {
  patrol: { gold: 0, iron: 60, time: 6, pop: 1 },
  destroyer: { gold: 30, iron: 90, time: 10, pop: 2 },
  cruiser: { gold: 80, iron: 160, time: 16, pop: 3 },
  battleship: { gold: 200, iron: 300, time: 28, pop: 4 },
  miner: { gold: 50, iron: 60, time: 8, pop: 1 },
};
export const ECON = {
  startGold: 150, startIron: 250,
  /** 母港からの収入(秒あたり): 資源が尽きても艦が造れるように */
  baseIncome: 1,
  /** 艦隊の上限: 最初 30、港 1 つにつき +6、最大 120 */
  popBase: 30, popPerPort: 6, popMax: 120,
  /** 港: 建てる・強化の費用、体力、収入(採掘艦 1 隻・秒あたり。Lv1〜3)、停泊枠(Lv1〜3)、最大 Lv */
  portCost: { gold: 40, iron: 80 },
  upgradeCost: [null, { gold: 80, iron: 140 }, { gold: 160, iron: 260 }] as const,
  portHp: 420, portArmor: 3, portRadius: 2.4,
  rate: [0, 2, 2.6, 3.2] as const,
  berths: [0, 2, 3, 4] as const,
  queueMax: 5,
} as const;

/** 母港 */
export const BASE = { hp: 800, armor: 3, range: 26, guns: 4, dmg: 8, reload: 4, radius: 3.2 };
/** 砲弾の速さ(u/s)と、散らばり(距離に対する割合) */
export const SHELL_SPEED = 14;
export const SPREAD = 0.045;

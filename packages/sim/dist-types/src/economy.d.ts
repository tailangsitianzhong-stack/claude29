/**
 * 経済(R5): 資源(金・鉄)、造船、艦隊の上限、鉱区の港と採掘。決定論(docs/r5-economy.md)。
 * 案 A: 採掘艦が港のある鉱区に着いて止まっているあいだ、1 隻につき毎秒の収入が入る(運搬はしない)。
 */
import { type HullId } from "./classes";
import type { MineKind } from "./mines";
import { type World } from "./world";
export interface Mine {
    id: number;
    kind: MineKind;
    x: number;
    z: number;
    r: number;
    stock: number;
    max: number;
    /** 港: 持ち主(-1 = なし)、Lv(0 = なし)、体力 */
    portOwner: number;
    level: number;
    hp: number;
}
export interface PlayerEcon {
    gold: number;
    iron: number;
    /** 造船の待ち行列(先頭から順に造る)。left = 残りの刻み */
    queue: {
        hull: HullId;
        left: number;
    }[];
}
/** 港を狙う命令の目標番号 */
export declare const portTargetId: (mine: number) => number;
export declare const isPortTarget: (t: number) => boolean;
export declare function newPlayers(n: number): PlayerEcon[];
export declare function popUsed(w: World, owner: number): number;
export declare function portCount(w: World, owner: number): number;
export declare function popCap(w: World, owner: number): number;
export declare const canAfford: (p: PlayerEcon, c: {
    gold: number;
    iron: number;
}) => boolean;
/** 鉱区の中にいる、持ち主の艦(止まっているか、ゆっくり動いている) */
export declare function shipsInMine(w: World, m: Mine, owner: number, onlyHull?: HullId): number;
export declare function buildCmd(w: World, player: number, hull: HullId): boolean;
/** 最後に入れたものを取り消して、費用を返す */
export declare function cancelBuildCmd(w: World, player: number): void;
export declare function buildPortCmd(w: World, player: number, mineId: number): boolean;
export declare function upgradePortCmd(w: World, player: number, mineId: number): boolean;
/** 港の受け入れ数(停泊枠)と、いま採掘している採掘艦の数 */
export declare function berthsUsed(w: World, m: Mine): number;
/** 1 刻み: 造船(先頭だけ進む)、1 秒ごとの収入 */
export declare function economyStep(w: World): void;

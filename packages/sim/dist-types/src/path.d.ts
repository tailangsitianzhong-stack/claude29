/**
 * 経路探索: 1 u の格子の A*(8 方向、角は切らない)+ 見通しでの間引き。
 * 通れるマス = 艦の navR 以上、陸(深い艦は浅瀬も)から離れているマス。
 * 陸に近いマスは少し高くつけて、海の真ん中を通りやすくする。
 * 同点は「f が小さい → 入った順」で決める(決定論)。
 */
import { type HullId } from "./classes";
import { type MapData } from "./map";
export declare function passable(m: MapData, i: number, hull: HullId): boolean;
/** 線分 a→b が、ずっと通れるマスの上を通るか(0.35 u ごとに調べる) */
export declare function lineClear(m: MapData, ax: number, az: number, bx: number, bz: number, hull: HullId): boolean;
/** 目的のマスが通れなければ、近い順(リングを広げる)に通れるマスを探す */
export declare function nearestPassable(m: MapData, x: number, z: number, hull: HullId, maxR?: number): {
    x: number;
    z: number;
} | null;
export interface PathStats {
    expanded: number;
}
/**
 * (sx, sz) から (gx, gz) への経路(折れ点の列 [x0, z0, x1, z1, …]。始点は含まず、最後は目的地)。
 * 見通しが通れば直線。見つからなければ null。
 */
export declare function findPath(m: MapData, sx: number, sz: number, gx: number, gz: number, hull: HullId, stats?: PathStats): number[] | null;

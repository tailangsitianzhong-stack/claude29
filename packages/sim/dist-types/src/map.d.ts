export declare const SEA = 0, SHOAL = 1, LAND = 2;
export interface MapData {
    size: number;
    cells: Uint8Array;
    distLand: Float32Array;
    distShoal: Float32Array;
    /** 母港の位置(各象限) */
    bases: {
        x: number;
        z: number;
    }[];
}
export declare function cellAt(m: MapData, x: number, z: number): number;
/** 距離の場を、マスの中心の値から双一次で補間した値(マスの境目でも連続。外は 0) */
export declare function sampleDist(m: MapData, field: Float32Array, x: number, z: number): number;
/** (x, z) の地点で、半径 r の艦が浮かべるか(deep = 浅瀬に入れない) */
export declare function clearAt(m: MapData, x: number, z: number, r: number, deep: boolean): boolean;
export declare function finishMap(size: number, cells: Uint8Array, bases: {
    x: number;
    z: number;
}[]): MapData;
/**
 * 試験用マップ: 一辺 size、4 回の回転対称。各象限の角寄りに母港の安全域を空け、島の塊をいくつか置く。
 * 浅瀬は島のまわりに 1〜2 マス。閉じた水域は陸で埋める。
 */
export declare function generateTestMap(seed: number, size?: number): MapData;

import * as THREE from "three";
import { type HullId } from "@fleet/sim";
import { type Wave } from "../sea/waves";
export declare class WakeView {
    private half;
    readonly mesh: THREE.Mesh;
    private hist;
    private pos;
    private col;
    private geo;
    private posAttr;
    private colAttr;
    constructor(half: number);
    forget(id: number): void;
    /** 艦ごとに毎フレーム呼ぶ前に、動いている艦の履歴を更新する(位置は世界座標) */
    record(id: number, x: number, z: number, h: number, v: number, hull: HullId, t: number): void;
    /** 全艦ぶんの頂点を作り直す。ships は (id, 世界座標 x z, 向き, 速さ, 船体) */
    update(ships: readonly {
        id: number;
        x: number;
        z: number;
        h: number;
        v: number;
        hull: HullId;
    }[], waves: readonly Wave[], t: number, focus: THREE.Vector3): void;
}

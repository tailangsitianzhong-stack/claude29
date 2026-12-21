import * as THREE from "three";
import { type HullId, type Ship } from "@fleet/sim";
import { type Wave } from "../sea/waves";
import { WakeView } from "./wake";
/**
 * 艦の表示(仮の形。R4b で実在艦の設計データから作る)。船体の種類ごとに InstancedMesh 1 つ(描画命令 4 回)。
 * sim の刻みの間は、前の刻みと今の刻みの位置・向きを補間する。波の高さと傾きを足す。
 */
export declare const OWNER_COLORS: number[];
export declare class FleetView {
    private half;
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private meshes;
    private turrets;
    private kits;
    /** 砲塔の向き: 撃った方向を向き、5 秒撃たなければ元に戻る。反動も持つ */
    private aim;
    private tracks;
    private m;
    private q;
    private e;
    private c;
    /** 描いた位置(選択の判定用)。id → 世界座標 */
    readonly drawn: Map<number, THREE.Vector3>;
    readonly wake: WakeView;
    /** 沈んでいく艦(見た目だけ)。6 秒で消える */
    private ghosts;
    constructor(half: number, max?: number);
    private instanced;
    /** sim が 1 刻み進んだあとに呼ぶ */
    onTick(ships: readonly Ship[]): void;
    /** 沈没の表示を始める(t は描画の時計) */
    sink(e: {
        x: number;
        z: number;
        h: number;
        hull: string;
        owner: number;
    }, t: number): void;
    /** alpha = 前の刻みから今の刻みまでの割合(0〜1) */
    draw(ships: readonly Ship[], alpha: number, waves: readonly Wave[], t: number, focus: THREE.Vector3, cam: THREE.Vector3, dt?: number): void;
    private counts;
    private tcounts;
    private tm;
    private tq;
    private ax;
    private tv;
    private one;
    /** 艦 1 隻を、距離に合った詳細度の船体と、砲塔のインスタンスとして並べる(this.m に艦の行列が入っている) */
    private place;
    private tmScale;
    /** 砲撃の知らせ(撃った艦の砲塔を、撃った方向へ向けて、反動を付ける) */
    onFire(id: number, bearing: number, t: number): void;
    hullOf: Map<number, HullId>;
}

import * as THREE from "three";
import type { Base } from "@fleet/sim";
/** 母港の表示: 桟橋の台と、勢力の色の旗。落ちたら黒く沈む */
export declare class BasesView {
    private half;
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private meshes;
    constructor(bases: readonly Base[], half: number);
    update(bases: readonly Base[], t: number): void;
}

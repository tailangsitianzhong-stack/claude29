import * as THREE from "three";
import { type Ship } from "@fleet/sim";
/** 選択の輪、選んだ艦の経路の線、行き先の印(R2 の仮。R3 で矢印などを足す) */
export declare class Overlay {
    private half;
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private rings;
    private lines;
    private marker;
    private markerT;
    private m;
    constructor(half: number);
    showMarker(x: number, z: number, t: number): void;
    update(selected: readonly Ship[], drawn: Map<number, THREE.Vector3>, t: number): void;
}

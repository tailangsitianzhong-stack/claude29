import * as THREE from "three";
import { type Ship } from "@fleet/sim";
/** 選択の輪、選んだ艦の経路の線、行き先の印、矢印、隊形の下見(行き先の輪と向きの線) */
export declare class Overlay {
    private half;
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private rings;
    private lines;
    private marker;
    private markerT;
    private m;
    private arrow;
    private arrowPos;
    private slots;
    private ticks;
    private ranges;
    constructor(half: number);
    showMarker(x: number, z: number, t: number): void;
    /** 射程の輪(選んだ艦だけ)。世界座標 */
    setRanges(rs: readonly {
        x: number;
        z: number;
        r: number;
    }[]): void;
    /** 矢印(世界座標)。from が null なら消す。w は軸の幅 */
    setArrow(from: {
        x: number;
        z: number;
    } | null, to?: {
        x: number;
        z: number;
    }, w?: number): void;
    /** 隊形の下見: 行き先ごとの輪と向きの線、それに引いた線(line)。空なら消す */
    setSlots(slots: readonly {
        x: number;
        z: number;
        h: number;
        r: number;
    }[], line?: {
        ax: number;
        az: number;
        bx: number;
        bz: number;
    }): void;
    update(selected: readonly Ship[], drawn: Map<number, THREE.Vector3>, t: number): void;
}

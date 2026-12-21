import { type Base, type Mine, type Ship, type World } from "@fleet/sim";
import * as THREE from "three";
/** 体力の棒(2D の重ね描き)。傷ついた艦、選んだ艦、敵に狙われた艦に出す。数が多いときは近いものだけ */
export declare class Bars {
    readonly el: HTMLCanvasElement;
    private ctx;
    constructor();
    draw(camera: THREE.PerspectiveCamera, ships: readonly Ship[], bases: readonly Base[], drawn: Map<number, THREE.Vector3>, selected: ReadonlySet<number>, half: number, mines?: readonly Mine[], world?: World): void;
}

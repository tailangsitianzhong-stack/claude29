import * as THREE from "three";
import { type Mine } from "@fleet/sim";
/**
 * 鉱区の表示(R5): 輪(広さ)、海から顔を出す鉱石の岩、港(持ち主の色の台・クレーン。Lv で高くなる)。
 * 岩の数は在庫に合わせて減る。掘りきると輪が消えて岩もなくなる。
 */
export declare class MinesView {
    private half;
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private items;
    constructor(mines: readonly Mine[], half: number);
    update(t: number): void;
}

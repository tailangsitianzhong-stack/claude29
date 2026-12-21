import type { MapData, Mine, Ship } from "@fleet/sim";
/**
 * 小さな地図(左下)。地形は最初に一度だけ描き、艦の点と画面に映っている範囲(四角)は 10 回/秒 描き直す。
 * 押す・なぞる → その場所へカメラを動かす。
 */
export declare class Minimap {
    private mines;
    private colors;
    private onJump;
    readonly el: HTMLCanvasElement;
    private ctx;
    private terrain;
    private last;
    private N;
    constructor(map: MapData, mines: readonly Mine[], colors: string[], onJump: (x: number, z: number) => void);
    /** view: 画面の四隅が指す海の位置(世界座標)。selected: 選んでいる艦(白く縁取る) */
    draw(now: number, ships: readonly Ship[], view: {
        x: number;
        z: number;
    }[], selected: ReadonlySet<number>, cells?: readonly {
        kind: number;
        x: number;
        z: number;
        r: number;
        s: number;
        age: number;
        life: number;
    }[]): void;
}

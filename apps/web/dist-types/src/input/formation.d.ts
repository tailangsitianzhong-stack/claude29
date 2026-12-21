/**
 * 隊形の計算(画面には触らない純粋な関数。input/formation.test.ts で確かめる)。docs/r3-controls.md
 *
 * 向きの約束は sim と同じ: 向き h は (cos h, sin h) の方向。座標は sim の世界座標(0..N)。
 */
export type FormationKind = "line" | "column" | "wedge" | "ring";
export declare const FORMATIONS: {
    kind: FormationKind;
    name: string;
}[];
/** 隊形を組む艦。len は船体の長さ、r は通るのに要る半径(sim の navR) */
export interface Unit {
    id: number;
    x: number;
    z: number;
    h: number;
    len: number;
    r: number;
}
export interface Slot {
    id: number;
    x: number;
    z: number;
    h: number;
}
export interface P {
    x: number;
    z: number;
}
/** 横に並ぶときの最小の間隔(艦の中心どうし) */
export declare const abreastGap: (us: readonly Unit[]) => number;
/** 縦に並ぶときの最小の間隔 */
export declare const columnGap: (us: readonly Unit[]) => number;
/** 角度を -π..π に */
export declare function wrap(a: number): number;
/**
 * 線 a→b に隊形を組む。
 * - 横陣・楔形・輪形: 線に直角で、艦隊の今いる側から見て向こう向き(線を越えて進む向き)。
 * - 縦陣: 線に沿って a→b の向き。先頭は b の側。
 * 線が短すぎるとき(タップだけ)は、艦隊の重心からその点へ向かう向きを使い、最小の間隔で並べる。
 * 艦の割り当ては、線の方向へ投影した順(交差しにくい)。輪形は近い順。
 */
export declare function formation(kind: FormationKind, units: readonly Unit[], a: P, b: P): Slot[];
/**
 * 矢印の命令: つかんだ艦 lead が tip へ、向き h で着く。ほかの選んだ艦は lead との位置関係を保ったまま、
 * 艦隊の向きの変わりぶんだけ回す。広がりすぎているときは縮める(sim の groupTargets と同じ考え)。
 */
export declare function arrowOrders(units: readonly Unit[], leadId: number, tip: P, h: number): Slot[];

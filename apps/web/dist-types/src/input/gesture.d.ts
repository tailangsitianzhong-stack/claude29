/**
 * 指の動きを「操作」に読み替える状態機械(画面にもカメラにも触らない。input/gesture.test.ts で確かめる)。
 *
 * 1 本指:
 *  - 自艦の上で押して動かす … 矢印(離すと矢印の先へ、矢印の向きで着く)。始点の近くで離すと取り消し
 *  - 海の上で押して動かす   … カメラを動かす(この状態機械は何もしない)
 *  - 350ms 押し続けてから動かす … 範囲選択の四角
 *  - 展開モードで押して動かす … 隊形の線を引く
 *  - 短く離す … タップ(300ms 以内に近くをもう一度 → ダブルタップ)
 * 2 本指: していた操作を取り消して、カメラに任せる(全部の指が離れるまで)。
 * 長押しの判定は tick(t) で行う(指が止まっていると pointermove が来ないため)。
 */
export type GestureEvent = {
    t: "tap";
    x: number;
    y: number;
    ship: number | null;
    double: boolean;
} | {
    t: "arrowStart";
    ship: number;
    x: number;
    y: number;
} | {
    t: "arrowMove";
    x: number;
    y: number;
} | {
    t: "arrowEnd";
    x: number;
    y: number;
    cancel: boolean;
} | {
    t: "boxStart";
    x: number;
    y: number;
} | {
    t: "boxMove";
    x0: number;
    y0: number;
    x: number;
    y: number;
} | {
    t: "boxEnd";
    x0: number;
    y0: number;
    x: number;
    y: number;
    cancel: boolean;
} | {
    t: "lineStart";
    x: number;
    y: number;
} | {
    t: "lineMove";
    x0: number;
    y0: number;
    x: number;
    y: number;
} | {
    t: "lineEnd";
    x0: number;
    y0: number;
    x: number;
    y: number;
    cancel: boolean;
} | {
    t: "lock";
    on: boolean;
};
export interface GestureOptions {
    slop: number;
    longMs: number;
    tapMs: number;
    doubleMs: number;
    doubleDist: number;
    cancelDist: number;
}
export declare const DEFAULT_GESTURE: GestureOptions;
export interface GestureHost {
    /** 指の下の自艦(なければ null) */
    pickOwn(x: number, y: number): number | null;
    /** 展開モード(線を引く)か */
    deploying(): boolean;
    emit(e: GestureEvent): void;
}
export declare class Gesture {
    private host;
    private o;
    private s;
    private down;
    private lastTap;
    private locked;
    constructor(host: GestureHost, o?: GestureOptions);
    get state(): string;
    private lock;
    pointerDown(id: number, x: number, y: number, t: number, button?: number): void;
    pointerMove(id: number, x: number, y: number, t: number): void;
    pointerUp(id: number, x: number, y: number, t: number): void;
    /** 指がシステムに取られた(着信・通知など) */
    pointerCancel(id: number): void;
    /** 毎フレーム: 長押しの判定 */
    tick(t: number): void;
    /** していた操作を取り消す(2 本目の指など) */
    private abort;
    private reset;
}
/** 矢印の先: 指より少し上(指で隠れないように)。動かした距離に応じて 0 → off px */
export declare function arrowTip(x0: number, y0: number, x: number, y: number, off?: number): {
    x: number;
    y: number;
};

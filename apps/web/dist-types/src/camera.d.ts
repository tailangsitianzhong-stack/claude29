import * as THREE from "three";
/**
 * 俯瞰カメラ(注視点・距離・向き・角度)。
 * 1 本指: 海をつかんで動かす(離したあと少し慣性)。2 本指: ピンチで拡大縮小、ひねりで回転、平行移動。
 * マウス: ドラッグで移動、右ドラッグで回転、ホイールで拡大縮小(パソコンでの確認用)。
 * 調整値は URL(?inertia=0.92 など)で変えられる(docs/00-plan.md §7.2)。
 */
export declare const PITCHES: {
    name: string;
    v: number;
}[];
export declare class CameraRig {
    readonly camera: THREE.PerspectiveCamera;
    private el;
    target: THREE.Vector3;
    dist: number;
    yaw: number;
    pitch: number;
    pitchGoal: number;
    minDist: number;
    maxDist: number;
    limit: number;
    private ptr;
    private vel;
    private lastMove;
    private ray;
    private inertia;
    /** 動かし中か(タップ判定などで使う) */
    moved: boolean;
    private _lock;
    /** 1 本指でカメラを動かさない(矢印・四角・線を引いている間)。2 本指は効く */
    get lock(): boolean;
    set lock(v: boolean);
    constructor(camera: THREE.PerspectiveCamera, el: HTMLElement);
    /** 画面の点が指す海面(y = 0)の位置 */
    groundAt(px: number, py: number, out?: THREE.Vector3): THREE.Vector3 | null;
    private down;
    private move;
    private up;
    zoom(k: number): void;
    /** 毎フレーム: 慣性、角度のなめらかな変化 */
    update(dt: number): void;
    apply(): void;
}

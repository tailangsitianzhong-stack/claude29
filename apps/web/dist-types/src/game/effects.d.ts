import * as THREE from "three";
import { type Shell, type SimEvent } from "@fleet/sim";
export declare class Effects {
    readonly points: THREE.Points;
    private pos;
    private size;
    private col;
    private ps;
    private half;
    private rs;
    /** 画面の端に出た音の代わりに、画面に映っているかどうかで粒子を減らす */
    budget: number;
    constructor(half: number);
    private rnd;
    private add;
    /** sim の 1 刻みで起きたこと */
    onEvents(ev: readonly SimEvent[], seaY: (x: number, z: number) => number): void;
    /** 傷ついた艦の煙(体力が少ないほど濃く、火も出る)。見た目だけなので Math.random でよい */
    smoke(x: number, y: number, z: number, fire: boolean): void;
    splash(x: number, z: number, y: number, k: number): void;
    /** 毎フレーム。shells は飛んでいる砲弾(tick 間は alpha で補間)。tickNow は sim の刻み(小数を含む) */
    update(dt: number, shells: readonly Shell[], tickNow: number): void;
}

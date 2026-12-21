/**
 * 波の定義(ゲルストナー波 4 本)。GPU(water.ts のシェーダ)と CPU(艦の揺れ)で同じ式を使う。
 * 海況 0〜8 と風向から、波ごとの向き・波数・角速度・振幅を決める。振幅は波長に比例(傾きを一定に)。
 * docs/r1-sea.md
 */
export interface Wave {
    dx: number;
    dz: number;
    k: number;
    w: number;
    a: number;
}
/** 海況 → 振幅の係数(0 でも少しは揺れる) */
export declare function ampK(sea: number): number;
export declare function buildWaves(sea: number, windAngle: number, out?: Wave[]): Wave[];
/** 水平のずれも含めた波面の高さ。(x, z) の真下の水面。水平のずれは 2 回の反復で逆算する */
export declare function waveHeight(waves: readonly Wave[], x: number, z: number, t: number): number;
/** 艦の姿勢: 位置の高さ、船首方向(yaw)に対するピッチとロール */
export declare function waveTilt(waves: readonly Wave[], x: number, z: number, yaw: number, len: number, beam: number, t: number): {
    y: number;
    pitch: number;
    roll: number;
};
export declare const SEA_NAMES: string[];

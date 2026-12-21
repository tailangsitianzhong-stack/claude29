/**
 * 決定論の数学。sim では Math.sin / cos / atan2 / pow / exp / log / hypot / random を使わない
 * (端末の JS エンジンで結果が違うことがあるため。四則演算と Math.sqrt / floor / round / abs / min / max は IEEE で同じ)。
 * ここの関数は四則演算だけでできている。精度は 1e-6 程度(ゲームには十分)。
 */
export declare const PI = 3.141592653589793;
export declare const TAU = 6.283185307179586;
/** 角度を (-π, π] に */
export declare function wrapAngle(a: number): number;
/** sin(x)。範囲を [-π/2, π/2] に寄せてから多項式(11 次まで) */
export declare function dsin(x: number): number;
export declare function dcos(x: number): number;
export declare function datan2(y: number, x: number): number;
export declare function dlen(x: number, y: number): number;
export declare function clamp(v: number, lo: number, hi: number): number;

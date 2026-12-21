/**
 * 決定論の数学。sim では Math.sin / cos / atan2 / pow / exp / log / hypot / random を使わない
 * (端末の JS エンジンで結果が違うことがあるため。四則演算と Math.sqrt / floor / round / abs / min / max は IEEE で同じ)。
 * ここの関数は四則演算だけでできている。精度は 1e-6 程度(ゲームには十分)。
 */
export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
const HALF_PI = 1.5707963267948966;

/** 角度を (-π, π] に */
export function wrapAngle(a: number): number {
  a = a - TAU * Math.floor((a + PI) / TAU);
  return a === -PI ? PI : a;
}

/** sin(x)。範囲を [-π/2, π/2] に寄せてから多項式(11 次まで) */
export function dsin(x: number): number {
  x = wrapAngle(x);
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  const x2 = x * x;
  return x * (1 + x2 * (-1 / 6 + x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800 + x2 / 6227020800))))));
}

export function dcos(x: number): number {
  return dsin(x + HALF_PI);
}

/** atan(x)。|x| ≤ 1 に寄せ、さらに半角で縮めてから級数 */
function datan(x: number): number {
  let neg = false, inv = false;
  if (x < 0) { x = -x; neg = true; }
  if (x > 1) { x = 1 / x; inv = true; }
  // atan(x) = 2 atan(x / (1 + sqrt(1 + x²))) で x を小さくする(2 回)
  let k = 1;
  for (let i = 0; i < 2; i++) { x = x / (1 + Math.sqrt(1 + x * x)); k *= 2; }
  const x2 = x * x;
  let r = x * (1 + x2 * (-1 / 3 + x2 * (1 / 5 + x2 * (-1 / 7 + x2 * (1 / 9 + x2 * (-1 / 11 + x2 / 13))))));
  r *= k;
  if (inv) r = HALF_PI - r;
  return neg ? -r : r;
}

export function datan2(y: number, x: number): number {
  if (x > 0) return datan(y / x);
  if (x < 0) return y >= 0 ? datan(y / x) + PI : datan(y / x) - PI;
  if (y > 0) return HALF_PI;
  if (y < 0) return -HALF_PI;
  return 0;
}

export function dlen(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

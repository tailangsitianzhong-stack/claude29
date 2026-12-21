import * as THREE from "three";
import { LAND, SHOAL, type MapData } from "@fleet/sim";

/**
 * 島のメッシュと、水面に渡す「岸」のテクスチャ。
 * 1 u = 1 マスの陸を 4 倍の細かさ(S)に引き伸ばし、ぼかして、少し揺らして、しきい値で切る → 滑らかで自然な海岸線。
 * そこから符号つきの距離(陸の中は +、海は −)を作り、島の高さ(海岸線でちょうど 0)・水面の岸の距離・浅瀬の滑らかな分布に使う。
 * 見た目の陸は sim の陸よりわずかに小さくなる向き(しきい値 0.45)に寄せてあり、艦が見た目の岸に乗り上げない。
 */
const S = 4;
const THRESH = 0.45;

function boxBlur(src: Float32Array, W: number, r: number, passes: number): Float32Array {
  let a: Float32Array = src, b: Float32Array = new Float32Array(src.length);
  const win = 2 * r + 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < W; y++) { // 横
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[y * W + Math.min(W - 1, Math.max(0, k))]!;
      for (let x = 0; x < W; x++) {
        b[y * W + x] = sum / win;
        sum += a[y * W + Math.min(W - 1, x + r + 1)]! - a[y * W + Math.max(0, x - r)]!;
      }
    }
    [a, b] = [b, a];
    for (let x = 0; x < W; x++) { // 縦
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[Math.min(W - 1, Math.max(0, k)) * W + x]!;
      for (let y = 0; y < W; y++) {
        b[y * W + x] = sum / win;
        sum += a[Math.min(W - 1, y + r + 1) * W + x]! - a[Math.max(0, y - r) * W + x]!;
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/** 面取り距離変換(画素単位)。on = 距離 0 の画素 */
function edt(on: Uint8Array, W: number): Float32Array {
  const INF = 1e9, D = Math.SQRT2;
  const d = new Float32Array(W * W);
  for (let i = 0; i < d.length; i++) d[i] = on[i] ? 0 : INF;
  const g = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= W ? INF : d[y * W + x]!);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    d[i] = Math.min(d[i]!, g(x - 1, y) + 1, g(x, y - 1) + 1, g(x - 1, y - 1) + D, g(x + 1, y - 1) + D);
  }
  for (let y = W - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x;
    d[i] = Math.min(d[i]!, g(x + 1, y) + 1, g(x, y + 1) + 1, g(x + 1, y + 1) + D, g(x - 1, y + 1) + D);
  }
  return d;
}

const hash = (x: number, z: number) => { const v = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return v - Math.floor(v); };
/** 滑らかな値ノイズ(格子の間を 5 次式でつなぐ) */
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function buildTerrain(m: MapData): { mesh: THREE.Mesh; shoreTex: THREE.DataTexture } {
  const N = m.size, W = N * S;
  // 1. 陸のマスを S 倍に引き伸ばし、ぼかし、岸を揺らして、しきい値で切る
  const mask = new Float32Array(W * W), shoalMask = new Float32Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const c = m.cells[Math.floor(y / S) * N + Math.floor(x / S)]!;
    mask[y * W + x] = c === LAND ? 1 : 0;
    shoalMask[y * W + x] = c === LAND ? 1 : c === SHOAL ? 1 : 0;
  }
  const blur = boxBlur(mask, W, 2, 3);
  const land = new Uint8Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const wob = (vnoise(x / S * 0.9, y / S * 0.9) - 0.5) * 0.22 + (vnoise(x / S * 2.7 + 9, y / S * 2.7) - 0.5) * 0.1;
    land[y * W + x] = blur[y * W + x]! + wob > THRESH ? 1 : 0;
  }
  // 2. 符号つき距離(u): 陸の中 +、海 −
  const sea = new Uint8Array(W * W);
  for (let i = 0; i < sea.length; i++) sea[i] = land[i] ? 0 : 1;
  const dOut = edt(land, W), dIn = edt(sea, W);
  const sd = new Float32Array(W * W);
  for (let i = 0; i < sd.length; i++) sd[i] = land[i] ? (dIn[i]! - 0.5) / S : -(dOut[i]! - 0.5) / S;
  const sdAt = (x: number, y: number) => sd[Math.min(W - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))]!;

  // 3. 島のメッシュ: 1 u あたり 2 × 2 の格子、海岸から 2.5 u までの範囲だけ
  const R = 2, M = N * R;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const vmap = new Map<number, number>();
  const sand = new THREE.Color(0xdccf9f), grass = new THREE.Color(0x628d3e), dark = new THREE.Color(0x3d6330), rock = new THREE.Color(0x8c897f), c = new THREE.Color();
  const heightAt = (s: number, wx: number, wz: number) => {
    if (s <= 0) return Math.max(-1.2, s * 0.7);
    const n = 0.8 + vnoise(wx * 0.35, wz * 0.35) * 0.45;
    return Math.min(s, 1) * 0.3 + Math.pow(Math.max(s - 0.6, 0), 0.8) * 0.6 * n;
  };
  const vert = (gx: number, gz: number) => {
    const key = gz * (M + 1) + gx;
    let v = vmap.get(key);
    if (v !== undefined) return v;
    const wx = gx / R, wz = gz / R;
    const s = sdAt(Math.round(wx * S), Math.round(wz * S));
    const h = heightAt(s, wx, wz);
    pos.push(wx - N / 2, h, wz - N / 2);
    if (h < 0.3) c.copy(sand);
    else if (h < 2.4) c.copy(sand).lerp(grass, Math.min(1, (h - 0.3) / 0.6)).lerp(dark, Math.min(1, Math.max(0, (h - 0.9) / 1.5)) * 0.8);
    else c.copy(dark).lerp(rock, Math.min(1, (h - 2.4) / 1.5));
    c.offsetHSL(0, 0, (vnoise(wx * 1.3, wz * 1.3) - 0.5) * 0.08 + (hash(gx, gz) - 0.5) * 0.02);
    col.push(c.r, c.g, c.b);
    vmap.set(key, (v = pos.length / 3 - 1));
    return v;
  };
  const near = (gx: number, gz: number) => sdAt(Math.round((gx / R) * S), Math.round((gz / R) * S)) > -2.5;
  for (let gz = 0; gz < M; gz++) for (let gx = 0; gx < M; gx++) {
    if (!near(gx, gz) && !near(gx + 1, gz) && !near(gx, gz + 1) && !near(gx + 1, gz + 1)) continue;
    const a = vert(gx, gz), b = vert(gx + 1, gz), cc = vert(gx + 1, gz + 1), d = vert(gx, gz + 1);
    // 斜めの向きは高さの差が小さいほうへ(海岸線がきれいに切れる)
    const ha = pos[a * 3 + 1]!, hb = pos[b * 3 + 1]!, hc = pos[cc * 3 + 1]!, hd = pos[d * 3 + 1]!;
    if (Math.abs(ha - hc) <= Math.abs(hb - hd)) idx.push(a, d, cc, a, cc, b);
    else idx.push(a, d, b, b, d, cc);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));

  // 4. 水面用: R = 海岸線までの距離(0〜8 u)、G = 浅瀬(ぼかして滑らかに)。S 倍の細かさ
  const shoal = boxBlur(shoalMask, W, 6, 3);
  const data = new Uint8Array(W * W * 4);
  for (let i = 0; i < W * W; i++) {
    const out = land[i] ? 0 : Math.min(1, ((dOut[i]! - 0.5) / S) / 8);
    data[i * 4] = Math.round(Math.max(0, out) * 255);
    data[i * 4 + 1] = Math.round(Math.min(1, shoal[i]! * 1.15) * 255);
    data[i * 4 + 3] = 255;
  }
  const shoreTex = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
  shoreTex.magFilter = THREE.LinearFilter; shoreTex.minFilter = THREE.LinearFilter; shoreTex.generateMipmaps = false;
  shoreTex.needsUpdate = true;
  return { mesh, shoreTex };
}

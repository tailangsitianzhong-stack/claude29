import * as THREE from "three";
import { LAND, SHOAL, type MapData } from "@fleet/sim";

/**
 * 島のメッシュ(陸と岸のマスだけ、1 u の格子の角に高さを置く)と、水面に渡す「岸までの距離」のテクスチャ。
 * 世界の座標: sim の (x, z) から size/2 を引いて、原点をマップの中央にする。
 */
export function buildTerrain(m: MapData): { mesh: THREE.Mesh; shoreTex: THREE.DataTexture } {
  const N = m.size;
  // 陸の中での、海までの距離(内陸ほど高く)
  const inland = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) inland[i] = m.cells[i] === LAND ? 1e9 : 0;
  const at = (x: number, z: number) => (x < 0 || z < 0 || x >= N || z >= N ? 1e9 : inland[z * N + x]!);
  for (let pass = 0; pass < 2; pass++)
    for (let k = 0; k < N * N; k++) {
      const i = pass ? N * N - 1 - k : k, x = i % N, z = (i - x) / N, s = pass ? 1 : -1;
      if (inland[i] === 0) continue;
      inland[i] = Math.min(inland[i]!, at(x + s, z) + 1, at(x, z + s) + 1, at(x + s, z + s) + 1.414, at(x - s, z + s) + 1.414);
    }
  const hash = (x: number, z: number) => { const v = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return v - Math.floor(v); };
  const cellH = (x: number, z: number) => {
    if (x < 0 || z < 0 || x >= N || z >= N) return -1.2;
    const i = z * N + x, c = m.cells[i]!;
    if (c === LAND) return 0.35 + Math.min(6, Math.pow(inland[i]!, 0.8) * 0.55) * (0.75 + hash(x, z) * 0.5);
    return c === SHOAL ? -0.35 : -1.2;
  };
  // 角 (x, z) の高さ = まわり 4 マスの平均
  const corner = (x: number, z: number) => (cellH(x - 1, z - 1) + cellH(x, z - 1) + cellH(x - 1, z) + cellH(x, z)) / 4;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const vmap = new Map<number, number>();
  const sand = new THREE.Color(0xd9c89a), grass = new THREE.Color(0x5f8a3c), dark = new THREE.Color(0x3f6430), rock = new THREE.Color(0x8a877d), c = new THREE.Color();
  const vert = (x: number, z: number) => {
    const key = z * (N + 1) + x;
    let v = vmap.get(key);
    if (v !== undefined) return v;
    const h = corner(x, z);
    pos.push(x - N / 2, h, z - N / 2);
    if (h < 0.45) c.copy(sand);
    else if (h < 2.4) c.copy(grass).lerp(dark, Math.min(1, (h - 0.45) / 1.9) * 0.8);
    else c.copy(dark).lerp(rock, Math.min(1, (h - 2.4) / 1.5));
    c.offsetHSL(0, 0, (hash(x, z) - 0.5) * 0.06);
    col.push(c.r, c.g, c.b);
    vmap.set(key, (v = pos.length / 3 - 1));
    return v;
  };
  for (let z = 0; z < N; z++)
    for (let x = 0; x < N; x++) {
      // 陸か、陸の隣のマスだけ(岸の斜面を作る)
      let near = false;
      for (let dz = -1; dz <= 1 && !near; dz++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, zz = z + dz; if (xx >= 0 && zz >= 0 && xx < N && zz < N && m.cells[zz * N + xx] === LAND) { near = true; break; } }
      if (!near) continue;
      const a = vert(x, z), b = vert(x + 1, z), cc = vert(x + 1, z + 1), d = vert(x, z + 1);
      idx.push(a, d, b, b, d, cc);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));

  // 水面用: R = 陸までの距離(0〜8 u を 0〜255)、G = 浅瀬
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    data[i * 4] = Math.round(Math.min(1, m.distLand[i]! / 8) * 255);
    data[i * 4 + 1] = m.cells[i] === SHOAL ? 255 : m.cells[i] === LAND ? 128 : 0;
    data[i * 4 + 3] = 255;
  }
  const shoreTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  shoreTex.magFilter = THREE.LinearFilter; shoreTex.minFilter = THREE.LinearFilter;
  shoreTex.needsUpdate = true;
  return { mesh, shoreTex };
}

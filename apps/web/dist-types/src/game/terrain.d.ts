import * as THREE from "three";
import { type MapData } from "@fleet/sim";
/**
 * 島のメッシュ(陸と岸のマスだけ、1 u の格子の角に高さを置く)と、水面に渡す「岸までの距離」のテクスチャ。
 * 世界の座標: sim の (x, z) から size/2 を引いて、原点をマップの中央にする。
 */
export declare function buildTerrain(m: MapData): {
    mesh: THREE.Mesh;
    shoreTex: THREE.DataTexture;
};

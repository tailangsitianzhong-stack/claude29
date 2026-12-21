import * as THREE from "three";
import { type MapData } from "@fleet/sim";
export declare function buildTerrain(m: MapData): {
    mesh: THREE.Mesh;
    shoreTex: THREE.DataTexture;
};

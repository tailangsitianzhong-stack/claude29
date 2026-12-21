import * as THREE from "three";
import { type Wave } from "./waves";
export interface WaterQuality {
    rings: number;
    sectors: number;
    clouds: number;
    detail: number;
}
export declare class Water {
    mesh: THREE.Mesh;
    readonly mat: THREE.ShaderMaterial;
    private wv;
    private amps;
    private q;
    constructor(sunDir: THREE.Vector3, q: WaterQuality);
    setShore(tex: THREE.Texture, size: number): void;
    setQuality(q: WaterQuality): void;
    update(waves: readonly Wave[], sea: number, t: number, target: THREE.Vector3, cam: THREE.Vector3): void;
}

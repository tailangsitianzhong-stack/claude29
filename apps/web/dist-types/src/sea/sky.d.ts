import * as THREE from "three";
/** カメラに追従する空のドーム。地平線の色は水面の遠景(フォグ)と同じ。 */
export declare class Sky {
    sunDir: THREE.Vector3;
    readonly mesh: THREE.Mesh;
    readonly mat: THREE.ShaderMaterial;
    constructor(sunDir: THREE.Vector3, clouds: number);
    setClouds(n: number): void;
}

import * as THREE from "three";
export declare class Rain {
    readonly mesh: THREE.LineSegments;
    private mat;
    constructor();
    update(t: number, cam: THREE.Vector3, intensity: number, windDir: number): void;
}

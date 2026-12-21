import * as THREE from "three";
import { ENV } from "./env";
import { SKY_CHUNK } from "./glsl";

/** カメラに追従する空のドーム。地平線の色は水面の遠景(フォグ)と同じ。 */
export class Sky {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  constructor(public sunDir: THREE.Vector3, clouds: number) {
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      defines: { CLOUDS: clouds },
      uniforms: { uSunDir: { value: sunDir }, uTime: { value: 0 }, ...ENV },
      vertexShader: "varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z = gl_Position.w; }",
      fragmentShader: `varying vec3 vD; ${SKY_CHUNK}
        void main(){ vec3 d = normalize(vD); vec3 c = d.y < 0. ? HORIZON : skyWithClouds(d); gl_FragColor = vec4(c,1.); }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 12), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }
  setClouds(n: number): void { this.mat.defines.CLOUDS = n; this.mat.needsUpdate = true; }
}

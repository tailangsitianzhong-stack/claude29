import * as THREE from "three";

/**
 * 雨: カメラのまわりの箱の中に落ちる線(頂点シェーダで位置を決めるので CPU は何もしない)。
 * 強さ(0〜1)で、描く本数と濃さが変わる。風の向きに少し斜めに落ちる。
 */
const N = 2400;
export class Rain {
  readonly mesh: THREE.LineSegments;
  private mat: THREE.ShaderMaterial;
  constructor() {
    const pos = new Float32Array(N * 2 * 3), seed = new Float32Array(N * 2 * 4);
    for (let i = 0; i < N; i++) {
      const a = Math.random(), b = Math.random(), c = Math.random(), d = Math.random();
      for (let k = 0; k < 2; k++) {
        seed.set([a, b, c, k], (i * 2 + k) * 4);
        pos.set([0, 0, 0], (i * 2 + k) * 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uWind: { value: new THREE.Vector2() }, uBox: { value: 46 }, uAlpha: { value: 0 }, uFade: { value: 0 } },
      vertexShader: `attribute vec4 aSeed; uniform vec3 uCam; uniform float uTime, uBox, uFade; uniform vec2 uWind; varying float vA;
        void main(){
          float speed = 26. + aSeed.z*10.;
          vec3 p = vec3(aSeed.x, 0., aSeed.y) * uBox*2.;
          float fall = mod(aSeed.z*100. - uTime*speed, 40.);
          p.y = fall;
          p.xz += uWind * (40. - fall) * .35;
          vec3 c = uCam;
          p.x = mod(p.x - c.x + uBox, uBox*2.) - uBox + c.x;
          p.z = mod(p.z - c.z + uBox, uBox*2.) - uBox + c.z;
          vec3 tail = vec3(uWind.x, 1., uWind.y) * (aSeed.w < .5 ? 0. : -.9);
          vec3 w = p - tail * vec3(.35,-1.,.35);
          vec4 mv = viewMatrix * vec4(w, 1.);
          gl_Position = projectionMatrix * mv;
          vA = (aSeed.w < .5 ? .1 : .5) * (1. - smoothstep(20., 70., -mv.z)) * (.5 + .5*aSeed.x);
        }`,
      fragmentShader: "varying float vA; uniform float uAlpha; void main(){ gl_FragColor = vec4(.78,.86,.95, vA*uAlpha); }",
    });
    this.mesh = new THREE.LineSegments(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7;
    this.mesh.visible = false;
  }
  update(t: number, cam: THREE.Vector3, intensity: number, windDir: number): void {
    this.mesh.visible = intensity > 0.03;
    if (!this.mesh.visible) return;
    const u = this.mat.uniforms;
    u.uTime!.value = t; u.uCam!.value.copy(cam);
    u.uWind!.value.set(Math.cos(windDir) * 0.5, Math.sin(windDir) * 0.5);
    u.uAlpha!.value = Math.min(1, intensity * 1.3);
    this.mesh.geometry.setDrawRange(0, Math.floor(N * Math.min(1, 0.25 + intensity)) * 2);
  }
}

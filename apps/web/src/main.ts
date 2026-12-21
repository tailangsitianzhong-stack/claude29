import * as THREE from "three";

// R0: 空の海を出す土台。波・空・艦は R1 以降(docs/00-plan.md §8)。
const q = new URLSearchParams(location.search);
const debug = q.has("debug");
const canvas = document.getElementById("c") as HTMLCanvasElement;
const verEl = document.getElementById("ver")!;
const dbgEl = document.getElementById("debug")!;
verEl.textContent = `艦隊RTS ${__BUILD__}`;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
const maxDpr = Number(q.get("dpr")) || 2;
let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a2038);
scene.fog = new THREE.Fog(0x0a2038, 60, 260);
const camera = new THREE.PerspectiveCamera(50, 2, 0.5, 600);
camera.position.set(0, 42, 52);
camera.lookAt(0, 0, 0);

// 仮の海面: 遠くほど明るい水色、ゆっくり動く縞(本物の波は R1)
const sea = new THREE.Mesh(
  new THREE.PlaneGeometry(800, 800, 1, 1).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 } },
    vertexShader: "varying vec3 w; void main(){ vec4 p = modelMatrix*vec4(position,1.0); w = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }",
    fragmentShader: `varying vec3 w; uniform float t;
      void main(){
        float d = length(w.xz - cameraPosition.xz);
        float s = sin(w.x*.35 + t*.8) * sin(w.z*.3 - t*.6) * .5 + .5;
        vec3 deep = vec3(.02,.15,.26), shallow = vec3(.06,.38,.5);
        vec3 c = mix(deep, shallow, s*.35 + smoothstep(0.,300.,d)*.35);
        gl_FragColor = vec4(c, 1.);
      }`,
  }),
);
scene.add(sea);

function resize(): void {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 200));
resize();

// バックグラウンドから戻ったとき WebGL が失われていたら描き直す(スマホで起こる)
let lost = false;
canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; });
canvas.addEventListener("webglcontextrestored", () => { lost = false; resize(); });

// 画面のピンチ・引っぱって更新・長押しメニューがゲームの操作を邪魔しないようにする
for (const ev of ["gesturestart", "gesturechange", "contextmenu"]) document.addEventListener(ev, (e) => e.preventDefault());
document.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });

// フレーム時間の計測。遅いときは解像度を下げる(下限 1)
let frames = 0, acc = 0, fps = 0, ms = 0, lastAdapt = 0, prev = performance.now();
function loop(now: number): void {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  if (lost) return;
  (sea.material as THREE.ShaderMaterial).uniforms.t!.value = now / 1000;
  camera.position.x = Math.sin(now / 9000) * 6;
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
  frames++; acc += dt; ms += dt * 1000;
  if (acc >= 1) {
    fps = frames / acc; ms = ms / frames; frames = 0; acc = 0;
    if (now - lastAdapt > 3000 && fps < 24 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); resize(); lastAdapt = now; }
    if (debug) {
      const i = renderer.info.render;
      dbgEl.textContent = `fps ${fps.toFixed(0)}  ${ms.toFixed(1)}ms\ndpr ${dpr.toFixed(2)}  ${canvas.width}x${canvas.height}\ncalls ${i.calls}  tris ${i.triangles}\nGL ${renderer.capabilities.isWebGL2 ? "2" : "1"}`;
    }
  }
}
requestAnimationFrame(loop);

// ホーム画面追加用のサービスワーカー(本番だけ)
if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js").catch(() => {});

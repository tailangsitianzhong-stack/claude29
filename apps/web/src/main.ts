import * as THREE from "three";
import { CameraRig, PITCHES } from "./camera";
import { Sky } from "./sea/sky";
import { Water, type WaterQuality } from "./sea/water";
import { SEA_NAMES, buildWaves, waveTilt } from "./sea/waves";
import { buildPanel } from "./ui";

// R1: 海(波・空・水面・カメラ・画質)。docs/r1-sea.md
const q = new URLSearchParams(location.search);
const debug = q.has("debug");
const canvas = document.getElementById("c") as HTMLCanvasElement;
document.getElementById("ver")!.textContent = `艦隊RTS ${__BUILD__}`;
const dbgEl = document.getElementById("debug")!;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });

interface Preset extends WaterQuality { name: string; dpr: number }
const PRESETS: Preset[] = [
  { name: "低", rings: 44, sectors: 72, clouds: 0, detail: 0, dpr: 1 },
  { name: "中", rings: 60, sectors: 112, clouds: 1, detail: 1, dpr: 1.5 },
  { name: "高", rings: 80, sectors: 160, clouds: 2, detail: 1, dpr: 2 },
];
let qi = Math.max(0, PRESETS.findIndex((p) => p.name === q.get("q"))); if (!q.has("q")) qi = 1;
let dpr = Math.min(window.devicePixelRatio || 1, PRESETS[qi]!.dpr);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 2, 0.5, 2000);
const rig = new CameraRig(camera, canvas);
const sunDir = new THREE.Vector3(-0.5, 0.38, -0.55).normalize();
const sky = new Sky(sunDir, PRESETS[qi]!.clouds);
const water = new Water(sunDir, PRESETS[qi]!);
scene.add(sky.mesh, water.mesh);

// 仮の艦(R4 で本物に置き換える)。波に合わせて上下・傾きを計算する確認用。
function boat(len: number, color: number): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(len, 0.7, len * 0.2), new THREE.MeshLambertMaterial({ color }));
  hull.position.y = 0.2;
  const bow = new THREE.Mesh(new THREE.ConeGeometry(len * 0.1, len * 0.16, 4).rotateZ(-Math.PI / 2).rotateX(Math.PI / 4), hull.material);
  bow.position.set(len / 2 + len * 0.06, 0.2, 0);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(len * 0.25, 0.7, len * 0.14), new THREE.MeshLambertMaterial({ color: 0xcfd8dc }));
  cab.position.set(-len * 0.1, 0.9, 0);
  g.add(hull, bow, cab);
  return g;
}
const boats = [
  { m: boat(2.2, 0x6b7a85), len: 2.2, beam: 0.5, x: -4, z: 2, v: 0, yaw: 0.6, r: 0 },
  { m: boat(4.5, 0x56646e), len: 4.5, beam: 0.9, x: 6, z: -5, v: 0, yaw: -1.2, r: 0 },
  { m: boat(9, 0x4a5760), len: 9, beam: 1.8, x: 0, z: -18, v: 0, yaw: 0.2, r: 0 },
  { m: boat(3, 0x7a8a95), len: 3, beam: 0.6, x: 0, z: 0, v: 2.4, yaw: 0, r: 14 },
];
const sunLight = new THREE.DirectionalLight(0xfff3dc, 1.4);
sunLight.position.copy(sunDir).multiplyScalar(50);
scene.add(new THREE.AmbientLight(0xffffff, 1.1), sunLight);
boats.forEach((b) => scene.add(b.m));

// 海況と風向(R6 で天候システムが決める。ここは手で動かして見るだけ)
let seaGoal = Number(q.get("sea") ?? 3), sea = seaGoal;
let wind = THREE.MathUtils.degToRad(Number(q.get("wind") ?? 30));
const waves = buildWaves(sea, wind);

let pi = 1;
buildPanel([
  { label: "海況", value: () => `${Math.round(seaGoal)} ${SEA_NAMES[Math.round(seaGoal)]}`, onMinus: () => (seaGoal = Math.max(0, seaGoal - 1)), onPlus: () => (seaGoal = Math.min(8, seaGoal + 1)) },
  { label: "風向", value: () => `${Math.round(THREE.MathUtils.radToDeg(wind)) % 360}°`, onMinus: () => (wind -= Math.PI / 6), onPlus: () => (wind += Math.PI / 6) },
  { label: "画質", value: () => PRESETS[qi]!.name, onMinus: () => setQuality(qi - 1), onPlus: () => setQuality(qi + 1) },
  { label: "角度", value: () => PITCHES[pi]!.name, onMinus: () => setPitch(pi - 1), onPlus: () => setPitch(pi + 1) },
]);
function setPitch(i: number): void { pi = (i + PITCHES.length) % PITCHES.length; rig.pitchGoal = PITCHES[pi]!.v; }
function setQuality(i: number): void {
  qi = Math.min(PRESETS.length - 1, Math.max(0, i));
  const p = PRESETS[qi]!;
  dpr = Math.min(window.devicePixelRatio || 1, p.dpr);
  water.setQuality(p); sky.setClouds(p.clouds); resize();
}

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

let lost = false;
canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; });
canvas.addEventListener("webglcontextrestored", () => { lost = false; resize(); });
for (const ev of ["gesturestart", "gesturechange", "contextmenu"]) document.addEventListener(ev, (e) => e.preventDefault());
document.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });

// 遅いときは、まず解像度、それでも遅ければ画質を 1 段下げる(3 秒空ける)
let frames = 0, acc = 0, fps = 0, ms = 0, lastAdapt = 0, prev = performance.now(), simT = 0;
function loop(now: number): void {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  if (lost) return;
  simT += dt;
  sea += (seaGoal - sea) * Math.min(1, dt * 0.8);
  buildWaves(sea, wind, waves);
  rig.update(dt);
  for (const b of boats) {
    if (b.v) { b.yaw += (b.v / b.r) * dt; b.x += Math.cos(b.yaw) * b.v * dt; b.z += Math.sin(b.yaw) * b.v * dt; }
    const t = waveTilt(waves, b.x, b.z, b.yaw, b.len, b.beam, simT);
    // 大きい艦ほど揺れにくい
    const damp = 1 / (1 + b.len * 0.12);
    b.m.position.set(b.x, t.y * (0.6 + 0.4 * damp), b.z);
    b.m.rotation.set(0, 0, 0);
    b.m.rotateY(-b.yaw); b.m.rotateZ(t.pitch * damp * 1.6); b.m.rotateX(t.roll * damp * 1.6);
  }
  water.update(waves, sea, simT, rig.target, camera.position);
  sky.mat.uniforms.uTime!.value = simT;
  sky.mesh.position.copy(camera.position);
  renderer.render(scene, camera);
  frames++; acc += dt; ms += dt * 1000;
  if (acc >= 1) {
    fps = frames / acc; ms = ms / frames; frames = 0; acc = 0;
    if (now - lastAdapt > 3000 && fps < 24) {
      if (dpr > 1) { dpr = Math.max(1, dpr - 0.25); resize(); lastAdapt = now; }
      else if (qi > 0) { setQuality(qi - 1); lastAdapt = now; }
    }
    if (debug) {
      const i = renderer.info.render;
      dbgEl.textContent = `fps ${fps.toFixed(0)}  ${ms.toFixed(1)}ms\ndpr ${dpr.toFixed(2)}  ${canvas.width}x${canvas.height}\ncalls ${i.calls}  tris ${i.triangles}\n画質 ${PRESETS[qi]!.name}  距離 ${rig.dist.toFixed(0)}`;
    }
  }
}
requestAnimationFrame(loop);

if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js").catch(() => {});

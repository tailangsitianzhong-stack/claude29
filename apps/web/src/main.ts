import * as THREE from "three";
import { DT, HULL_IDS, HULLS, addShip, clearAt, createWorld, hashState, step, type Command, type Ship, type World } from "@fleet/sim";
import { CameraRig, PITCHES } from "./camera";
import { FleetView } from "./game/fleet";
import { Overlay } from "./game/overlay";
import { buildTerrain } from "./game/terrain";
import { Sky } from "./sea/sky";
import { Water, type WaterQuality } from "./sea/water";
import { SEA_NAMES, buildWaves } from "./sea/waves";
import { buildPanel } from "./ui";

// R2: sim の土台を画面に出す(島・艦・タップで選んでタップで移動)。本格的な操作は R3。docs/r2-sim.md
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
let qi = PRESETS.findIndex((p) => p.name === q.get("q")); if (qi < 0) qi = 1;
let dpr = Math.min(window.devicePixelRatio || 1, PRESETS[qi]!.dpr);

// ---- sim ----
const seed = Number(q.get("seed") ?? 1);
const world: World = createWorld(seed);
const N = world.map.size, HALF = N / 2;
const ME = 0;

function spawnFleet(w: World, owner: number, count: number): void {
  const b = w.map.bases[owner]!;
  // 母港から中央へ向けて並べる
  const toC = Math.atan2(HALF - b.z, HALF - b.x);
  const fx = Math.cos(toC), fz = Math.sin(toC), sx = -fz, sz = fx;
  const have = w.state.ships.filter((s) => s.owner === owner).length;
  for (let i = have; i < have + count; i++) {
    const hull = HULL_IDS[i % 4]!;
    const row = Math.floor(i / 6), col = (i % 6) - 2.5;
    const x = b.x + fx * (6 + row * 6) + sx * col * 4, z = b.z + fz * (6 + row * 6) + sz * col * 4;
    if (!clearAt(w.map, x, z, HULLS[hull].navR, HULLS[hull].deep)) continue;
    addShip(w, owner, hull, x, z, toC);
  }
}
for (let p = 0; p < 4; p++) spawnFleet(world, p, 8);

const pending: Command[] = [];
let selected = new Set<number>();
const mine = () => world.state.ships.filter((s) => s.owner === ME);
const selShips = () => world.state.ships.filter((s) => selected.has(s.id));

// 相手(仮): 25 秒ごとに、全艦をどこかへ動かす
let rndS = seed * 9301 + 49297;
const rnd = () => ((rndS = (rndS * 9301 + 49297) % 233280) / 233280);
function randomOrders(players: number[]): void {
  for (const p of players) {
    const ids = world.state.ships.filter((s) => s.owner === p).map((s) => s.id);
    if (ids.length) pending.push({ t: "move", player: p, ids, x: 24 + rnd() * (N - 48), z: 24 + rnd() * (N - 48), h: null });
  }
}

// ---- 画面 ----
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 2, 0.5, 2000);
const rig = new CameraRig(camera, canvas);
rig.limit = HALF + 10;
const b0 = world.map.bases[ME]!;
rig.target.set(b0.x - HALF + 14, 0, b0.z - HALF + 14);
rig.dist = 42;
const sunDir = new THREE.Vector3(-0.5, 0.38, -0.55).normalize();
const sky = new Sky(sunDir, PRESETS[qi]!.clouds);
const water = new Water(sunDir, PRESETS[qi]!);
const terrain = buildTerrain(world.map);
water.setShore(terrain.shoreTex, N);
const fleet = new FleetView(HALF);
const overlay = new Overlay(HALF);
const sunLight = new THREE.DirectionalLight(0xfff3dc, 1.5);
sunLight.position.copy(sunDir).multiplyScalar(50);
scene.add(sky.mesh, water.mesh, terrain.mesh, fleet.group, overlay.group, new THREE.AmbientLight(0xffffff, 1.0), sunLight);

let seaGoal = Number(q.get("sea") ?? 3), sea = seaGoal;
const wind = THREE.MathUtils.degToRad(Number(q.get("wind") ?? 30));
const waves = buildWaves(sea, wind);

let pi = 1;
buildPanel(
  [
    { label: "海況", value: () => `${Math.round(seaGoal)} ${SEA_NAMES[Math.round(seaGoal)]}`, onMinus: () => (seaGoal = Math.max(0, seaGoal - 1)), onPlus: () => (seaGoal = Math.min(8, seaGoal + 1)) },
    { label: "画質", value: () => PRESETS[qi]!.name, onMinus: () => setQuality(qi - 1), onPlus: () => setQuality(qi + 1) },
    { label: "角度", value: () => PITCHES[pi]!.name, onMinus: () => setPitch(pi - 1), onPlus: () => setPitch(pi + 1) },
  ],
  [
    { label: "全艦選択", onClick: () => { selected = new Set(mine().map((s) => s.id)); } },
    { label: "解除", onClick: () => { selected.clear(); } },
    { label: "全軍ランダム", onClick: () => randomOrders([0, 1, 2, 3]) },
    { label: "300隻", onClick: () => { for (let p = 0; p < 4; p++) spawnFleet(world, p, 75 - world.state.ships.filter((s) => s.owner === p).length); fleet.onTick(world.state.ships); } },
    { label: "母港へ", onClick: () => { rig.target.set(b0.x - HALF + 14, 0, b0.z - HALF + 14); } },
  ],
);
function setPitch(i: number): void { pi = (i + PITCHES.length) % PITCHES.length; rig.pitchGoal = PITCHES[pi]!.v; }
function setQuality(i: number): void {
  qi = Math.min(PRESETS.length - 1, Math.max(0, i));
  const p = PRESETS[qi]!;
  dpr = Math.min(window.devicePixelRatio || 1, p.dpr);
  water.setQuality(p); sky.setClouds(p.clouds); resize();
}

// ---- タップ: 自艦を選ぶ / 海を押して移動(R2 の仮の操作) ----
const tapPick = Number(q.get("pick") ?? 34);
let down: { x: number; y: number; t: number; n: number } | null = null;
let touches = 0;
canvas.addEventListener("pointerdown", (e) => {
  touches++;
  down = touches === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), n: 1 } : null;
});
canvas.addEventListener("pointermove", (e) => {
  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) down = null;
});
const endTouch = (e: PointerEvent) => {
  touches = Math.max(0, touches - 1);
  if (e.type !== "pointerup" || !down || performance.now() - down.t > 450) { if (touches === 0) down = null; return; }
  const d = down; down = null;
  onTap(d.x, d.y);
};
for (const t of ["pointerup", "pointercancel"]) canvas.addEventListener(t, (e) => endTouch(e as PointerEvent));

const v3 = new THREE.Vector3();
function pickShip(px: number, py: number): Ship | null {
  const r = canvas.getBoundingClientRect();
  let best: Ship | null = null, bd = tapPick;
  for (const s of world.state.ships) {
    if (s.owner !== ME) continue;
    const p = fleet.drawn.get(s.id);
    if (!p) continue;
    v3.copy(p).project(camera);
    if (v3.z > 1) continue;
    const sx = r.left + ((v3.x + 1) / 2) * r.width, sy = r.top + ((1 - v3.y) / 2) * r.height;
    const d = Math.hypot(sx - px, sy - py);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
function onTap(px: number, py: number): void {
  const s = pickShip(px, py);
  if (s) { selected = new Set([s.id]); return; }
  if (!selected.size) return;
  const g = rig.groundAt(px, py);
  if (!g) return;
  const x = g.x + HALF, z = g.z + HALF;
  pending.push({ t: "move", player: ME, ids: [...selected], x, z, h: null });
  overlay.showMarker(x, z, clock);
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

// ---- ループ: sim は 10 Hz の固定刻み、画面は補間して描く ----
fleet.onTick(world.state.ships);
let frames = 0, acc = 0, fps = 0, ms = 0, lastAdapt = 0, prev = performance.now(), clock = 0, simAcc = 0;
let simMs = 0, simN = 0, simMax = 0, nextAi = 10;
function loop(now: number): void {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  if (lost) return;
  clock += dt;
  simAcc += dt;
  let steps = 0;
  while (simAcc >= DT && steps < 4) {
    if (world.state.tick / 10 >= nextAi) { randomOrders([1, 2, 3]); nextAi += 25; }
    const a = performance.now();
    step(world, pending.splice(0));
    const d = performance.now() - a;
    simMs += d; simN++; simMax = Math.max(simMax, d);
    fleet.onTick(world.state.ships);
    simAcc -= DT; steps++;
  }
  if (steps === 4) simAcc = 0;
  const alpha = simAcc / DT;
  sea += (seaGoal - sea) * Math.min(1, dt * 0.8);
  buildWaves(sea, wind, waves);
  rig.update(dt);
  fleet.draw(world.state.ships, alpha, waves, clock);
  overlay.update(selShips(), fleet.drawn, clock);
  water.update(waves, sea, clock, rig.target, camera.position);
  sky.mat.uniforms.uTime!.value = clock;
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
      dbgEl.textContent = `fps ${fps.toFixed(0)}  ${ms.toFixed(1)}ms\ndpr ${dpr.toFixed(2)}  ${canvas.width}x${canvas.height}\ncalls ${i.calls}  tris ${i.triangles}\n画質 ${PRESETS[qi]!.name}\n艦 ${world.state.ships.length}  sim ${(simMs / Math.max(1, simN)).toFixed(2)}ms 最大 ${simMax.toFixed(1)}\n刻み ${world.state.tick}  hash ${hashState(world.state).toString(16)}`;
      simMs = 0; simN = 0; simMax = 0;
    }
  }
}
requestAnimationFrame(loop);

// 確認用(Playwright から触る)
(window as unknown as { __fleet: unknown }).__fleet = { world, selected: () => selected, camera, rig, fleet, onTap };

if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js").catch(() => {});

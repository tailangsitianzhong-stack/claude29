import * as THREE from "three";
import { COMBAT, COST, DT, ECON, HULL_IDS, HULLS, addShip, baseTargetId, berthsUsed, canAfford, clearAt, createWorld, dlen, hashState, popCap, popUsed, portTargetId, shipsInMine, spottedEnemies, step, sunElevation, timeOfDay, weatherAt, windAt, type Command, type Ship, type World } from "@fleet/sim";
import { CameraRig, PITCHES } from "./camera";
import { FleetView, OWNER_COLORS } from "./game/fleet";
import { Hud, vibrate } from "./hud/hud";
import { Minimap } from "./hud/minimap";
import { FORMATIONS, arrowOrders, formation, type FormationKind, type P, type Slot, type Unit } from "./input/formation";
import { Gesture, arrowTip, type GestureEvent } from "./input/gesture";
import { aiEconomy } from "./ai";
import { Bars } from "./game/bars";
import { MinesView } from "./game/mines";
import { BasesView } from "./game/bases";
import { Effects } from "./game/effects";
import { Overlay } from "./game/overlay";
import { buildTerrain } from "./game/terrain";
import { ENV } from "./sea/env";
import { Rain } from "./sea/rain";
import { Sky } from "./sea/sky";
import { Water, type WaterQuality } from "./sea/water";
import { SEA_NAMES, buildWaves } from "./sea/waves";
import { buildPanel, showReport } from "./ui";

// 艦隊RTS。R2: sim の土台(docs/r2-sim.md)。R3: 操作と縦画面(docs/r3-controls.md)
const q = new URLSearchParams(location.search);
const debug = q.has("debug");
const canvas = document.getElementById("c") as HTMLCanvasElement;
document.getElementById("ver")!.textContent = `艦隊RTS ${__BUILD__}`;
const dbgEl = document.getElementById("debug")!;

const loadT0 = performance.now();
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
for (let p = 0; p < 4; p++) {
  spawnFleet(world, p, 6);
  // 採掘艦 2 隻(母港のすぐ前)
  const b = world.map.bases[p]!, toC = Math.atan2(HALF - b.z, HALF - b.x);
  for (let k = 0; k < 2; k++) {
    for (let r = 3; r < 12; r += 1.5) {
      const x = b.x + Math.cos(toC + (k ? 0.8 : -0.8)) * r, z = b.z + Math.sin(toC + (k ? 0.8 : -0.8)) * r;
      if (clearAt(world.map, x, z, HULLS.miner.navR, false)) { addShip(world, p, "miner", x, z, toC); break; }
    }
  }
}

const pending: Command[] = [];
let selected = new Set<number>();
const mine = () => world.state.ships.filter((s) => s.owner === ME);
const selShips = () => world.state.ships.filter((s) => selected.has(s.id));

// 相手(仮の AI): 25 秒ごとに、生きている別の勢力の母港へ向けて全艦が進む。近くに敵がいれば、その艦を狙う(R4)
let rndS = seed * 9301 + 49297;
const rnd = () => ((rndS = (rndS * 9301 + 49297) % 233280) / 233280);
const alive = (p: number) => world.state.bases[p]?.alive && world.state.ships.some((s) => s.owner === p);
function randomOrders(players: number[]): void {
  for (const p of players) {
    const ids = world.state.ships.filter((s) => s.owner === p).map((s) => s.id);
    if (ids.length) pending.push({ t: "move", player: p, ids, x: 24 + rnd() * (N - 48), z: 24 + rnd() * (N - 48), h: null });
  }
}
function aiAdvance(players: number[]): void {
  for (const p of players) {
    const foes = world.state.bases.filter((b) => b.alive && b.owner !== p && alive(b.owner));
    const mine = world.state.ships.filter((s) => s.owner === p && !s.target && s.hull !== "miner").map((s) => s.id);
    if (!foes.length || mine.length < 6) continue;
    const b = foes[Math.floor(rnd() * foes.length)]!, own = world.state.bases[p]!;
    const dx = own.x - b.x, dz = own.z - b.z, d = Math.max(1, dlen(dx, dz));
    pending.push({ t: "move", player: p, ids: mine, x: b.x + (dx / d) * 36, z: b.z + (dz / d) * 36, h: null });
  }
}
function aiTargets(players: number[]): void {
  for (const p of players) {
    for (const s of world.state.ships) {
      if (s.owner !== p || s.target !== null || s.goal) continue;
      let best: Ship | null = null, bd = 60;
      for (const o of world.state.ships) {
        if (o.owner === p) continue;
        const d = dlen(o.x - s.x, o.z - s.z);
        if (d < bd) { bd = d; best = o; }
      }
      if (best) pending.push({ t: "attack", player: p, ids: [s.id], target: best.id });
    }
  }
}

// ---- 画面 ----
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 2, 0.5, 2000);
const rig = new CameraRig(camera, canvas);
rig.limit = HALF + 10;
const b0 = world.map.bases[ME]!;
rig.target.set(b0.x - HALF + 14, 0, b0.z - HALF + 14);
rig.dist = window.innerWidth < window.innerHeight ? 56 : 42;
const sunDir = new THREE.Vector3(-0.5, 0.38, -0.55).normalize();
const sky = new Sky(sunDir, PRESETS[qi]!.clouds);
const water = new Water(sunDir, PRESETS[qi]!);
const terrain = buildTerrain(world.map);
water.setShore(terrain.shoreTex, N);
const fleet = new FleetView(HALF);
const overlay = new Overlay(HALF);
const effects = new Effects(HALF);
const basesView = new BasesView(world.state.bases, HALF);
const minesView = new MinesView(world.state.mines, HALF);
const bars = new Bars();
const sunLight = new THREE.DirectionalLight(0xfff3dc, 1.5);
const ambient = new THREE.AmbientLight(0xffffff, 1.0);
const rain = new Rain();
scene.fog = new THREE.FogExp2(0xa8c8dc, 0.0006);
sunLight.position.copy(sunDir).multiplyScalar(50);
scene.add(sky.mesh, water.mesh, terrain.mesh, fleet.group, basesView.group, minesView.group, overlay.group, effects.points, rain.mesh, ambient, sunLight);

// 海況・風・昼夜は sim の天候から(R6)。?sea=3 で手動に固定できる
let seaManual: number | null = q.has("sea") ? Number(q.get("sea")) : null;
let seaGoal = seaManual ?? 3, sea = seaGoal;
let wind = 0.5;
const waves = buildWaves(sea, wind);
let spotted = new Set<number>();
const fowOn = !q.has("nofow");
const visibleShips = (): Ship[] => (fowOn ? world.state.ships.filter((s) => s.owner === ME || spotted.has(s.id)) : world.state.ships);

let pi = 1;
buildPanel(
  [
    { label: "海況", value: () => `${Math.round(seaGoal)} ${SEA_NAMES[Math.round(seaGoal)]}${seaManual === null ? "(自動)" : ""}`, onMinus: () => { seaManual = Math.max(0, seaGoal - 1); }, onPlus: () => { seaManual = Math.min(8, seaGoal + 1); } },
    { label: "画質", value: () => PRESETS[qi]!.name, onMinus: () => setQuality(qi - 1), onPlus: () => setQuality(qi + 1) },
    { label: "角度", value: () => PITCHES[pi]!.name, onMinus: () => setPitch(pi - 1), onPlus: () => setPitch(pi + 1) },
  ],
  [
    { label: "海況 自動", onClick: () => { seaManual = null; } },
    { label: "雨", onClick: () => pending.push({ t: "weather", kind: 0, x: rig.target.x + HALF, z: rig.target.z + HALF }) },
    { label: "霧", onClick: () => pending.push({ t: "weather", kind: 1, x: rig.target.x + HALF, z: rig.target.z + HALF }) },
    { label: "嵐", onClick: () => pending.push({ t: "weather", kind: 2, x: rig.target.x + HALF, z: rig.target.z + HALF }) },
    { label: "晴れ", onClick: () => pending.push({ t: "weather", kind: -1, x: 0, z: 0 }) },
    { label: "全軍ランダム", onClick: () => randomOrders([0, 1, 2, 3]) },
    { label: "300隻", onClick: () => { for (let p = 0; p < 4; p++) spawnFleet(world, p, 75 - world.state.ships.filter((s) => s.owner === p).length); fleet.onTick(world.state.ships); } },
    { label: "計測 10秒", onClick: () => startBench() },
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

// ---- 操作(R3): docs/r3-controls.md ----
const tapPick = Number(q.get("pick") ?? 34);
const dragOff = Number(q.get("dragoff") ?? 40);
const v3 = new THREE.Vector3();
const HULL_SHORT: Record<string, string> = { battleship: "戦", cruiser: "巡", destroyer: "駆", patrol: "哨", miner: "採" };
const HULL_NAME: Record<string, string> = { battleship: "戦艦", cruiser: "巡洋艦", destroyer: "駆逐艦", patrol: "哨戒艇", miner: "採掘艦" };
function screenOf(s: Ship): { x: number; y: number } | null {
  const p = fleet.drawn.get(s.id);
  if (!p) return null;
  v3.copy(p).project(camera);
  if (v3.z > 1) return null;
  const r = canvas.getBoundingClientRect();
  return { x: r.left + ((v3.x + 1) / 2) * r.width, y: r.top + ((1 - v3.y) / 2) * r.height };
}
function pickShip(px: number, py: number, own = true): Ship | null {
  let best: Ship | null = null, bd = tapPick;
  for (const s of own ? mine() : visibleShips().filter((o) => o.owner !== ME)) {
    const p = screenOf(s);
    if (!p) continue;
    const d = Math.hypot(p.x - px, p.y - py);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
/** 指の下の敵(艦か母港)。艦を優先。返すのは attack の目標番号 */
function pickEnemy(px: number, py: number): number | null {
  const s = pickShip(px, py, false);
  if (s) return s.id;
  const r0 = canvas.getBoundingClientRect();
  for (const m of world.state.mines) {
    if (m.portOwner < 0 || m.portOwner === ME) continue;
    v3.set(m.x - HALF, 0.8, m.z - HALF).project(camera);
    if (v3.z > 1) continue;
    if (Math.hypot(r0.left + ((v3.x + 1) / 2) * r0.width - px, r0.top + ((1 - v3.y) / 2) * r0.height - py) < tapPick + 6) return portTargetId(m.id);
  }
  for (const b of world.state.bases) {
    if (b.owner === ME || !b.alive) continue;
    v3.set(b.x - HALF, 0.8, b.z - HALF).project(camera);
    if (v3.z > 1) continue;
    const r = canvas.getBoundingClientRect();
    if (Math.hypot(r.left + ((v3.x + 1) / 2) * r.width - px, r.top + ((1 - v3.y) / 2) * r.height - py) < tapPick + 6) return baseTargetId(b.owner);
  }
  return null;
}
function attack(target: number): void {
  const ids = [...selected];
  if (!ids.length) return;
  issue(ids, { t: "attack", player: ME, ids, target });
  const o = target >= 0 ? world.state.ships.find((s) => s.id === target) : target <= -100 ? world.state.mines[-target - 100] : world.state.bases[-target - 1];
  if (o) overlay.showMarker(o.x, o.z, clock);
  vibrate(18);
}
const toWorld = (px: number, py: number): P | null => {
  const g = rig.groundAt(px, py);
  return g ? { x: g.x + HALF, z: g.z + HALF } : null;
};
const unitOf = (s: Ship): Unit => ({ id: s.id, x: s.x, z: s.z, h: s.h, len: HULLS[s.hull].len, r: HULLS[s.hull].navR });
const ringOf = (id: number) => { const s = world.state.ships.find((x) => x.id === id); return s ? HULLS[s.hull].len * 0.55 : 1; };

// 元に戻す: 命令の前の行き先を覚えておき、moveEach / stop で戻す(5 回まで)
type Snap = { id: number; goal: { x: number; z: number; h: number | null } | null }[];
const undoStack: Snap[] = [];
function issue(ids: number[], cmd: Command): void {
  const set = new Set(ids);
  undoStack.push(world.state.ships.filter((s) => set.has(s.id)).map((s) => ({ id: s.id, goal: s.goal ? { ...s.goal } : null })));
  if (undoStack.length > 5) undoStack.shift();
  pending.push(cmd);
  hud.setUndo(undoStack.length);
}
function undo(): void {
  const snap = undoStack.pop();
  hud.setUndo(undoStack.length);
  if (!snap) { hud.toast("戻せる命令はありません"); return; }
  const alive = new Set(world.state.ships.map((s) => s.id));
  const go = snap.filter((s) => s.goal && alive.has(s.id)).map((s) => ({ id: s.id, x: s.goal!.x, z: s.goal!.z, h: s.goal!.h }));
  const st = snap.filter((s) => !s.goal && alive.has(s.id)).map((s) => s.id);
  if (go.length) pending.push({ t: "moveEach", player: ME, orders: go });
  if (st.length) pending.push({ t: "stop", player: ME, ids: st });
  if (lastDeploy) { lastDeploy.until = 0; if (!deploying) hud.showForms(0, formKind); }
  hud.toast("直前の命令を取り消しました");
  vibrate();
}

// 展開: 線を引いて隊形を組む
let deploying = false;
let formKind: FormationKind = (FORMATIONS.find((f) => f.kind === q.get("form"))?.kind) ?? "line";
let lastDeploy: { units: Unit[]; a: P; b: P; until: number } | null = null;
let linePreview: { x0: number; y0: number; x: number; y: number } | null = null;
let arrowDrag: { lead: number; ids: number[]; x0: number; y0: number; x: number; y: number } | null = null;
function setDeploying(on: boolean): void {
  if (on && !selected.size) { hud.toast("先に艦を選んでください"); return; }
  deploying = on;
  hud.setDeploying(on);
  hud.showForms(on ? Infinity : 0, formKind);
  if (on) hud.toast("海の上を指でなぞると、その線に隊形を組みます\n短く押すと、その点に組みます", 3);
}
function deployAt(a: P, b: P, units = selShips().map(unitOf)): void {
  if (!units.length) return;
  const slots = formation(formKind, units, a, b);
  issue(slots.map((s) => s.id), { t: "moveEach", player: ME, orders: slots });
  lastDeploy = { units, a, b, until: clock + 6 };
  deploying = false;
  hud.setDeploying(false);
  hud.showForms(lastDeploy.until, formKind);
  vibrate(15);
}
function chooseFormation(kind: string): void {
  formKind = kind as FormationKind;
  if (deploying) { hud.showForms(Infinity, formKind); return; }
  // 展開した直後なら、同じ線で組み直す(前の命令は「戻す」に残る)
  if (lastDeploy && clock < lastDeploy.until) {
    const before = undoStack.pop();
    deployAt(lastDeploy.a, lastDeploy.b, lastDeploy.units);
    if (before) undoStack[undoStack.length - 1] = before; // 戻すと、展開の前へ戻る
  }
}

function selectIn(x0: number, y0: number, x1: number, y1: number): void {
  const lx = Math.min(x0, x1), hx = Math.max(x0, x1), ly = Math.min(y0, y1), hy = Math.max(y0, y1);
  const ids = mine().filter((s) => { const p = screenOf(s); return p && p.x >= lx && p.x <= hx && p.y >= ly && p.y <= hy; }).map((s) => s.id);
  if (!ids.length) { hud.toast("範囲に味方の艦がいません"); return; }
  selected = new Set(ids);
  vibrate(10);
}

function onGesture(e: GestureEvent): void {
  switch (e.t) {
    case "lock": rig.lock = e.on; break;
    case "tap": onTap(e.x, e.y, e.ship, e.double); break;
    case "arrowStart": {
      if (!selected.has(e.ship)) selected = new Set([e.ship]);
      arrowDrag = { lead: e.ship, ids: [...selected], x0: e.x, y0: e.y, x: e.x, y: e.y };
      vibrate(8);
      break;
    }
    case "arrowMove": if (arrowDrag) { arrowDrag.x = e.x; arrowDrag.y = e.y; } break;
    case "arrowEnd": {
      if (arrowDrag && !e.cancel) {
        const t = arrowTip(arrowDrag.x0, arrowDrag.y0, e.x, e.y, dragOff);
        const foe = pickEnemy(t.x, t.y) ?? pickEnemy(e.x, e.y);
        if (foe !== null) { selected = new Set(arrowDrag.ids); attack(foe); arrowDrag = null; break; }
      }
      const plan = arrowDrag && arrowPlan(arrowDrag);
      if (plan && !e.cancel) {
        issue(plan.slots.map((s) => s.id), { t: "moveEach", player: ME, orders: plan.slots });
        overlay.showMarker(plan.tip.x, plan.tip.z, clock);
        vibrate(12);
      }
      arrowDrag = null;
      break;
    }
    case "boxStart": hud.setBox({ x0: e.x, y0: e.y, x: e.x, y: e.y }); vibrate(15); break;
    case "boxMove": hud.setBox(e); break;
    case "boxEnd": hud.setBox(null); if (!e.cancel) selectIn(e.x0, e.y0, e.x, e.y); break;
    case "lineStart": linePreview = { x0: e.x, y0: e.y, x: e.x, y: e.y }; break;
    case "lineMove": linePreview = { ...e }; break;
    case "lineEnd": {
      linePreview = null;
      const a = toWorld(e.x0, e.y0), b = toWorld(e.x, e.y);
      if (!e.cancel && a && b) deployAt(a, b);
      break;
    }
  }
}

/** 矢印の行き先: つかんだ艦から指の少し上の点へ。ほかの艦は隊形を保つ */
function arrowPlan(d: NonNullable<typeof arrowDrag>): { from: P; tip: P; slots: Slot[] } | null {
  const lead = world.state.ships.find((s) => s.id === d.lead);
  if (!lead) return null;
  const t = arrowTip(d.x0, d.y0, d.x, d.y, dragOff);
  const tip = toWorld(t.x, t.y);
  if (!tip) return null;
  const p = fleet.drawn.get(lead.id);
  const from = p ? { x: p.x + HALF, z: p.z + HALF } : { x: lead.x, z: lead.z };
  const h = Math.atan2(tip.z - from.z, tip.x - from.x);
  const units = world.state.ships.filter((s) => d.ids.includes(s.id)).map(unitOf);
  return { from, tip, slots: arrowOrders(units, lead.id, tip, h) };
}

function selectSameHull(id: number): void {
  const s0 = world.state.ships.find((s) => s.id === id);
  if (!s0) return;
  const w = window.innerWidth, h = window.innerHeight;
  selected = new Set(mine().filter((s) => { if (s.hull !== s0.hull) return false; const p = screenOf(s); return p && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h; }).map((s) => s.id));
}

function onTap(px: number, py: number, ship: number | null, double: boolean): void {
  if (deploying) { const p = toWorld(px, py); if (p) deployAt(p, p); return; }
  if (ship !== null) {
    if (double) selectSameHull(ship); else selected = new Set([ship]);
    vibrate(6);
    return;
  }
  if (!selected.size) return;
  const foe = pickEnemy(px, py);
  if (foe !== null) { attack(foe); return; }
  const p = toWorld(px, py);
  if (!p) return;
  const ids = [...selected];
  issue(ids, { t: "move", player: ME, ids, x: p.x, z: p.z, h: null });
  overlay.showMarker(p.x, p.z, clock);
}

const gesture = new Gesture({ pickOwn: (x, y) => pickShip(x, y)?.id ?? null, deploying: () => deploying, emit: onGesture });
canvas.addEventListener("pointerdown", (e) => gesture.pointerDown(e.pointerId, e.clientX, e.clientY, performance.now(), e.button));
canvas.addEventListener("pointermove", (e) => gesture.pointerMove(e.pointerId, e.clientX, e.clientY, performance.now()));
canvas.addEventListener("pointerup", (e) => gesture.pointerUp(e.pointerId, e.clientX, e.clientY, performance.now()));
canvas.addEventListener("pointercancel", (e) => gesture.pointerCancel(e.pointerId));

const hud = new Hud({
  deploy: () => setDeploying(!deploying),
  stop: () => {
    if (!selected.size) { hud.toast("先に艦を選んでください"); return; }
    const ids = [...selected];
    issue(ids, { t: "stop", player: ME, ids });
    vibrate();
  },
  undo,
  all: () => { selected = new Set(mine().map((s) => s.id)); },
  clear: () => { selected.clear(); if (deploying) setDeploying(false); },
  formation: chooseFormation,
  build: (hull) => {
    const c = COST[hull as keyof typeof COST], p = world.state.players[ME]!;
    if (p.queue.length >= ECON.queueMax) { hud.toast("待ち行列がいっぱいです"); return; }
    if (!canAfford(p, c)) { hud.toast("資源が足りません"); return; }
    if (popUsed(world, ME) + c.pop > popCap(world, ME)) { hud.toast("艦隊の上限です(港を建てると増えます)"); return; }
    pending.push({ t: "build", player: ME, hull: hull as "patrol" });
    vibrate(10);
  },
  cancelBuild: () => { pending.push({ t: "cancelBuild", player: ME }); },
}, FORMATIONS);
hud.setUndo(0);
const minimap = new Minimap(world.map, world.state.mines, OWNER_COLORS.map((c) => `#${c.toString(16).padStart(6, "0")}`), (x, z) => {
  rig.target.x = THREE.MathUtils.clamp(x - HALF, -rig.limit, rig.limit);
  rig.target.z = THREE.MathUtils.clamp(z - HALF, -rig.limit, rig.limit);
});
document.body.append(minimap.el);

/** 画面の四隅が指す海(地平線より上の隅は、海に当たるところまで下げる) */
function viewQuad(): P[] {
  const w = window.innerWidth, h = window.innerHeight;
  const out: P[] = [];
  for (const [cx, cy] of [[0, 0], [w, 0], [w, h], [0, h]] as const) {
    let g: P | null = null;
    for (let y = cy; y <= h && !g; y += h / 16) g = toWorld(cx, y);
    if (g) out.push(g);
  }
  return out;
}

/** 資源の表示・建造の一覧・状況に応じたボタン(港を建てる / 強化) */
let econKey = "";
function updateEcon(): void {
  const p = world.state.players[ME]!, used = popUsed(world, ME), cap = popCap(world, ME);
  const res = `<b style="color:#f2c14e">金 ${Math.floor(p.gold)}</b>　<b style="color:#b9cbdc">鉄 ${Math.floor(p.iron)}</b>　<b style="color:${used >= cap ? "#f08a7a" : "#cfe"}">艦 ${used}/${cap}</b>`;
  const items = (["patrol", "destroyer", "cruiser", "battleship", "miner"] as const).map((h) => {
    const c = COST[h];
    return { hull: h, name: HULL_NAME[h]!, cost: `金${c.gold} 鉄${c.iron}`, time: c.time, pop: c.pop, ok: canAfford(p, c) && used + c.pop <= cap && p.queue.length < ECON.queueMax };
  });
  const queue = p.queue.map((q, i) => ({ name: HULL_NAME[q.hull]!, frac: i === 0 ? 1 - q.left / (COST[q.hull].time * 10) : 0 }));
  const view = { res, items, queue: queue.map((x) => ({ ...x, frac: Math.round(x.frac * 20) / 20 })), popText: `${used}/${cap}` };
  const key = JSON.stringify(view);
  if (key !== econKey) { econKey = key; hud.setEcon(view); }
  // 状況に応じたボタン: 選んだ艦が空いた鉱区にいれば「港を建てる」、自分の港にいれば「強化」
  let ctx: { label: string; fn: () => void; ok: boolean } | null = null;
  const sel = selShips();
  for (const m of world.state.mines) {
    if (m.stock <= 0 || !sel.some((s) => dlen(s.x - m.x, s.z - m.z) < m.r)) continue;
    if (m.portOwner === -1) {
      ctx = { label: `港を建てる(金${ECON.portCost.gold} 鉄${ECON.portCost.iron})`, ok: canAfford(p, ECON.portCost), fn: () => { pending.push({ t: "buildPort", player: ME, mine: m.id }); vibrate(15); } };
      break;
    }
    if (m.portOwner === ME && m.level < 3) {
      const c = ECON.upgradeCost[m.level]!;
      ctx = { label: `港を強化 Lv${m.level + 1}(金${c.gold} 鉄${c.iron})`, ok: canAfford(p, c), fn: () => { pending.push({ t: "upgradePort", player: ME, mine: m.id }); vibrate(15); } };
      break;
    }
  }
  hud.setCtx(ctx ? ctx.label : null, ctx ? () => { if (ctx!.ok) ctx!.fn(); else hud.toast("資源が足りません"); } : null, ctx?.ok ?? true);
}

/** 毎フレーム: 矢印・線の下見、選択の表示、小さな地図 */
function updateControls(now: number): void {
  gesture.tick(now);
  const plan = arrowDrag && arrowPlan(arrowDrag);
  const w = Math.max(0.5, rig.dist * 0.014);
  if (plan) {
    overlay.setArrow(plan.from, plan.tip, w);
    overlay.setSlots(plan.slots.length > 1 ? plan.slots.map((s) => ({ ...s, r: ringOf(s.id) })) : []);
  } else if (linePreview) {
    overlay.setArrow(null);
    const a = toWorld(linePreview.x0, linePreview.y0), b = toWorld(linePreview.x, linePreview.y);
    if (a && b) overlay.setSlots(formation(formKind, selShips().map(unitOf), a, b).map((s) => ({ ...s, r: ringOf(s.id) })), { ax: a.x, az: a.z, bx: b.x, bz: b.z });
  } else {
    overlay.setArrow(null);
    overlay.setSlots([]);
  }
  const sel = selShips();
  overlay.setRanges(sel.length && sel.length <= 6 ? sel.map((s) => ({ x: s.x, z: s.z, r: COMBAT[s.hull].range })) : []);
  if (sel.length) {
    const c: Record<string, number> = {};
    for (const s of sel) c[s.hull] = (c[s.hull] ?? 0) + 1;
    const parts = ["battleship", "cruiser", "destroyer", "patrol", "miner"].filter((k) => c[k]).map((k) => `${HULL_SHORT[k]}${c[k]}`);
    hud.setSelection(`選択 ${sel.length}隻(${parts.join(" ")})${deploying ? " ・ 展開: 線を引く" : ""}`);
  } else hud.setSelection("");
  updateEcon();
  hud.update(clock);
  minimap.draw(now, visibleShips(), viewQuad(), selected, world.state.weather.cells);
}

function resize(): void {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  // 縦画面では横が狭いので、縦の画角を広げる
  camera.fov = camera.aspect < 0.8 ? 64 : 50;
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


// ---- 計測(10 秒): 300 隻を動かして、フレーム時間とシミュレーションの時間を計る ----
interface Bench { t0: number; frames: number[]; sim: number[]; calls: number; tris: number; start: string; ships: number }
let bench: Bench | null = null;
const settings = () => `画質 ${PRESETS[qi]!.name} / 解像度倍率 ${dpr.toFixed(2)} / ${canvas.width}x${canvas.height}`;
function startBench(): void {
  for (let p = 0; p < 4; p++) spawnFleet(world, p, 75 - world.state.ships.filter((s) => s.owner === p).length);
  fleet.onTick(world.state.ships);
  randomOrders([0, 1, 2, 3]);
  bench = { t0: performance.now(), frames: [], sim: [], calls: 0, tris: 0, start: settings(), ships: world.state.ships.length };
}
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))]! : 0; };
function finishBench(b: Bench): void {
  const sec = (performance.now() - b.t0) / 1000;
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const gl = renderer.getContext();
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "不明";
  const nav = navigator as Navigator & { deviceMemory?: number };
  const slow = b.frames.filter((f) => f > 50).length;
  const text = [
    `艦隊RTS 計測 ${__BUILD__}`,
    `艦 ${b.ships} 隻(全軍が移動中)/ ${sec.toFixed(1)} 秒 / ${b.frames.length} フレーム`,
    `fps 平均 ${(b.frames.length / sec).toFixed(1)}`,
    `フレーム時間 中央 ${pct(b.frames, 0.5).toFixed(1)} ms / 95% ${pct(b.frames, 0.95).toFixed(1)} ms / 最大 ${Math.max(...b.frames).toFixed(1)} ms`,
    `50ms を超えたフレーム ${slow}(${((slow / Math.max(1, b.frames.length)) * 100).toFixed(1)}%)`,
    `sim 1 刻み 平均 ${avg(b.sim).toFixed(2)} ms / 95% ${pct(b.sim, 0.95).toFixed(2)} ms / 最大 ${Math.max(0, ...b.sim).toFixed(1)} ms(上限 100 ms)`,
    `描画命令 ${b.calls} / 三角形 ${b.tris}`,
    `設定 開始 ${b.start}`,
    `設定 終了 ${settings()}`,
    `起動(地形・初期化) ${loadMs.toFixed(0)} ms`,
    `GPU ${gpu}`,
    `端末 ${nav.hardwareConcurrency ?? "?"} コア / メモリ ${nav.deviceMemory ?? "?"} GB / 画面 ${screen.width}x${screen.height} x${(window.devicePixelRatio || 1).toFixed(2)}`,
    `UA ${navigator.userAgent}`,
  ].join("\n");
  showReport("計測の結果", text);
}

// ---- 戦闘の表示(R4) ----
let flashT = 0;
function handleEvents(): void {
  const ev = world.events;
  if (!ev.length) return;
  effects.onEvents(ev, () => 0);
  for (const e of ev) {
    if (e.k === "fire" && e.id >= 0) fleet.onFire(e.id, e.b, clock);
    if (e.k === "sunk") {
      fleet.sink(e, clock);
      selected.delete(e.id);
      if (e.owner === ME) vibrate(40);
    } else if (e.k === "portBuilt" && e.owner === ME) {
      hud.toast("港ができました。採掘艦を入れると収入が入ります", 3);
    } else if (e.k === "portDown") {
      effects.splash(world.state.mines[e.mine]!.x - HALF, world.state.mines[e.mine]!.z - HALF, 0, 2);
      hud.toast("港が落ちました", 2);
    } else if (e.k === "built" && e.owner === ME) {
      hud.toast("艦ができました", 1.4); vibrate(10);
    } else if (e.k === "baseDown") {
      const b = world.state.bases[e.owner]!;
      for (let i = 0; i < 6; i++) effects.splash(b.x - HALF + (rnd() - 0.5) * 4, b.z - HALF + (rnd() - 0.5) * 4, 0, 2);
      hud.toast(e.owner === ME ? "母港が落ちました" : `母港を落としました(${["青", "赤", "緑", "黄"][e.owner]})`, 3);
    } else if (e.k === "hit" && world.state.ships.find((s) => s.id === e.id)?.owner === ME && clock - flashT > 3) {
      flashT = clock; hud.toast("味方が被弾しています", 1.2);
    }
  }
  checkEnd();
}
let ended = false;
function checkEnd(): void {
  if (ended) return;
  const meDead = !world.state.bases[ME]!.alive || !world.state.ships.some((s) => s.owner === ME);
  const foesLeft = [1, 2, 3].some((p) => world.state.bases[p]!.alive && world.state.ships.some((s) => s.owner === p));
  if (!meDead && foesLeft) return;
  ended = true;
  const d = document.createElement("div");
  d.id = "endcard";
  d.innerHTML = `<div><h2>${meDead ? "敗北" : "勝利"}</h2><p>${meDead ? "母港か艦隊を失いました" : "敵の母港と艦隊を片づけました"}</p><button>もう一度</button></div>`;
  d.querySelector("button")!.onclick = () => location.reload();
  for (const ev2 of ["pointerdown", "pointermove", "touchstart"]) d.addEventListener(ev2, (e) => e.stopPropagation());
  document.body.append(d);
}

// ---- 天候・昼夜の表示(R6): カメラの中心の天候で、空・海・光・霧・雨・稲光を決める ----
const WX_NAME = (w: { rain: number; fog: number; storm: number }) => (w.storm > 0.35 ? "嵐" : w.fog > 0.35 ? "霧" : w.rain > 0.3 ? "雨" : "晴れ");
const WX_ICON: Record<string, string> = { 嵐: "⛈", 霧: "🌫", 雨: "🌧", 晴れ: "☀" };
const wxS = { sea: 3, vis: 1, rain: 0, fog: 0, storm: 0, wind: 0.5 };
let flash = 0, wxHudT = 0;
const cDay = { h: new THREE.Color(0.66, 0.8, 0.88), z: new THREE.Color(0.13, 0.36, 0.66) };
const cDusk = { h: new THREE.Color(0.98, 0.58, 0.4), z: new THREE.Color(0.25, 0.3, 0.5) };
const cNight = { h: new THREE.Color(0.035, 0.06, 0.11), z: new THREE.Color(0.01, 0.02, 0.05) };
const cGrayH = new THREE.Color(0.5, 0.54, 0.58), cGrayZ = new THREE.Color(0.28, 0.32, 0.38);
const tmpC = new THREE.Color();
function updateWeather(dt: number, alpha: number): void {
  const sec = (world.state.tick + alpha) / 10;
  const cx = THREE.MathUtils.clamp(rig.target.x + HALF, 0, N), cz = THREE.MathUtils.clamp(rig.target.z + HALF, 0, N);
  const w = weatherAt(world, cx, cz);
  const k = Math.min(1, dt * 1.5);
  for (const key of ["sea", "vis", "rain", "fog", "storm", "wind"] as const) wxS[key] += (w[key] - wxS[key]) * k;
  const wd = windAt(world, sec);
  wind = wd.dir;
  seaGoal = seaManual ?? wxS.sea;
  sea += (seaGoal - sea) * Math.min(1, dt * 0.8);
  // 太陽: 1 日で回る。夜は月明かり程度
  const elev = sunElevation(sec), tod = timeOfDay(sec);
  const dayK = THREE.MathUtils.clamp(elev * 3 + 0.5, 0, 1);
  const duskK = Math.exp(-(((elev - 0.04) / 0.16) ** 2));
  const az = tod * Math.PI * 2;
  const e2 = Math.max(0.07, elev);
  sunDir.set(Math.cos(az) * Math.cos(e2), e2, Math.sin(az) * Math.cos(e2) * 0.8 - 0.3).normalize();
  const over = THREE.MathUtils.clamp(0.08 + wxS.rain * 0.55 + wxS.storm * 0.6 + wxS.fog * 0.35, 0, 1);
  // 空の色
  ENV.uHorizon.value.copy(cNight.h).lerp(cDay.h, dayK).lerp(cDusk.h, duskK * 0.8);
  ENV.uZenith.value.copy(cNight.z).lerp(cDay.z, dayK).lerp(cDusk.z, duskK * 0.7);
  ENV.uHorizon.value.lerp(tmpC.copy(cGrayH).multiplyScalar(0.25 + 0.75 * dayK), over * 0.7);
  ENV.uZenith.value.lerp(tmpC.copy(cGrayZ).multiplyScalar(0.2 + 0.8 * dayK), over * 0.8);
  // 稲光
  if (wxS.storm > 0.3 && Math.random() < dt * 0.22 * wxS.storm) flash = 1;
  flash *= Math.exp(-dt * 7);
  ENV.uOver.value = over; ENV.uFlash.value = flash > 0.02 ? flash : 0; ENV.uFogK.value = wxS.fog;
  // 光(昼は強く、夜は青く弱く、曇りで弱める)と霧
  sunLight.position.copy(sunDir).multiplyScalar(50);
  sunLight.intensity = (1.5 * dayK * (1 - 0.65 * over) + 0.25 * (1 - dayK)) + flash * 1.5;
  sunLight.color.setRGB(1, 0.93 - 0.3 * duskK, 0.84 - 0.45 * duskK).lerp(tmpC.setRGB(0.5, 0.6, 1), 1 - dayK);
  ambient.intensity = 0.32 + 0.68 * dayK * (1 - 0.25 * over) + flash * 0.8;
  ambient.color.setRGB(1, 1, 1).lerp(tmpC.setRGB(0.55, 0.65, 1), 1 - dayK).lerp(tmpC.setRGB(1, 0.8, 0.7), duskK * 0.4);
  (scene.fog as THREE.FogExp2).color.copy(ENV.uHorizon.value);
  (scene.fog as THREE.FogExp2).density = 0.0004 + wxS.fog * 0.024 + wxS.rain * 0.003 + (1 - dayK) * 0.001;
  rain.update(clock, camera.position, wxS.rain, wd.dir);
  // 天候の表示(0.5 秒ごと)
  wxHudT += dt;
  if (wxHudT > 0.5) {
    wxHudT = 0;
    const nowN = WX_NAME(wxS), fut = weatherAt(world, cx, cz, 60), futN = WX_NAME(fut);
    const yaw = rig.yaw, right = [Math.cos(yaw), -Math.sin(yaw)], up = [-Math.sin(yaw), -Math.cos(yaw)];
    const wx = Math.cos(wd.dir), wz = Math.sin(wd.dir);
    const deg = (Math.atan2(-(wx * up[0]! + wz * up[1]!), wx * right[0]! + wz * right[1]!) * 180) / Math.PI;
    const hh = Math.floor(tod * 24), mm = Math.floor((tod * 24 - hh) * 60);
    const night = elev < -0.05 ? "夜" : elev < 0.12 ? (tod < 0.5 ? "朝" : "夕") : "昼";
    hud.setWx(`${WX_ICON[nowN]} ${nowN} ・ 海況${Math.round(sea)} ${SEA_NAMES[Math.round(sea)]}<br>風 <span class="arrow" style="transform:rotate(${deg.toFixed(0)}deg)">➤</span> ${(wd.speed * 30).toFixed(0)}ノット ・ ${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} ${night}<br>予報 60秒後 ${WX_ICON[futN]} ${futN}${wxS.vis < 0.5 ? " ・ 視界 " + Math.round(wxS.vis * 100) + "%" : ""}`);
  }
}

// ---- ループ: sim は 10 Hz の固定刻み、画面は補間して描く ----
const loadMs = performance.now() - loadT0;
fleet.onTick(world.state.ships);
let frames = 0, acc = 0, fps = 0, ms = 0, lastAdapt = 0, prev = performance.now(), clock = 0, simAcc = 0;
let simMs = 0, simN = 0, simMax = 0, nextAi = 70;
const aiOn = !q.has("noai");
function loop(now: number): void {
  requestAnimationFrame(loop);
  const rawMs = now - prev;
  const dt = Math.min(0.1, rawMs / 1000);
  prev = now;
  if (lost) return;
  if (bench) bench.frames.push(rawMs);
  clock += dt;
  simAcc += dt;
  let steps = 0;
  while (simAcc >= DT && steps < 4) {
    if (aiOn && world.state.tick / 10 >= nextAi) { aiAdvance([1, 2, 3]); nextAi += 25; }
    if (aiOn && world.state.tick % 30 === 0) { aiTargets([1, 2, 3]); aiEconomy(world, pending, [1, 2, 3]); }
    const a = performance.now();
    step(world, pending.splice(0));
    const d = performance.now() - a;
    simMs += d; simN++; simMax = Math.max(simMax, d);
    if (bench) bench.sim.push(d);
    fleet.onTick(world.state.ships);
    if (fowOn) spotted = spottedEnemies(world, ME);
    handleEvents();
    simAcc -= DT; steps++;
  }
  if (steps === 4) simAcc = 0;
  const alpha = simAcc / DT;
  rig.update(dt);
  updateWeather(dt, alpha);
  buildWaves(sea, wind, waves);
  const vis = visibleShips();
  fleet.draw(vis, alpha, waves, clock, rig.target, camera.position, dt);
  overlay.update(selShips(), fleet.drawn, clock);
  updateControls(now);
  for (const s of vis) {
    const f = s.hp / COMBAT[s.hull].hp;
    if (f >= 0.55) continue;
    const p = fleet.drawn.get(s.id);
    if (p && Math.random() < dt * (f < 0.25 ? 9 : 4)) effects.smoke(p.x, p.y + HULLS[s.hull].len * 0.2, p.z, f < 0.25);
  }
  effects.update(dt, world.state.shells, world.state.tick + alpha);
  basesView.update(world.state.bases, clock);
  minesView.update(clock);
  bars.draw(camera, vis, world.state.bases, fleet.drawn, selected, HALF, world.state.mines, world);
  water.update(waves, sea, clock, rig.target, camera.position);
  sky.mat.uniforms.uTime!.value = clock;
  sky.mesh.position.copy(camera.position);
  renderer.render(scene, camera);
  if (bench) {
    bench.calls = renderer.info.render.calls; bench.tris = renderer.info.render.triangles;
    if (performance.now() - bench.t0 > 10000) { const b = bench; bench = null; finishBench(b); }
  }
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
(window as unknown as { __fleet: unknown }).__fleet = { world, select: (ids: number[]) => { selected = new Set(ids); }, selected: () => selected, simStep: (n: number) => { for (let i = 0; i < n; i++) { step(world, pending.splice(0)); fleet.onTick(world.state.ships); handleEvents(); } }, attack, pickEnemy, camera, rig, fleet, onTap, gesture, screenOf, setDeploying, chooseFormation, undo, pending };

if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js").catch(() => {});

import * as THREE from "three";

/**
 * 俯瞰カメラ(注視点・距離・向き・角度)。
 * 1 本指: 海をつかんで動かす(離したあと少し慣性)。2 本指: ピンチで拡大縮小、ひねりで回転、平行移動。
 * マウス: ドラッグで移動、右ドラッグで回転、ホイールで拡大縮小(パソコンでの確認用)。
 * 調整値は URL(?inertia=0.92 など)で変えられる(docs/00-plan.md §7.2)。
 */
export const PITCHES = [
  { name: "低", v: THREE.MathUtils.degToRad(24) },
  { name: "斜め", v: THREE.MathUtils.degToRad(50) },
  { name: "真上", v: THREE.MathUtils.degToRad(76) },
];

export class CameraRig {
  target = new THREE.Vector3(0, 0, 0);
  dist = 70;
  yaw = Math.PI / 4;
  pitch = PITCHES[1]!.v;
  pitchGoal = this.pitch;
  minDist = 10; maxDist = 220; limit = 400;
  private ptr = new Map<number, { x: number; y: number }>();
  private vel = new THREE.Vector2();
  private lastMove = 0;
  private ray = new THREE.Raycaster();
  private inertia: number;
  /** 動かし中か(タップ判定などで使う) */
  moved = false;
  private _lock = false;
  /** 1 本指でカメラを動かさない(矢印・四角・線を引いている間)。2 本指は効く */
  get lock(): boolean { return this._lock; }
  set lock(v: boolean) { this._lock = v; if (v) this.vel.set(0, 0); }

  constructor(readonly camera: THREE.PerspectiveCamera, private el: HTMLElement) {
    const q = new URLSearchParams(location.search);
    this.inertia = Number(q.get("inertia")) || 0.92;
    el.addEventListener("pointerdown", (e) => this.down(e));
    el.addEventListener("pointermove", (e) => this.move(e));
    for (const t of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(t, (e) => this.up(e as PointerEvent));
    el.addEventListener("wheel", (e) => { e.preventDefault(); this.zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    this.apply();
  }

  /** 画面の点が指す海面(y = 0)の位置 */
  groundAt(px: number, py: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const r = this.el.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1), this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    if (d.y > -1e-4) return null;
    return out.copy(d).multiplyScalar(-o.y / d.y).add(o);
  }

  private down(e: PointerEvent): void {
    this.el.setPointerCapture(e.pointerId);
    this.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.vel.set(0, 0);
    if (this.ptr.size === 1) this.moved = false;
  }

  private move(e: PointerEvent): void {
    const p = this.ptr.get(e.pointerId);
    if (!p) return;
    const nx = e.clientX, ny = e.clientY;
    if (this.ptr.size === 1 && this._lock) {
      p.x = nx; p.y = ny;
      return;
    }
    if (this.ptr.size === 1) {
      if (e.pointerType === "mouse" && (e.buttons & 2)) {
        this.yaw -= (nx - p.x) * 0.006;
      } else {
        const a = this.groundAt(p.x, p.y), b = this.groundAt(nx, ny);
        if (a && b) {
          const dx = a.x - b.x, dz = a.z - b.z;
          this.target.x += dx; this.target.z += dz;
          const now = performance.now(), dt = Math.max(1, now - this.lastMove) / 1000;
          this.vel.set(dx / dt, dz / dt);
          this.lastMove = now;
        }
      }
      if (Math.hypot(nx - p.x, ny - p.y) > 0) this.moved = true;
      p.x = nx; p.y = ny;
    } else if (this.ptr.size === 2) {
      const ids = [...this.ptr.keys()];
      const other = this.ptr.get(ids[0] === e.pointerId ? ids[1]! : ids[0]!)!;
      const d0 = Math.hypot(p.x - other.x, p.y - other.y), d1 = Math.hypot(nx - other.x, ny - other.y);
      const a0 = Math.atan2(p.y - other.y, p.x - other.x), a1 = Math.atan2(ny - other.y, nx - other.x);
      const m0 = { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 }, m1 = { x: (nx + other.x) / 2, y: (ny + other.y) / 2 };
      const g0 = this.groundAt(m0.x, m0.y);
      if (d0 > 8 && d1 > 8) this.zoom(d0 / d1);
      let da = a1 - a0; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      this.yaw -= da;
      this.apply();
      const g1 = this.groundAt(m1.x, m1.y);
      if (g0 && g1) { this.target.x += g0.x - g1.x; this.target.z += g0.z - g1.z; }
      this.moved = true;
      p.x = nx; p.y = ny;
    }
    this.apply();
  }

  private up(e: PointerEvent): void {
    if (!this.ptr.delete(e.pointerId)) return;
    if (this.ptr.size > 0) { this.vel.set(0, 0); return; }
    if (performance.now() - this.lastMove > 80) this.vel.set(0, 0);
  }

  zoom(k: number): void { this.dist = THREE.MathUtils.clamp(this.dist * k, this.minDist, this.maxDist); this.apply(); }

  /** 毎フレーム: 慣性、角度のなめらかな変化 */
  update(dt: number): void {
    if (this.ptr.size === 0 && this.vel.lengthSq() > 0.01) {
      this.target.x += this.vel.x * dt; this.target.z += this.vel.y * dt;
      const f = Math.pow(this.inertia, dt * 60);
      this.vel.multiplyScalar(f);
    }
    this.pitch += (this.pitchGoal - this.pitch) * Math.min(1, dt * 8);
    this.target.x = THREE.MathUtils.clamp(this.target.x, -this.limit, this.limit);
    this.target.z = THREE.MathUtils.clamp(this.target.z, -this.limit, this.limit);
    this.apply();
  }

  apply(): void {
    const c = Math.cos(this.pitch) * this.dist;
    this.camera.position.set(this.target.x + Math.sin(this.yaw) * c, this.target.y + Math.sin(this.pitch) * this.dist, this.target.z + Math.cos(this.yaw) * c);
    this.camera.lookAt(this.target);
  }
}

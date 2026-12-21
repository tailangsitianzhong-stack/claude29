import type { MapData, Mine, Ship } from "@fleet/sim";

/**
 * 小さな地図(左下)。地形は最初に一度だけ描き、艦の点と画面に映っている範囲(四角)は 10 回/秒 描き直す。
 * 押す・なぞる → その場所へカメラを動かす。
 */
export class Minimap {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private terrain: HTMLCanvasElement;
  private last = 0;
  private N: number;

  constructor(map: MapData, private mines: readonly Mine[], private colors: string[], private onJump: (x: number, z: number) => void) {
    this.N = map.size;
    const N = map.size;
    // 地形: 1 マス 1 ピクセル
    this.terrain = document.createElement("canvas");
    this.terrain.width = N; this.terrain.height = N;
    const tc = this.terrain.getContext("2d")!;
    const img = tc.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      const c = map.cells[i]!;
      const [r, g, b] = c === 2 ? [120, 128, 92] : c === 1 ? [38, 104, 122] : [14, 48, 72];
      img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
    }
    tc.putImageData(img, 0, 0);

    this.el = document.createElement("canvas");
    this.el.id = "minimap";
    this.ctx = this.el.getContext("2d")!;
    const jump = (e: PointerEvent) => {
      const r = this.el.getBoundingClientRect();
      this.onJump(((e.clientX - r.left) / r.width) * N, ((e.clientY - r.top) / r.height) * N);
    };
    let held = false;
    this.el.addEventListener("pointerdown", (e) => { e.stopPropagation(); held = true; this.el.setPointerCapture(e.pointerId); jump(e); });
    this.el.addEventListener("pointermove", (e) => { e.stopPropagation(); if (held) jump(e); });
    for (const t of ["pointerup", "pointercancel"]) this.el.addEventListener(t, (e) => { e.stopPropagation(); held = false; });
  }

  /** view: 画面の四隅が指す海の位置(世界座標)。selected: 選んでいる艦(白く縁取る) */
  draw(now: number, ships: readonly Ship[], view: { x: number; z: number }[], selected: ReadonlySet<number>, cells: readonly { kind: number; x: number; z: number; r: number; s: number; age: number; life: number }[] = []): void {
    if (now - this.last < 100) return;
    this.last = now;
    const px = Math.round(this.el.clientWidth * Math.min(2, window.devicePixelRatio || 1));
    if (!px) return;
    if (this.el.width !== px) { this.el.width = px; this.el.height = px; }
    const c = this.ctx, k = px / this.N;
    c.imageSmoothingEnabled = true;
    c.drawImage(this.terrain, 0, 0, px, px);
    // 天候: 雨(青)・霧(白)・嵐(紫)の円。強さに応じて濃く
    const CC = ["120,170,255", "235,240,245", "170,110,230"];
    for (const ce of cells) {
      const env = Math.sin(Math.PI * Math.min(1, ce.age / ce.life));
      c.fillStyle = `rgba(${CC[ce.kind]},${(0.12 + 0.3 * env * ce.s).toFixed(2)})`;
      for (const ox of [-this.N, 0, this.N]) for (const oz of [-this.N, 0, this.N]) {
        const cx = ce.x + ox, cz = ce.z + oz;
        if (cx + ce.r < 0 || cz + ce.r < 0 || cx - ce.r > this.N || cz - ce.r > this.N) continue;
        c.beginPath(); c.arc(cx * k, cz * k, ce.r * k, 0, 6.283); c.fill();
      }
    }
    for (const mn of this.mines) {
      if (mn.stock <= 0) continue;
      c.fillStyle = mn.portOwner >= 0 ? (this.colors[mn.portOwner] ?? "#fff") : mn.kind === "gold" ? "#f2c14e" : mn.kind === "iron" ? "#b9cbdc" : "#dfb8ff";
      c.beginPath(); c.arc(mn.x * k, mn.z * k, Math.max(2, mn.r * k * 0.45), 0, 6.283); c.fill();
    }
    const d = Math.max(2, px / 70);
    for (const s of ships) {
      c.fillStyle = this.colors[s.owner] ?? "#fff";
      c.fillRect(s.x * k - d / 2, s.z * k - d / 2, d, d);
      if (selected.has(s.id)) { c.strokeStyle = "#fff"; c.lineWidth = 1; c.strokeRect(s.x * k - d / 2 - 1, s.z * k - d / 2 - 1, d + 2, d + 2); }
    }
    if (view.length === 4) {
      c.strokeStyle = "#ffffffcc"; c.lineWidth = Math.max(1, px / 120);
      c.beginPath();
      view.forEach((p, i) => (i ? c.lineTo(p.x * k, p.z * k) : c.moveTo(p.x * k, p.z * k)));
      c.closePath(); c.stroke();
    }
  }
}

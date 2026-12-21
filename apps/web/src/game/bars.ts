import { COMBAT, BASE, HULLS, type Base, type Ship } from "@fleet/sim";
import * as THREE from "three";
import { OWNER_COLORS } from "./fleet";

/** 体力の棒(2D の重ね描き)。傷ついた艦、選んだ艦、敵に狙われた艦に出す。数が多いときは近いものだけ */
export class Bars {
  readonly el = document.createElement("canvas");
  private ctx = this.el.getContext("2d")!;
  constructor() {
    this.el.id = "bars";
    Object.assign(this.el.style, { position: "fixed", inset: "0", width: "100%", height: "100%", pointerEvents: "none", zIndex: "2" });
    document.body.append(this.el);
  }
  draw(camera: THREE.PerspectiveCamera, ships: readonly Ship[], bases: readonly Base[], drawn: Map<number, THREE.Vector3>, selected: ReadonlySet<number>, half: number): void {
    const w = window.innerWidth, h = window.innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.el.width !== Math.round(w * dpr)) { this.el.width = Math.round(w * dpr); this.el.height = Math.round(h * dpr); }
    const c = this.ctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const p = new THREE.Vector3();
    const bar = (wx: number, wy: number, wz: number, frac: number, width: number, color: string) => {
      p.set(wx, wy, wz).project(camera);
      if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) return;
      const sx = ((p.x + 1) / 2) * w, sy = ((1 - p.y) / 2) * h;
      c.fillStyle = "#000a"; c.fillRect(sx - width / 2 - 1, sy - 1, width + 2, 5);
      c.fillStyle = frac > 0.5 ? "#59e07a" : frac > 0.25 ? "#f0c93a" : "#f05a4a";
      c.fillRect(sx - width / 2, sy, width * Math.max(0, frac), 3);
      c.fillStyle = color; c.fillRect(sx - width / 2, sy + 4, width, 1.5);
    };
    for (const s of ships) {
      const max = COMBAT[s.hull].hp;
      if (s.hp >= max && !selected.has(s.id)) continue;
      const d = drawn.get(s.id);
      if (!d) continue;
      bar(d.x, d.y + 1.6 + HULLS[s.hull].len * 0.1, d.z, s.hp / max, 14 + HULLS[s.hull].len * 4, "#" + OWNER_COLORS[s.owner % 4]!.toString(16).padStart(6, "0"));
    }
    for (const b of bases) {
      if (!b.alive) continue;
      bar(b.x - half, 4.4, b.z - half, b.hp / BASE.hp, 56, "#" + OWNER_COLORS[b.owner % 4]!.toString(16).padStart(6, "0"));
    }
  }
}

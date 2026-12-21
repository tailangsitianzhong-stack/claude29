import * as THREE from "three";
import { HULLS, type Ship } from "@fleet/sim";

/** 選択の輪、選んだ艦の経路の線、行き先の印、矢印、隊形の下見(行き先の輪と向きの線) */
export class Overlay {
  readonly group = new THREE.Group();
  private rings: THREE.InstancedMesh;
  private lines: THREE.LineSegments;
  private marker: THREE.Mesh;
  private markerT = -1;
  private m = new THREE.Matrix4();
  private arrow: THREE.Mesh;
  private arrowPos = new Float32Array(7 * 3);
  private slots: THREE.InstancedMesh;
  private ticks: THREE.LineSegments;
  private ranges: THREE.LineSegments;

  constructor(private half: number) {
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0.85, depthWrite: false });
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), ringMat, 600);
    this.rings.count = 0; this.rings.frustumCulled = false; this.rings.renderOrder = 3;
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0.5, depthWrite: false }));
    this.lines.frustumCulled = false; this.lines.renderOrder = 3;
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
    this.marker.visible = false; this.marker.renderOrder = 4;
    // 矢印: 軸の四角(0-3)と頭の三角(4-6)。平らに海の上へ置く
    const ag = new THREE.BufferGeometry();
    ag.setAttribute("position", new THREE.BufferAttribute(this.arrowPos, 3));
    ag.setIndex([0, 2, 1, 0, 3, 2, 4, 6, 5]);
    this.arrow = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
    this.arrow.visible = false; this.arrow.frustumCulled = false; this.arrow.renderOrder = 5;
    const slotMat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.8, depthWrite: false, depthTest: false });
    this.slots = new THREE.InstancedMesh(new THREE.RingGeometry(0.82, 1, 32).rotateX(-Math.PI / 2), slotMat, 600);
    this.slots.count = 0; this.slots.frustumCulled = false; this.slots.renderOrder = 5;
    this.ticks = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false }));
    this.ticks.frustumCulled = false; this.ticks.renderOrder = 5;
    this.ranges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffa860, transparent: true, opacity: 0.55, depthWrite: false }));
    this.ranges.frustumCulled = false; this.ranges.renderOrder = 3;
    this.group.add(this.ranges, this.rings, this.lines, this.marker, this.arrow, this.slots, this.ticks);
  }

  showMarker(x: number, z: number, t: number): void {
    this.marker.position.set(x - this.half, 0.6, z - this.half);
    this.markerT = t; this.marker.visible = true;
  }

  /** 射程の輪(選んだ艦だけ)。世界座標 */
  setRanges(rs: readonly { x: number; z: number; r: number }[]): void {
    const seg: number[] = [], h = this.half, N = 72;
    for (const c of rs) for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      if (i % 2) continue; // 破線
      seg.push(c.x - h + Math.cos(a0) * c.r, 0.4, c.z - h + Math.sin(a0) * c.r, c.x - h + Math.cos(a1) * c.r, 0.4, c.z - h + Math.sin(a1) * c.r);
    }
    this.ranges.geometry.setAttribute("position", new THREE.Float32BufferAttribute(seg, 3));
  }

  /** 矢印(世界座標)。from が null なら消す。w は軸の幅 */
  setArrow(from: { x: number; z: number } | null, to?: { x: number; z: number }, w = 0.8): void {
    if (!from || !to) { this.arrow.visible = false; return; }
    const dx = to.x - from.x, dz = to.z - from.z, L = Math.hypot(dx, dz);
    if (L < 0.5) { this.arrow.visible = false; return; }
    const ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
    const head = Math.min(L * 0.5, w * 3.2), hw = w * 1.6;
    const bx = to.x - ux * head, bz = to.z - uz * head;
    const y = 0.7, h = this.half;
    const P = [
      from.x + nx * w / 2, from.z + nz * w / 2, from.x - nx * w / 2, from.z - nz * w / 2,
      bx - nx * w / 2, bz - nz * w / 2, bx + nx * w / 2, bz + nz * w / 2,
      bx + nx * hw, bz + nz * hw, bx - nx * hw, bz - nz * hw, to.x, to.z,
    ];
    for (let i = 0; i < 7; i++) { this.arrowPos[i * 3] = P[i * 2]! - h; this.arrowPos[i * 3 + 1] = y; this.arrowPos[i * 3 + 2] = P[i * 2 + 1]! - h; }
    this.arrow.geometry.attributes.position!.needsUpdate = true;
    this.arrow.visible = true;
  }

  /** 隊形の下見: 行き先ごとの輪と向きの線、それに引いた線(line)。空なら消す */
  setSlots(slots: readonly { x: number; z: number; h: number; r: number }[], line?: { ax: number; az: number; bx: number; bz: number }): void {
    const seg: number[] = [], h = this.half;
    let i = 0;
    for (const s of slots) {
      this.m.makeScale(s.r, 1, s.r).setPosition(s.x - h, 0.6, s.z - h);
      this.slots.setMatrixAt(i++, this.m);
      const cx = Math.cos(s.h), cz = Math.sin(s.h);
      seg.push(s.x - h + cx * s.r, 0.6, s.z - h + cz * s.r, s.x - h + cx * s.r * 2.2, 0.6, s.z - h + cz * s.r * 2.2);
    }
    if (line) seg.push(line.ax - h, 0.6, line.az - h, line.bx - h, 0.6, line.bz - h);
    this.slots.count = i;
    this.slots.instanceMatrix.needsUpdate = true;
    this.ticks.geometry.setAttribute("position", new THREE.Float32BufferAttribute(seg, 3));
  }

  update(selected: readonly Ship[], drawn: Map<number, THREE.Vector3>, t: number): void {
    let i = 0;
    const seg: number[] = [];
    for (const s of selected) {
      const p = drawn.get(s.id);
      if (!p) continue;
      const r = HULLS[s.hull].len * 0.6;
      this.m.makeScale(r, 1, r).setPosition(p.x, p.y + 0.5, p.z);
      this.rings.setMatrixAt(i++, this.m);
      if (s.goal && s.path.length) {
        let ax = p.x, az = p.z;
        for (let k = s.pi; k < s.path.length / 2; k++) {
          const bx = s.path[2 * k]! - this.half, bz = s.path[2 * k + 1]! - this.half;
          seg.push(ax, 0.5, az, bx, 0.5, bz);
          ax = bx; az = bz;
        }
      }
    }
    this.rings.count = i;
    this.rings.instanceMatrix.needsUpdate = true;
    this.lines.geometry.setAttribute("position", new THREE.Float32BufferAttribute(seg, 3));
    // 行き先の印: 0.8 秒で広がって消える
    if (this.markerT >= 0) {
      const k = (t - this.markerT) / 0.8;
      if (k > 1) { this.marker.visible = false; this.markerT = -1; }
      else { this.marker.scale.setScalar(1 + k * 1.5); (this.marker.material as THREE.MeshBasicMaterial).opacity = 1 - k; }
    }
  }
}

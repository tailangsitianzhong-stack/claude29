import * as THREE from "three";
import { HULLS, type Ship } from "@fleet/sim";

/** 選択の輪、選んだ艦の経路の線、行き先の印(R2 の仮。R3 で矢印などを足す) */
export class Overlay {
  readonly group = new THREE.Group();
  private rings: THREE.InstancedMesh;
  private lines: THREE.LineSegments;
  private marker: THREE.Mesh;
  private markerT = -1;
  private m = new THREE.Matrix4();

  constructor(private half: number) {
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0.85, depthWrite: false });
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), ringMat, 600);
    this.rings.count = 0; this.rings.frustumCulled = false; this.rings.renderOrder = 3;
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0.5, depthWrite: false }));
    this.lines.frustumCulled = false; this.lines.renderOrder = 3;
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
    this.marker.visible = false; this.marker.renderOrder = 4;
    this.group.add(this.rings, this.lines, this.marker);
  }

  showMarker(x: number, z: number, t: number): void {
    this.marker.position.set(x - this.half, 0.6, z - this.half);
    this.markerT = t; this.marker.visible = true;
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

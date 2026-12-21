import * as THREE from "three";
import type { Base } from "@fleet/sim";
import { OWNER_COLORS } from "./fleet";

/** 母港の表示: 桟橋の台と、勢力の色の旗。落ちたら黒く沈む */
export class BasesView {
  readonly group = new THREE.Group();
  private meshes: THREE.Group[] = [];
  constructor(bases: readonly Base[], private half: number) {
    for (const b of bases) {
      const g = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.4, 0.7, 14), new THREE.MeshLambertMaterial({ color: 0x6a6f73 }));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.12, 6, 28).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: OWNER_COLORS[b.owner % 4] }));
      ring.position.y = 0.45;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.2, 0.9), new THREE.MeshLambertMaterial({ color: 0x9aa0a4 }));
      tower.position.set(-0.8, 1.4, 0);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.55, 0.05), new THREE.MeshBasicMaterial({ color: OWNER_COLORS[b.owner % 4] }));
      flag.position.set(-0.15, 2.3, 0);
      for (const a of [0, 2.1, 4.2]) {
        const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.4, 8), new THREE.MeshLambertMaterial({ color: 0x555a5e }));
        gun.position.set(Math.cos(a) * 1.8, 0.9, Math.sin(a) * 1.8);
        g.add(gun);
      }
      g.add(deck, ring, tower, flag);
      g.position.set(b.x - half, 0.1, b.z - half);
      this.meshes.push(g); this.group.add(g);
    }
  }
  update(bases: readonly Base[], t: number): void {
    bases.forEach((b, i) => {
      const g = this.meshes[i]!;
      g.position.y = b.alive ? 0.1 + Math.sin(t * 0.8 + i) * 0.04 : -0.6;
      g.rotation.z = b.alive ? 0 : 0.35;
      g.visible = true;
    });
  }
}

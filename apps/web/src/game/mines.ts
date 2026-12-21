import * as THREE from "three";
import { type Mine } from "@fleet/sim";
import { OWNER_COLORS } from "./fleet";

const KIND_COLOR: Record<string, number> = { gold: 0xf2c14e, iron: 0x9fb4c8, both: 0xd9a3ff };

/**
 * 鉱区の表示(R5): 輪(広さ)、海から顔を出す鉱石の岩、港(持ち主の色の台・クレーン。Lv で高くなる)。
 * 岩の数は在庫に合わせて減る。掘りきると輪が消えて岩もなくなる。
 */
export class MinesView {
  readonly group = new THREE.Group();
  private items: { ring: THREE.LineLoop; rocks: THREE.Mesh[]; port: THREE.Group; portColor: THREE.MeshBasicMaterial; crane: THREE.Mesh; mine: Mine }[] = [];

  constructor(mines: readonly Mine[], private half: number) {
    for (const m of mines) {
      const col = KIND_COLOR[m.kind]!;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * m.r, 0.25, Math.sin(a) * m.r)); }
      const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthWrite: false }));
      ring.position.set(m.x - half, 0, m.z - half);
      ring.renderOrder = 2;
      const rocks: THREE.Mesh[] = [];
      const n = m.r >= 14 ? 16 : m.r >= 9 ? 10 : 6;
      let rs = m.id * 7919 + 13;
      const rnd = () => ((rs = (rs * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      for (let i = 0; i < n; i++) {
        const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 + rnd() * 0.3, 0), new THREE.MeshLambertMaterial({ color: col, flatShading: true, emissive: col, emissiveIntensity: 0.18 }));
        const a = rnd() * 6.283, d = Math.sqrt(rnd()) * m.r * 0.78;
        rock.position.set(m.x - half + Math.cos(a) * d, 0.1, m.z - half + Math.sin(a) * d);
        rock.scale.set(1 + rnd(), 0.7 + rnd() * 0.8, 1 + rnd());
        rock.rotation.y = rnd() * 6;
        rocks.push(rock); this.group.add(rock);
      }
      const port = new THREE.Group();
      const colorMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.1, 0.6, 12), new THREE.MeshLambertMaterial({ color: 0x6a6f73 }));
      const ringB = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.1, 6, 24).rotateX(Math.PI / 2), colorMat);
      ringB.position.y = 0.35;
      const crane = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1, 0.35), new THREE.MeshLambertMaterial({ color: 0x9aa0a4 }));
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.15, 0.15), new THREE.MeshLambertMaterial({ color: 0x9aa0a4 }));
      arm.position.set(0.7, 0.5, 0); crane.add(arm);
      crane.position.set(-0.6, 0.8, 0);
      port.add(deck, ringB, crane);
      port.position.set(m.x - half, 0.1, m.z - half);
      port.visible = false;
      this.group.add(ring, port);
      this.items.push({ ring, rocks, port, portColor: colorMat, crane, mine: m });
    }
  }

  update(t: number): void {
    for (const it of this.items) {
      const m = it.mine, frac = m.stock / m.max;
      const live = m.stock > 0;
      it.ring.visible = live;
      const shown = Math.ceil(it.rocks.length * frac);
      it.rocks.forEach((r, i) => { r.visible = i < shown; r.position.y = 0.05 + Math.sin(t * 0.9 + i * 1.7) * 0.06; });
      it.port.visible = m.portOwner >= 0;
      if (m.portOwner >= 0) {
        it.portColor.color.setHex(OWNER_COLORS[m.portOwner % 4]!);
        it.crane.scale.y = 0.9 + m.level * 0.45;
        it.crane.position.y = 0.3 + 0.5 * it.crane.scale.y;
        it.port.position.y = 0.1 + Math.sin(t * 0.8 + m.id) * 0.04;
        (it.ring.material as THREE.LineBasicMaterial).color.setHex(OWNER_COLORS[m.portOwner % 4]!);
      } else (it.ring.material as THREE.LineBasicMaterial).color.setHex(KIND_COLOR[m.kind]!);
    }
  }
}

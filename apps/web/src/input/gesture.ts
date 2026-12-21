/**
 * 指の動きを「操作」に読み替える状態機械(画面にもカメラにも触らない。input/gesture.test.ts で確かめる)。
 *
 * 1 本指:
 *  - 自艦の上で押して動かす … 矢印(離すと矢印の先へ、矢印の向きで着く)。始点の近くで離すと取り消し
 *  - 海の上で押して動かす   … カメラを動かす(この状態機械は何もしない)
 *  - 350ms 押し続けてから動かす … 範囲選択の四角
 *  - 展開モードで押して動かす … 隊形の線を引く
 *  - 短く離す … タップ(300ms 以内に近くをもう一度 → ダブルタップ)
 * 2 本指: していた操作を取り消して、カメラに任せる(全部の指が離れるまで)。
 * 長押しの判定は tick(t) で行う(指が止まっていると pointermove が来ないため)。
 */
export type GestureEvent =
  | { t: "tap"; x: number; y: number; ship: number | null; double: boolean }
  | { t: "arrowStart"; ship: number; x: number; y: number }
  | { t: "arrowMove"; x: number; y: number }
  | { t: "arrowEnd"; x: number; y: number; cancel: boolean }
  | { t: "boxStart"; x: number; y: number }
  | { t: "boxMove"; x0: number; y0: number; x: number; y: number }
  | { t: "boxEnd"; x0: number; y0: number; x: number; y: number; cancel: boolean }
  | { t: "lineStart"; x: number; y: number }
  | { t: "lineMove"; x0: number; y0: number; x: number; y: number }
  | { t: "lineEnd"; x0: number; y0: number; x: number; y: number; cancel: boolean }
  | { t: "lock"; on: boolean };

export interface GestureOptions {
  slop: number; // これ以上動いたら「動かした」(px)
  longMs: number; // 長押し
  tapMs: number; // これより長く押したらタップではない
  doubleMs: number; doubleDist: number;
  cancelDist: number; // 矢印をこれより短く離したら取り消し(px)
}
export const DEFAULT_GESTURE: GestureOptions = { slop: 10, longMs: 350, tapMs: 450, doubleMs: 300, doubleDist: 30, cancelDist: 24 };

export interface GestureHost {
  /** 指の下の自艦(なければ null) */
  pickOwn(x: number, y: number): number | null;
  /** 展開モード(線を引く)か */
  deploying(): boolean;
  emit(e: GestureEvent): void;
}

type State =
  | { k: "idle" }
  | { k: "pending"; id: number; x0: number; y0: number; t0: number; x: number; y: number; ship: number | null; long: boolean }
  | { k: "pan"; id: number }
  | { k: "arrow"; id: number; x0: number; y0: number }
  | { k: "box"; id: number; x0: number; y0: number; x: number; y: number }
  | { k: "line"; id: number; x0: number; y0: number }
  | { k: "camera" };

export class Gesture {
  private s: State = { k: "idle" };
  private down = new Set<number>();
  private lastTap: { x: number; y: number; t: number } | null = null;
  private locked = false;

  constructor(private host: GestureHost, private o: GestureOptions = DEFAULT_GESTURE) {}

  get state(): string { return this.s.k; }

  private lock(on: boolean): void {
    if (this.locked === on) return;
    this.locked = on;
    this.host.emit({ t: "lock", on });
  }

  pointerDown(id: number, x: number, y: number, t: number, button = 0): void {
    this.down.add(id);
    if (this.down.size > 1 || button !== 0) { this.abort(x, y); this.s = { k: "camera" }; return; }
    const ship = this.host.pickOwn(x, y);
    this.s = { k: "pending", id, x0: x, y0: y, t0: t, x, y, ship, long: false };
    // 艦の上・展開モードでは、最初からカメラを止める(動かした分だけ画面がずれないように)
    if (ship !== null || this.host.deploying()) this.lock(true);
  }

  pointerMove(id: number, x: number, y: number, t: number): void {
    const s = this.s;
    if (s.k === "pending" && s.id === id) {
      s.x = x; s.y = y;
      this.tick(t);
      if (this.s !== s) { this.pointerMove(id, x, y, t); return; }
      if (Math.hypot(x - s.x0, y - s.y0) <= this.o.slop) return;
      if (this.host.deploying()) {
        this.s = { k: "line", id, x0: s.x0, y0: s.y0 };
        this.host.emit({ t: "lineStart", x: s.x0, y: s.y0 });
        this.host.emit({ t: "lineMove", x0: s.x0, y0: s.y0, x, y });
      } else if (s.ship !== null) {
        this.s = { k: "arrow", id, x0: s.x0, y0: s.y0 };
        this.host.emit({ t: "arrowStart", ship: s.ship, x: s.x0, y: s.y0 });
        this.host.emit({ t: "arrowMove", x, y });
      } else {
        this.s = { k: "pan", id };
      }
      return;
    }
    if (s.k === "arrow" && s.id === id) this.host.emit({ t: "arrowMove", x, y });
    else if (s.k === "box" && s.id === id) { s.x = x; s.y = y; this.host.emit({ t: "boxMove", x0: s.x0, y0: s.y0, x, y }); }
    else if (s.k === "line" && s.id === id) this.host.emit({ t: "lineMove", x0: s.x0, y0: s.y0, x, y });
  }

  pointerUp(id: number, x: number, y: number, t: number): void {
    if (!this.down.delete(id)) return;
    const s = this.s;
    if (s.k === "camera") { if (!this.down.size) this.reset(); return; }
    if (!("id" in s) || s.id !== id) return;
    if (s.k === "pending") {
      if (!s.long && t - s.t0 <= this.o.tapMs && Math.hypot(x - s.x0, y - s.y0) <= this.o.slop) {
        const lt = this.lastTap;
        const double = !!lt && t - lt.t <= this.o.doubleMs && Math.hypot(x - lt.x, y - lt.y) <= this.o.doubleDist;
        this.lastTap = double ? null : { x, y, t };
        this.host.emit({ t: "tap", x: s.x0, y: s.y0, ship: s.ship, double });
      }
    } else if (s.k === "arrow") {
      this.host.emit({ t: "arrowEnd", x, y, cancel: Math.hypot(x - s.x0, y - s.y0) < this.o.cancelDist });
    } else if (s.k === "box") {
      const small = Math.abs(x - s.x0) < this.o.slop && Math.abs(y - s.y0) < this.o.slop;
      this.host.emit({ t: "boxEnd", x0: s.x0, y0: s.y0, x, y, cancel: small });
    } else if (s.k === "line") {
      this.host.emit({ t: "lineEnd", x0: s.x0, y0: s.y0, x, y, cancel: false });
    }
    this.reset();
  }

  /** 指がシステムに取られた(着信・通知など) */
  pointerCancel(id: number): void {
    if (!this.down.delete(id)) return;
    this.abort(0, 0);
    this.s = this.down.size ? { k: "camera" } : { k: "idle" };
    if (!this.down.size) this.lock(false);
  }

  /** 毎フレーム: 長押しの判定 */
  tick(t: number): void {
    const s = this.s;
    if (s.k !== "pending" || s.long) return;
    if (t - s.t0 < this.o.longMs || Math.hypot(s.x - s.x0, s.y - s.y0) > this.o.slop) return;
    if (this.host.deploying()) return; // 展開モードでは、長押しも線を引く操作のまま
    s.long = true;
    this.s = { k: "box", id: s.id, x0: s.x0, y0: s.y0, x: s.x, y: s.y };
    this.lock(true);
    this.host.emit({ t: "boxStart", x: s.x0, y: s.y0 });
  }

  /** していた操作を取り消す(2 本目の指など) */
  private abort(x: number, y: number): void {
    const s = this.s;
    if (s.k === "arrow") this.host.emit({ t: "arrowEnd", x, y, cancel: true });
    else if (s.k === "box") this.host.emit({ t: "boxEnd", x0: s.x0, y0: s.y0, x: s.x, y: s.y, cancel: true });
    else if (s.k === "line") this.host.emit({ t: "lineEnd", x0: s.x0, y0: s.y0, x, y, cancel: true });
    this.lock(false);
  }

  private reset(): void {
    this.s = { k: "idle" };
    this.lock(false);
  }
}

/** 矢印の先: 指より少し上(指で隠れないように)。動かした距離に応じて 0 → off px */
export function arrowTip(x0: number, y0: number, x: number, y: number, off = 40): { x: number; y: number } {
  const d = Math.hypot(x - x0, y - y0);
  return { x, y: y - Math.min(off, d * 0.5) };
}

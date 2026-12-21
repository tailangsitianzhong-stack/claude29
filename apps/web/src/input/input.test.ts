import { describe, expect, it } from "vitest";
import { arrowOrders, formation, wrap, abreastGap, columnGap, type Unit } from "./formation";
import { Gesture, type GestureEvent } from "./gesture";

function host(shipAt: (x: number, y: number) => number | null = () => null, deploy = false) {
  const ev: GestureEvent[] = [];
  const h = { pickOwn: shipAt, deploying: () => deploy, emit: (e: GestureEvent) => ev.push(e) };
  return { ev, h, kinds: () => ev.map((e) => e.t) };
}

describe("ジェスチャー", () => {
  it("短く押して離す → タップ。すぐもう一度 → ダブルタップ", () => {
    const { ev, h } = host(() => 7);
    const g = new Gesture(h);
    g.pointerDown(1, 100, 100, 0); g.pointerUp(1, 102, 101, 120);
    g.pointerDown(2, 104, 100, 250); g.pointerUp(2, 104, 100, 330);
    const taps = ev.filter((e) => e.t === "tap");
    expect(taps).toHaveLength(2);
    expect(taps[0]).toMatchObject({ ship: 7, double: false });
    expect(taps[1]).toMatchObject({ ship: 7, double: true });
  });

  it("自艦から引く → 矢印。カメラは止める。始点の近くで離すと取り消し", () => {
    const { ev, h, kinds } = host((x) => (x < 120 ? 3 : null));
    const g = new Gesture(h);
    g.pointerDown(1, 100, 100, 0);
    g.pointerMove(1, 160, 100, 50);
    g.pointerMove(1, 220, 90, 90);
    g.pointerUp(1, 220, 90, 120);
    expect(kinds()).toEqual(["lock", "arrowStart", "arrowMove", "arrowMove", "arrowEnd", "lock"]);
    expect(ev.find((e) => e.t === "arrowEnd")).toMatchObject({ cancel: false });
    ev.length = 0;
    g.pointerDown(1, 100, 100, 1000); g.pointerMove(1, 130, 100, 1050); g.pointerUp(1, 110, 100, 1100);
    expect(ev.find((e) => e.t === "arrowEnd")).toMatchObject({ cancel: true });
  });

  it("海を引く → カメラ任せ(何も出さない)", () => {
    const { kinds } = host();
    const { h, ev } = host();
    const g = new Gesture(h);
    g.pointerDown(1, 100, 100, 0); g.pointerMove(1, 200, 100, 50); g.pointerUp(1, 200, 100, 80);
    expect(ev).toEqual([]);
    expect(kinds()).toEqual([]);
  });

  it("長押し(350ms)してから引く → 範囲選択の四角", () => {
    const { ev, h, kinds } = host();
    const g = new Gesture(h);
    g.pointerDown(1, 100, 100, 0);
    g.tick(200); expect(kinds()).toEqual([]);
    g.tick(360);
    g.pointerMove(1, 180, 220, 400);
    g.pointerUp(1, 180, 220, 500);
    expect(kinds()).toEqual(["lock", "boxStart", "boxMove", "boxEnd", "lock"]);
    expect(ev.at(-2)).toMatchObject({ t: "boxEnd", x0: 100, y0: 100, x: 180, y: 220, cancel: false });
  });

  it("長押ししただけで離す → 何も選ばない(取り消し)。タップにもならない", () => {
    const { ev, h } = host();
    const g = new Gesture(h);
    g.pointerDown(1, 100, 100, 0); g.tick(400); g.pointerUp(1, 101, 100, 420);
    expect(ev.some((e) => e.t === "tap")).toBe(false);
    expect(ev.find((e) => e.t === "boxEnd")).toMatchObject({ cancel: true });
  });

  it("展開モード → 線を引く。長押しでも四角にならない", () => {
    const { ev, h, kinds } = host(() => 5, true);
    const g = new Gesture(h);
    g.pointerDown(1, 50, 300, 0); g.tick(500);
    g.pointerMove(1, 250, 300, 600); g.pointerUp(1, 250, 300, 700);
    expect(kinds()).toEqual(["lock", "lineStart", "lineMove", "lineEnd", "lock"]);
    expect(ev.find((e) => e.t === "lineEnd")).toMatchObject({ x0: 50, x: 250, cancel: false });
  });

  it("2 本目の指 → していた操作を取り消してカメラへ。全部離すまで何もしない", () => {
    const { ev, h, kinds } = host(() => 1);
    const g = new Gesture(h);
    g.pointerDown(1, 100, 100, 0); g.pointerMove(1, 150, 100, 30);
    g.pointerDown(2, 300, 300, 40);
    g.pointerMove(1, 170, 100, 60); g.pointerUp(2, 300, 300, 80); g.pointerMove(1, 200, 100, 90); g.pointerUp(1, 200, 100, 100);
    expect(kinds()).toEqual(["lock", "arrowStart", "arrowMove", "arrowEnd", "lock"]);
    expect(ev.find((e) => e.t === "arrowEnd")).toMatchObject({ cancel: true });
    expect(g.state).toBe("idle");
  });
});

const U = (id: number, x: number, z: number, h = 0, len = 3, r = 1.4): Unit => ({ id, x, z, h, len, r });
const minDist = (s: { x: number; z: number }[]) => {
  let m = Infinity;
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) m = Math.min(m, Math.hypot(s[i]!.x - s[j]!.x, s[i]!.z - s[j]!.z));
  return m;
};

describe("隊形", () => {
  // 艦隊は z = 20 あたり(下)にいて、z = 60 に x 方向の線を引く
  const fleet = [U(1, 40, 20), U(2, 44, 22), U(3, 48, 18), U(4, 52, 21, 0, 5.5, 2.4), U(5, 56, 20)];
  const a = { x: 30, z: 60 }, b = { x: 70, z: 60 };

  it("横陣: 線の上に等間隔、艦隊から見て向こう向き(+z)、投影の順", () => {
    const s = formation("line", fleet, a, b);
    expect(s).toHaveLength(5);
    for (const p of s) { expect(p.z).toBeCloseTo(60); expect(wrap(p.h - Math.PI / 2)).toBeCloseTo(0); }
    const xs = [1, 2, 3, 4, 5].map((id) => s.find((p) => p.id === id)!.x);
    expect(xs).toEqual([...xs].sort((p, q) => p - q));
    expect(xs[0]).toBeCloseTo(30); expect(xs[4]).toBeCloseTo(70);
  });

  it("線を逆に引いても、向きは艦隊から離れる側", () => {
    const s = formation("line", fleet, b, a);
    for (const p of s) expect(wrap(p.h - Math.PI / 2)).toBeCloseTo(0);
  });

  it("縦陣: 線に沿って a→b 向き、先頭は b 側、間隔は最小以上", () => {
    const s = formation("column", fleet, a, b);
    for (const p of s) { expect(p.z).toBeCloseTo(60); expect(wrap(p.h)).toBeCloseTo(0); }
    expect(minDist(s)).toBeGreaterThanOrEqual(columnGap(fleet) - 1e-9);
  });

  it("短い線(タップ)でも、最小の間隔で並び、重心から点へ向かう向き", () => {
    for (const k of ["line", "column", "wedge", "ring"] as const) {
      const s = formation(k, fleet, { x: 48, z: 80 }, { x: 48, z: 80 });
      expect(s).toHaveLength(5);
      expect(new Set(s.map((p) => p.id)).size).toBe(5);
      expect(minDist(s)).toBeGreaterThanOrEqual(Math.min(abreastGap(fleet), columnGap(fleet)) * 0.99);
      for (const p of s) expect(Math.abs(wrap(p.h - Math.PI / 2))).toBeLessThan(0.1);
    }
  });

  it("楔形: 先頭が一番前、翼は後ろへ", () => {
    const s = formation("wedge", fleet, a, b);
    const f = s.map((p) => p.z);
    const lead = s.reduce((m, p) => (p.z > m.z ? p : m));
    expect(lead.x).toBeCloseTo(50);
    expect(Math.max(...f) - Math.min(...f)).toBeGreaterThan(2);
  });

  it("輪形: いちばん大きい艦が中心、残りは輪の上", () => {
    const s = formation("ring", fleet, a, b);
    const c = s.find((p) => p.id === 4)!;
    expect(c.x).toBeCloseTo(50); expect(c.z).toBeCloseTo(60);
    for (const p of s) if (p.id !== 4) expect(Math.hypot(p.x - 50, p.z - 60)).toBeCloseTo(20);
  });

  it("矢印: つかんだ艦は先へ、ほかは位置関係を保って回る", () => {
    const us = [U(1, 10, 10, 0), U(2, 10, 14, 0), U(3, 6, 10, 0)];
    const s = arrowOrders(us, 1, { x: 50, z: 50 }, Math.PI / 2);
    const g = (id: number) => s.find((p) => p.id === id)!;
    expect(g(1)).toMatchObject({ x: 50, z: 50 });
    // 90° 回す: (0,+4) → (-4,0)、(-4,0) → (0,-4)
    expect(g(2).x).toBeCloseTo(46); expect(g(2).z).toBeCloseTo(50);
    expect(g(3).x).toBeCloseTo(50); expect(g(3).z).toBeCloseTo(46);
    for (const p of s) expect(p.h).toBeCloseTo(Math.PI / 2);
  });
});

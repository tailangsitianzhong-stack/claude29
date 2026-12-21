import * as THREE from "three";
import type { HullId } from "@fleet/sim";
/**
 * 艦の形を設計データから作る(R4b)。docs/r4b-ships.md
 * 船体は断面(艦首〜艦尾の「ステーション」)を並べた曲面で、舷弧(艦首・艦尾が高い)・艦首の傾き・フレア・艦尾の絞りを持つ。
 * 上部構造(艦橋の段、煙突、マスト、カタパルトなど)は箱と筒の組み合わせ。砲塔は別メッシュ(旋回・反動のため)。
 * 板の継ぎ目・甲板の板張り・窓・錆・喫水線は、形ではなくシェーダ(fleet.ts)で描く。aSurf で面の種類を伝える:
 *   0 船体の鋼板 / 0.25 迷彩つきの鋼板 / 1 甲板 / 2 上部構造 / 3 金属(砲・マスト) / 4 勢力の色
 * 向きは +x が艦首、y が上(喫水線が 0)。単位は u。
 */
export declare const SURF: {
    hull: number;
    camo: number;
    deck: number;
    sup: number;
    metal: number;
    team: number;
};
interface Tier {
    x: number;
    l: number;
    w: number;
    y0: number;
    h: number;
    z?: number;
    surf?: number;
}
interface Funnel {
    x: number;
    y0: number;
    h: number;
    r: number;
    rake: number;
}
interface Mast {
    x: number;
    y0: number;
    h: number;
    r: number;
    yard?: number;
}
export interface Mount {
    x: number;
    y0: number;
    face: 0 | 1;
    s: number;
}
interface Design {
    /** 船体: 幅 B、喫水 draft、乾舷 free、舷弧 sheer、艦首の傾き rake、フレア、船体の色と迷彩 */
    B: number;
    draft: number;
    free: number;
    sheer: number;
    rake: number;
    flare: number;
    hullCol: [number, number, number];
    deckCol: [number, number, number];
    supCol: [number, number, number];
    camo: boolean;
    tiers: Tier[];
    funnels: Funnel[];
    masts: Mast[];
    mounts: Mount[];
    /** 砲塔: 半径・高さ・砲身の数・砲身の長さ */
    turret: {
        r: number;
        h: number;
        n: number;
        barrel: number;
    };
}
/** 艦の中心線での甲板の高さ(x は艦首が +) */
export declare function deckY(d: Design, L: number, x: number): number;
export interface TurretDef {
    geo: THREE.BufferGeometry;
    mounts: Mount[];
    y: number[];
}
export interface ShipKit {
    lod: THREE.BufferGeometry[];
    turret: TurretDef;
    /** 砲塔の位置(艦の中心からの x、甲板の高さ y)を、LOD ごとの艦の長さ L のぶんだけ求めたもの */
    mountPos: {
        x: number;
        y: number;
        face: 0 | 1;
        s: number;
    }[];
    /** 砲口の位置(艦の中心から、砲塔の向きに沿って): 砲煙の出る場所 */
    muzzle: number;
}
export declare function turretGeometry(d: Design): THREE.BufferGeometry;
/** 設計から LOD 3 段階の船体と砲塔を作る */
export declare function buildKit(hull: HullId): ShipKit;
export {};

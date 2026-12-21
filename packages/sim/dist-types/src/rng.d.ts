/** 決定論の乱数(mulberry32)。状態は 32 bit 整数 1 つなので、state に保存できる。 */
export interface Rng {
    s: number;
}
export declare function makeRng(seed: number): Rng;
/** [0, 1) */
export declare function rnd(r: Rng): number;
/** [lo, hi] の整数 */
export declare function rndInt(r: Rng, lo: number, hi: number): number;

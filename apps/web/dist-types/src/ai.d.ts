import { type Command, type World } from "@fleet/sim";
/**
 * 相手(仮の AI)の経済(R5)。3 秒ごとに呼ぶ。
 * - 採掘艦を、港のない(または空きのある自分の)鉱区へ送る。着いたら港を建て、お金があれば強化する。
 * - 母港で艦を造る: 採掘艦を港の数に合わせて確保し、あとは駆逐艦・巡洋艦・哨戒艇・戦艦を順に。
 */
export declare function aiEconomy(w: World, out: Command[], players: number[]): void;

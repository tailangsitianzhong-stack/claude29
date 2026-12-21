/**
 * 鉱区の配置(R5)。母港 0 の側で候補を探し、残りは 90° 回転で写す(対称)。中央に大鉱脈を 1 つ。
 * 決定論: 探す順番は固定。母港から深い艦(巡洋艦)が行けることを経路探索で確かめる。
 */
import { type MapData } from "./map";
import type { Mine } from "./economy";
export type MineKind = "gold" | "iron" | "both";
export declare function placeMines(m: MapData): Mine[];

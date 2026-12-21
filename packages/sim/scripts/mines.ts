import { createWorld } from "../src/world";
for (const seed of [1, 2, 3]) { const w = createWorld(seed); console.log(seed, w.state.mines.length, w.state.mines.slice(0, 5).map((m) => `${m.kind}${m.r}@${m.x.toFixed(0)},${m.z.toFixed(0)}`).join(" ")); }

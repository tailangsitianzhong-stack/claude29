import { execSync } from "node:child_process";
import { defineConfig } from "vite";

// 画面の版(スマホで「いまどの版を開いているか」を確かめるための印)
function stamp(): string {
  let h = "dev";
  try { h = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { /* git なし */ }
  const t = new Date(Date.now() + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ");
  return `${h} ${t}`;
}

export default defineConfig({ define: { __BUILD__: JSON.stringify(stamp()) } });

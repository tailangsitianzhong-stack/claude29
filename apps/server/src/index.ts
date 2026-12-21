/** 画面を配る Worker。公開のとき scripts/deploy.mjs が apps/web/dist を assets.generated.ts に埋め込む。 */
import { ASSETS } from "./assets.generated";

const decoded = new Map<string, Uint8Array>();

export default {
  async fetch(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("method not allowed", { status: 405 });
    const a = ASSETS[pathname] ?? (pathname.startsWith("/assets/") || pathname.includes(".") ? undefined : ASSETS["/index.html"]);
    if (!a) return new Response("not found", { status: 404 });
    const headers = { "content-type": a.type, "cache-control": pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" };
    if (!a.base64) return new Response(req.method === "HEAD" ? null : a.body, { headers });
    let bytes = decoded.get(pathname);
    if (!bytes) decoded.set(pathname, (bytes = Uint8Array.from(atob(a.body), (c) => c.charCodeAt(0))));
    return new Response(req.method === "HEAD" ? null : (bytes as unknown as BodyInit), { headers });
  },
} satisfies ExportedHandler;

/** R1 の確認用パネル(右上)。海況・風向・画質・角度を触って、波の見え方と重さを確かめる。 */
export interface PanelItem { label: string; value: () => string; onMinus: () => void; onPlus: () => void }

export function buildPanel(items: PanelItem[]): void {
  const css = document.createElement("style");
  css.textContent = `
  #panel{position:fixed;right:max(8px,env(safe-area-inset-right));top:max(8px,env(safe-area-inset-top));display:grid;grid-template-columns:auto auto auto auto;gap:4px 4px;align-items:center;background:#06141fcc;padding:6px 8px;border-radius:10px;font-size:12px;color:#dff1f8;z-index:3}
  #panel b{font-weight:500;opacity:.75;padding-right:2px}
  #panel button{min-width:40px;height:36px;border:0;border-radius:8px;background:#164a66;color:#fff;font-size:16px;touch-action:manipulation}
  #panel button:active{background:#1f6b94}
  #panel span.v{min-width:4.2em;text-align:center}`;
  document.head.append(css);
  const root = document.createElement("div");
  root.id = "panel";
  const spans: (() => void)[] = [];
  for (const it of items) {
    const l = document.createElement("b"); l.textContent = it.label;
    const m = document.createElement("button"); m.textContent = "−";
    const v = document.createElement("span"); v.className = "v";
    const p = document.createElement("button"); p.textContent = "＋";
    const refresh = () => { v.textContent = it.value(); };
    m.onclick = () => { it.onMinus(); refresh(); };
    p.onclick = () => { it.onPlus(); refresh(); };
    refresh(); spans.push(refresh);
    root.append(l, m, v, p);
  }
  for (const ev of ["pointerdown", "pointermove", "touchstart"]) root.addEventListener(ev, (e) => e.stopPropagation());
  document.body.append(root);
  setInterval(() => spans.forEach((f) => f()), 500);
}

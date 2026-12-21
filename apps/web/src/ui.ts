/** R1 の確認用パネル(右上)。海況・風向・画質・角度を触って、波の見え方と重さを確かめる。 */
export interface PanelItem { label: string; value: () => string; onMinus: () => void; onPlus: () => void }

export interface PanelAction { label: string; onClick: () => void }

export function buildPanel(items: PanelItem[], actions: PanelAction[] = []): void {
  const css = document.createElement("style");
  css.textContent = `
  #panel{position:fixed;right:max(8px,env(safe-area-inset-right));top:max(8px,env(safe-area-inset-top));display:grid;grid-template-columns:auto auto auto auto;gap:4px 4px;align-items:center;background:#06141fcc;padding:6px 8px;border-radius:10px;font-size:12px;color:#dff1f8;z-index:3}
  #panel b{font-weight:500;opacity:.75;padding-right:2px}
  #panel button{min-width:40px;height:36px;border:0;border-radius:8px;background:#164a66;color:#fff;font-size:16px;touch-action:manipulation}
  #panel button:active{background:#1f6b94}
  #panel span.v{min-width:4.2em;text-align:center}
  #panel .acts{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px;max-width:250px}
  #panel .acts button{font-size:13px;padding:0 8px;flex:1 1 auto}`;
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
  if (actions.length) {
    const row = document.createElement("div");
    row.className = "acts";
    for (const a of actions) {
      const b = document.createElement("button");
      b.textContent = a.label; b.onclick = a.onClick;
      row.append(b);
    }
    root.append(row);
  }
  for (const ev of ["pointerdown", "pointermove", "touchstart"]) root.addEventListener(ev, (e) => e.stopPropagation());
  document.body.append(root);
  setInterval(() => spans.forEach((f) => f()), 500);
}

/** 結果の表示(大きく出して、コピーできる)。コピーが禁止されている環境でも、文字を選んで取れる */
export function showReport(title: string, text: string): void {
  document.getElementById("report")?.remove();
  const css = document.getElementById("report-css") ?? Object.assign(document.createElement("style"), { id: "report-css" });
  css.textContent = `
  #report{position:fixed;inset:0;background:#000b;z-index:10;display:flex;align-items:center;justify-content:center;padding:max(10px,env(safe-area-inset-top)) max(10px,env(safe-area-inset-right)) max(10px,env(safe-area-inset-bottom)) max(10px,env(safe-area-inset-left))}
  #report .box{background:#0b2233;color:#e6f4fa;border-radius:12px;padding:12px;width:min(640px,100%);max-height:100%;display:flex;flex-direction:column;gap:8px}
  #report h3{margin:0;font-size:15px}
  #report textarea{flex:1;min-height:150px;background:#06141f;color:#cfe9f4;border:1px solid #245;border-radius:8px;font:12px/1.5 ui-monospace,Menlo,monospace;padding:8px;resize:none;-webkit-user-select:text;user-select:text}
  #report .row{display:flex;gap:8px;justify-content:flex-end}
  #report button{height:40px;min-width:96px;border:0;border-radius:8px;background:#1f6b94;color:#fff;font-size:14px;touch-action:manipulation}`;
  document.head.append(css);
  const root = document.createElement("div");
  root.id = "report";
  const box = document.createElement("div"); box.className = "box";
  const h = document.createElement("h3"); h.textContent = title;
  const ta = document.createElement("textarea"); ta.value = text; ta.readOnly = true;
  const row = document.createElement("div"); row.className = "row";
  const copy = document.createElement("button"); copy.textContent = "コピー";
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(text); copy.textContent = "コピーしました"; }
    catch { ta.focus(); ta.select(); copy.textContent = "選択しました(長押しでコピー)"; }
  };
  const close = document.createElement("button"); close.textContent = "閉じる"; close.onclick = () => root.remove();
  row.append(copy, close);
  box.append(h, ta, row); root.append(box);
  for (const ev of ["pointerdown", "pointermove", "touchstart"]) root.addEventListener(ev, (e) => e.stopPropagation());
  document.body.append(root);
}

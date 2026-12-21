/**
 * 縦画面を主にした操作の画面(R3)。
 * - 下: 命令の列(展開・停止・元に戻す・全艦・解除)。親指が届くところ
 * - 左下: 小さな地図(minimap.ts)
 * - 上の真ん中: 選んでいる艦の数と内訳
 * - 下の右(命令の列の上): 隊形のチップ(展開中と、展開したあと 6 秒)
 * - 右上: ⚙(海況・画質などの調整パネルを開く)
 */
export interface HudActions {
  deploy(): void; stop(): void; undo(): void; all(): void; clear(): void;
  formation(kind: string): void;
}

const CSS = `
#bar{position:fixed;left:0;right:0;bottom:0;display:flex;gap:6px;padding:6px max(8px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left));background:linear-gradient(#06141f00,#06141fd9 35%);z-index:4}
#bar button{flex:1 1 0;height:52px;border:0;border-radius:12px;background:#123c54e6;color:#eaf7fc;font-size:15px;font-weight:600;touch-action:manipulation;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;line-height:1.1}
#bar button small{font-size:10px;font-weight:400;opacity:.7}
#bar button:active{background:#1f6b94}
#bar button.on{background:#c79a12;color:#1b1300}
#bar button:disabled{opacity:.4}
#minimap{position:fixed;left:max(8px,env(safe-area-inset-left));bottom:calc(74px + env(safe-area-inset-bottom));width:min(36vw,150px);height:min(36vw,150px);border-radius:10px;border:1px solid #9fd6ea66;box-shadow:0 2px 8px #0008;z-index:4;touch-action:none}
#selchip{position:fixed;left:50%;transform:translateX(-50%);top:calc(max(8px,env(safe-area-inset-top)) + 22px);background:#06141fcc;padding:6px 12px;border-radius:16px;font-size:13px;z-index:4;pointer-events:none;white-space:nowrap;display:none}
#forms{position:fixed;right:max(8px,env(safe-area-inset-right));bottom:calc(74px + env(safe-area-inset-bottom));display:none;flex-direction:column;gap:6px;z-index:4}
#forms button{width:64px;height:44px;border:0;border-radius:10px;background:#123c54e6;color:#fff;font-size:15px;touch-action:manipulation}
#forms button.on{background:#c79a12;color:#1b1300}
#toast{position:fixed;left:50%;top:calc(max(8px,env(safe-area-inset-top)) + 64px);transform:translateX(-50%);background:#06141fe6;padding:10px 16px;border-radius:12px;font-size:14px;z-index:6;pointer-events:none;opacity:0;transition:opacity .25s;white-space:pre-line;text-align:center;max-width:86vw}
#gear{position:fixed;right:max(8px,env(safe-area-inset-right));top:max(8px,env(safe-area-inset-top));width:44px;height:44px;border:0;border-radius:12px;background:#06141fcc;color:#fff;font-size:22px;z-index:5;touch-action:manipulation}
#panel{top:calc(max(8px,env(safe-area-inset-top)) + 50px)!important;display:none!important}
#panel.open{display:grid!important}
#endcard{position:fixed;inset:0;background:#000a;z-index:9;display:flex;align-items:center;justify-content:center;text-align:center}
#endcard>div{background:#0b2233;padding:22px 28px;border-radius:14px}
#endcard h2{margin:0 0 6px;font-size:28px}
#endcard button{margin-top:10px;height:46px;padding:0 22px;border:0;border-radius:10px;background:#1f6b94;color:#fff;font-size:16px}
#boxsel{position:fixed;border:1.5px dashed #9ff3ff;background:#9ff3ff22;z-index:3;pointer-events:none;display:none}
@media (orientation:landscape){
  #bar{left:auto;width:min(520px,60vw);background:none}
  #minimap{bottom:max(8px,env(safe-area-inset-bottom));width:min(26vh,150px);height:min(26vh,150px)}
  #forms{flex-direction:row;bottom:calc(70px + env(safe-area-inset-bottom))}
}`;

const stop = (el: HTMLElement) => { for (const ev of ["pointerdown", "pointermove", "pointerup", "touchstart"]) el.addEventListener(ev, (e) => e.stopPropagation()); };

export class Hud {
  private deployBtn: HTMLButtonElement;
  private undoBtn: HTMLButtonElement;
  private selchip: HTMLDivElement;
  private forms: HTMLDivElement;
  private formBtns = new Map<string, HTMLButtonElement>();
  private toastEl: HTMLDivElement;
  private toastT = 0;
  private formsUntil = 0;
  readonly box: HTMLDivElement;

  constructor(act: HudActions, formations: { kind: string; name: string }[]) {
    document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
    const bar = document.createElement("div"); bar.id = "bar";
    const mk = (label: string, sub: string, fn: () => void) => {
      const b = document.createElement("button");
      b.innerHTML = `${label}<small>${sub}</small>`;
      b.onclick = fn; bar.append(b); return b;
    };
    this.deployBtn = mk("展開", "線を引く", act.deploy);
    mk("停止", "その場", act.stop);
    this.undoBtn = mk("戻す", "直前の命令", act.undo);
    mk("全艦", "選ぶ", act.all);
    mk("解除", "選択", act.clear);
    stop(bar);

    this.forms = document.createElement("div"); this.forms.id = "forms";
    for (const f of formations) {
      const b = document.createElement("button");
      b.textContent = f.name; b.onclick = () => act.formation(f.kind);
      this.formBtns.set(f.kind, b); this.forms.append(b);
    }
    stop(this.forms);

    this.selchip = document.createElement("div"); this.selchip.id = "selchip";
    this.toastEl = document.createElement("div"); this.toastEl.id = "toast";
    this.box = document.createElement("div"); this.box.id = "boxsel";

    const gear = document.createElement("button"); gear.id = "gear"; gear.textContent = "⚙";
    gear.onclick = () => document.getElementById("panel")?.classList.toggle("open");
    stop(gear);
    document.body.append(bar, this.forms, this.selchip, this.toastEl, this.box, gear);
  }

  setDeploying(on: boolean): void { this.deployBtn.classList.toggle("on", on); }
  setUndo(n: number): void { this.undoBtn.disabled = n === 0; }

  /** 隊形のチップを出す(until: この時刻(秒)まで。Infinity で出しっぱなし、0 で消す) */
  showForms(until: number, current: string): void {
    this.formsUntil = until;
    for (const [k, b] of this.formBtns) b.classList.toggle("on", k === current);
  }

  setSelection(text: string): void {
    this.selchip.style.display = text ? "block" : "none";
    if (this.selchip.textContent !== text) this.selchip.textContent = text;
  }

  toast(text: string, sec = 2.2): void {
    this.toastEl.textContent = text;
    this.toastEl.style.opacity = "1";
    clearTimeout(this.toastT);
    this.toastT = window.setTimeout(() => (this.toastEl.style.opacity = "0"), sec * 1000);
  }

  setBox(r: { x0: number; y0: number; x: number; y: number } | null): void {
    if (!r) { this.box.style.display = "none"; return; }
    Object.assign(this.box.style, {
      display: "block", left: `${Math.min(r.x0, r.x)}px`, top: `${Math.min(r.y0, r.y)}px`,
      width: `${Math.abs(r.x - r.x0)}px`, height: `${Math.abs(r.y - r.y0)}px`,
    });
  }

  update(t: number): void {
    const show = t < this.formsUntil;
    const d = show ? "flex" : "none";
    if (this.forms.style.display !== d) this.forms.style.display = d;
  }
}

export function vibrate(ms = 12): void {
  try { navigator.vibrate?.(ms); } catch { /* 対応していない端末 */ }
}

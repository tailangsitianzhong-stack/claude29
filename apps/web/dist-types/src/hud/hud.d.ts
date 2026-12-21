/**
 * 縦画面を主にした操作の画面(R3)。
 * - 下: 命令の列(展開・停止・元に戻す・全艦・解除)。親指が届くところ
 * - 左下: 小さな地図(minimap.ts)
 * - 上の真ん中: 選んでいる艦の数と内訳
 * - 下の右(命令の列の上): 隊形のチップ(展開中と、展開したあと 6 秒)
 * - 右上: ⚙(海況・画質などの調整パネルを開く)
 */
export interface BuildItem {
    hull: string;
    name: string;
    cost: string;
    time: number;
    pop: number;
    ok: boolean;
}
export interface EconView {
    res: string;
    items: BuildItem[];
    queue: {
        name: string;
        frac: number;
    }[];
    popText: string;
}
export interface HudActions {
    build(hull: string): void;
    cancelBuild(): void;
    deploy(): void;
    stop(): void;
    undo(): void;
    all(): void;
    clear(): void;
    formation(kind: string): void;
}
export declare class Hud {
    private deployBtn;
    private undoBtn;
    private selchip;
    private forms;
    private formBtns;
    private toastEl;
    private toastT;
    private formsUntil;
    readonly box: HTMLDivElement;
    private resEl;
    private wxEl;
    private ctxBtn;
    private ctxFn;
    private sheet;
    private act;
    private sheetOpen;
    private sheetKey;
    private toggleSheet;
    /** 経済の表示(毎フレーム呼んでよい。変わったときだけ書き換える) */
    setEcon(v: EconView): void;
    /** 天候の表示(HTML)。変わったときだけ書き換える */
    setWx(html: string): void;
    /** 状況に応じたボタン(港を建てる・強化)。null で消す */
    setCtx(label: string | null, fn: (() => void) | null, enabled?: boolean): void;
    constructor(act: HudActions, formations: {
        kind: string;
        name: string;
    }[]);
    setDeploying(on: boolean): void;
    setUndo(n: number): void;
    /** 隊形のチップを出す(until: この時刻(秒)まで。Infinity で出しっぱなし、0 で消す) */
    showForms(until: number, current: string): void;
    setSelection(text: string): void;
    toast(text: string, sec?: number): void;
    setBox(r: {
        x0: number;
        y0: number;
        x: number;
        y: number;
    } | null): void;
    update(t: number): void;
}
export declare function vibrate(ms?: number): void;

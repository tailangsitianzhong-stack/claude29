/** R1 の確認用パネル(右上)。海況・風向・画質・角度を触って、波の見え方と重さを確かめる。 */
export interface PanelItem {
    label: string;
    value: () => string;
    onMinus: () => void;
    onPlus: () => void;
}
export interface PanelAction {
    label: string;
    onClick: () => void;
}
export declare function buildPanel(items: PanelItem[], actions?: PanelAction[]): void;
/** 結果の表示(大きく出して、コピーできる)。コピーが禁止されている環境でも、文字を選んで取れる */
export declare function showReport(title: string, text: string): void;

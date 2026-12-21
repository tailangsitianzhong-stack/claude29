// 公開のときだけ scripts/deploy.mjs が中身を入れる
export const ASSETS: Record<string, { type: string; body: string; base64?: true }> = {};

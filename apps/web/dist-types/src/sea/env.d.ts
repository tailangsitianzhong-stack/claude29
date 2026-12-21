import * as THREE from "three";
/** 空と水面で共有する、天候・時刻の uniform(昼夜の色、曇り、稲光、霧)。main.ts が毎フレーム更新する */
export declare const ENV: {
    uHorizon: {
        value: THREE.Color;
    };
    uZenith: {
        value: THREE.Color;
    };
    uOver: {
        value: number;
    };
    uFlash: {
        value: number;
    };
    uFogK: {
        value: number;
    };
};

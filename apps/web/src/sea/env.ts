import * as THREE from "three";

/** 空と水面で共有する、天候・時刻の uniform(昼夜の色、曇り、稲光、霧)。main.ts が毎フレーム更新する */
export const ENV = {
  uHorizon: { value: new THREE.Color(0.66, 0.8, 0.88) },
  uZenith: { value: new THREE.Color(0.13, 0.36, 0.66) },
  uOver: { value: 0 },
  uFlash: { value: 0 },
  uFogK: { value: 0 },
};

/** 空の色(水面の反射と空のドームで共通)。雲は CLOUDS 定義が 1 以上のときだけ。 */
export const SKY_CHUNK = /* glsl */ `
uniform vec3 uSunDir;
uniform float uTime;
uniform vec3 uHorizon; uniform vec3 uZenith;
uniform float uOver;   // 曇り(0〜1)
uniform float uFlash;  // 稲光(0〜1)
uniform float uFogK;   // 霧の濃さ(0〜1)
#define HORIZON uHorizon
#define ZENITH uZenith
float hash21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x), f.y); }
vec3 skyBase(vec3 d){
  float h = max(d.y,0.);
  vec3 c = mix(HORIZON, ZENITH, pow(h,.55));
  float s = max(dot(d,uSunDir),0.);
  c += vec3(1.,.86,.6)*(pow(s,7.)*.22 + pow(s,900.)*4.) * (1. - uOver*.85);
  c = mix(c, HORIZON*.9, uOver*.55*(1.-pow(h,.8)*.5));
  c += vec3(.75,.8,1.)*uFlash*.6;
  return c;
}
vec3 skyWithClouds(vec3 d){
  vec3 c = skyBase(d);
  #if CLOUDS > 0
  if (d.y > 0.) {
    vec2 p = d.xz/(d.y+.12)*1.3 + vec2(uTime*.012, uTime*.004);
    float n = vnoise(p)*.55 + vnoise(p*2.1)*.28;
    #if CLOUDS > 1
    n += vnoise(p*4.3)*.14 + vnoise(p*8.7)*.07;
    #endif
    float cl = smoothstep(.5 - .3*uOver,.85 - .25*uOver,n) * smoothstep(0.,.22,d.y);
    c = mix(c, (vec3(1.,.99,.97) - .12*smoothstep(.7,1.,n)) * mix(1., .45, uOver) * (mix(vec3(1.), HORIZON*1.4, .3)), cl*(.85 + .15*uOver));
  }
  #endif
  return c;
}
`;

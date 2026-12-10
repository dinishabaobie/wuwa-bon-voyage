// 地图颗粒材质。每颗记原位置、法线、种子；种子决定三档离散度（65% 贴着、26% 稍飘、9% 飘远）。
// 做法参考 MengTo/Skills 的 hover-particle-dissolve（MIT，https://github.com/MengTo/Skills）。
import * as THREE from 'three';

export function grainMaterial(U, extra) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, ...extra },
    vertexShader: /* glsl */`
      uniform float uTime, uReveal, uPix, uScanSpeed, uRadius, uSize, uPulse, uMinPx, uUnder;
      uniform vec2 uCenter, uWaveO; uniform float uWave, uWaveK;
      attribute float seed;
      varying float vA; varying float vTone; varying float vWave;
      void main(){
        vec3 home = position;
        float spread = seed < 0.65 ? 0.004 : (seed < 0.91 ? 0.014 : 0.04);
        vec3 flow = vec3(sin(home.y * 30.0 + uTime * 0.5 + seed * 6.0),
                         cos(home.z * 24.0 + uTime * 0.42 + seed * 4.0),
                         sin(home.x * 27.0 - uTime * 0.47 + seed * 3.0));
        vec3 p = home + (normalize(normal + 1e-5) * 0.6 + flow * 0.6) * spread * (0.3 + 0.7 * uScanSpeed);
        // 进场：uReveal 以上的颗粒还散在上方，扫过时落回原位
        float settle = clamp((uReveal - home.y) / 0.35, 0.0, 1.0);
        float s = 1.0 - settle; s = s * s;
        p += s * vec3(flow.x * 0.5, 0.6 + seed * 1.2, flow.z * 0.5);
        float band = uWave < 0.0 ? 0.0 : exp(-pow((length(home.xz - uWaveO) - uWave * 1.25) / 0.14, 2.0)) * uWaveK;
        p.y += band * 0.045;
        vWave = band;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float hl = step(0.975, seed);
        float size = (0.9 + 1.5 * seed + hl * 2.2) * uSize;
        float ps = size * uPix * (4.0 / -mv.z);
        float S = clamp(ps, uMinPx, max(9.0 * uPix, uMinPx));
        gl_PointSize = S;
        gl_Position = projectionMatrix * mv;
        float under = mix(uUnder, 1.0, smoothstep(-0.04, 0.005, home.y));   // 海面以下压暗（uUnder：水下保留的亮度）
        float edge = (1.0 - smoothstep(uRadius * 0.6, uRadius, length(home.xz - uCenter)));
        vA = under * edge * (1.0 - s * 0.85) * (0.55 + 0.45 * seed) * (1.0 + uPulse * 0.8);
        vA *= 1.0 + band * 1.1;
        vA *= min(1.0, ps * ps / (S * S));   // 亚像素颗粒移动时会闪：画到 uMinPx 大，按面积降亮度
        vTone = hl > 0.5 ? 2.0 : seed;
      }`,
    fragmentShader: /* glsl */`
      uniform float uGain;
      varying float vA; varying float vTone; varying float vWave;
      void main(){
        float r = length(gl_PointCoord - 0.5);
        if (r > 0.5) discard;
        float soft = 1.0 - smoothstep(0.15, 0.5, r);
        vec3 c = vTone > 1.5 ? vec3(0.86, 0.84, 1.0)
                             : mix(vec3(0.42, 0.62, 0.8), vec3(0.88, 0.95, 1.0), vTone);
        c = mix(c, vec3(1.0, 0.42, 0.5), min(1.0, vWave) * 0.6);
        gl_FragColor = vec4(c * soft * vA * uGain, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
}

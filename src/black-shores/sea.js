// 海面颗粒：圆圈里铺一层颗粒在海平面（y=0）上，用几道正弦波叠出缓慢起伏的浪。
// 浪峰亮、浪谷暗，颜色比地图的银白偏蓝一点，不闪。
// 陆地高出海面的地方由遮挡模型的深度挡住，所以海只出现在岛的周围。
import * as THREE from 'three';

function rng(seed) { return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; }

export function createSea(U, opts) {
  const n = opts.count ?? 200000;
  const rand = rng(1337);
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  const cx = opts.center.x, cz = opts.center.y, R = opts.radius;
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt(rand()) * R * 1.3, a = rand() * Math.PI * 2;   // 铺到圈外一点，给边缘过渡留地方
    pos[i * 3] = cx + Math.cos(a) * r; pos[i * 3 + 1] = 0; pos[i * 3 + 2] = cz + Math.sin(a) * r;
    seed[i] = rand();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, uPix: opts.pix ?? { value: 1 }, uGain: { value: opts.gain ?? 0.32 }, uAmp: { value: opts.amp ?? 0.014 } },
    vertexShader: /* glsl */`
      uniform float uTime, uScanSpeed, uPix, uRadius, uReveal, uAmp, uMinPx;
      uniform vec2 uCenter, uWaveO; uniform float uWave, uWaveK;
      attribute float seed;
      varying float vA; varying float vCrest; varying float vWave;
      // 几道不同方向、不同长短的浪叠在一起
      float wave(vec2 p, float t){
        return 0.55 * sin(dot(p, vec2(0.9, 0.4)) * 7.0 + t * 0.55)
             + 0.30 * sin(dot(p, vec2(-0.3, 1.0)) * 11.0 + t * 0.8)
             + 0.15 * sin(dot(p, vec2(0.7, -0.7)) * 19.0 + t * 1.15);
      }
      void main(){
        float t = uTime * uScanSpeed;
        vec3 p = position;
        float h = wave(p.xz, t);
        p.y = h * uAmp;
        // 颗粒自己也沿着浪慢慢漂一点
        p.x += sin(t * 0.3 + seed * 6.28) * 0.006;
        p.z += cos(t * 0.27 + seed * 5.1) * 0.006;
        // 讯号波扫过：浪被推高一点
        float band = uWave < 0.0 ? 0.0 : exp(-pow((length(position.xz - uWaveO) - uWave * 1.25) / 0.14, 2.0)) * uWaveK;
        p.y += band * 0.03; vWave = band;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float ps = (0.8 + 1.2 * seed) * uPix * (4.0 / -mv.z);
        float S = clamp(ps, uMinPx + 1.0, max(6.0 * uPix, uMinPx + 1.0));
        gl_PointSize = S;
        gl_Position = projectionMatrix * mv;
        float rr = length(position.xz - uCenter);
        // 和黑色背景过渡：从半径一半开始越往外越暗，颗粒也越稀（按种子丢掉一部分），到 1.3 倍半径完全没有
        float fade = smoothstep(uRadius * 1.3, uRadius * 0.7, rr);
        float edge = fade * step(seed, pow(fade, 0.5));
        vCrest = smoothstep(0.2, 1.0, h);
        float on = smoothstep(-0.02, 0.06, uReveal);   // 进场显影扫过海平面时出现
        vA = edge * on * (0.35 + 0.45 * smoothstep(-1.0, 1.0, h) + 0.6 * vCrest) * (0.5 + 0.5 * seed);
        vA *= (1.0 + band * 1.3) * min(1.0, ps * ps / (S * S));   // 画大了就按面积降亮度，总亮度不变
      }`,
    fragmentShader: /* glsl */`
      uniform float uGain; varying float vA; varying float vCrest; varying float vWave;
      void main(){
        float r = length(gl_PointCoord - 0.5);
        if (r > 0.5) discard;
        float soft = 1.0 - smoothstep(0.12, 0.5, r);
        vec3 c = mix(vec3(0.32, 0.5, 0.72), vec3(0.85, 0.93, 1.0), vCrest);   // 浪谷偏蓝，浪峰发白
        c = mix(c, vec3(1.0, 0.42, 0.5), min(1.0, vWave) * 0.6);
        gl_FragColor = vec4(c * soft * vA * uGain, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false; pts.renderOrder = 4;
  return pts;
}

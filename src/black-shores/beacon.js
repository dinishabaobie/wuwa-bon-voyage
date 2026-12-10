// 红色光柱 + 同心红圈（颗粒）。地图落定后 start()：光往上冲，冲过红圈高度时红圈张开。
import * as THREE from 'three';

// 柱顶位置（SM_Dar_Pil_06AH），glb 坐标、米、Y 朝上
export const PILLAR_TOP = new THREE.Vector3(-165.0, 125.8, 106.5);

function rng(seed) { return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; }
// 近似正态分布
const gauss = r => (r() + r() + r() - 1.5) / 1.5;

const FRAG = /* glsl */`
  varying float vA; varying float vHot;
  void main(){
    float r = length(gl_PointCoord - 0.5);
    if (r > 0.5) discard;
    float soft = 1.0 - smoothstep(0.12, 0.5, r);
    vec3 c = mix(vec3(1.0, 0.2, 0.3), vec3(1.0, 0.8, 0.84), vHot);
    gl_FragColor = vec4(c * soft * vA, 1.0);
  }`;

export function createBeacon(anchor, opts = {}) {
  const H = opts.height ?? 4.2;   // 场景单位
  const RING_Y = opts.ringY ?? 1.15;
  const RING_R = opts.ringR ?? 0.78;
  const U = {
    uShoot: { value: 0 }, uOpen: { value: 0 }, uTime: opts.uTime ?? { value: 0 },
    uPix: opts.pix ?? { value: 1 }, uH: { value: H }, uRingR: { value: RING_R },
    uSurge: { value: 0 },
  };
  const group = new THREE.Group();
  group.position.copy(anchor);
  const rand = rng(911);

  const NB = 9000;
  const bp = new Float32Array(NB * 3), bs = new Float32Array(NB);
  for (let i = 0; i < NB; i++) {
    const halo = rand() < 0.3, w = halo ? 0.016 : 0.0035;
    bp[i * 3] = gauss(rand) * w; bp[i * 3 + 1] = rand() * H; bp[i * 3 + 2] = gauss(rand) * w;
    bs[i] = halo ? -rand() : rand();   // 负数＝外层光尘
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  bg.setAttribute('seed', new THREE.BufferAttribute(bs, 1));
  const beam = new THREE.Points(bg, new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: /* glsl */`
      uniform float uTime, uShoot, uPix, uH, uSurge; attribute float seed; varying float vA; varying float vHot;
      void main(){
        float s = abs(seed), halo = step(seed, 0.0);
        vec3 p = position;
        p.y = mod(p.y + uTime * (0.012 + 0.024 * s), uH);
        float y = p.y / uH;
        float shown = step(y, uShoot);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float ps = (halo > 0.5 ? 1.4 + s : 1.0 + 0.8 * s) * uPix * (4.0 / -mv.z);
        gl_PointSize = clamp(ps, 1.0, 8.0 * uPix);
        gl_Position = projectionMatrix * mv;
        float fade = (1.0 - smoothstep(0.5, 1.0, y)) * smoothstep(0.0, 0.02, y);
        vA = shown * (fade * (halo > 0.5 ? 0.18 : 0.75) * (0.5 + 0.5 * s)) * min(1.0, ps * ps) * (1.0 + uSurge * 0.9);
        vHot = halo > 0.5 ? 0.0 : 0.45;
      }`,
    fragmentShader: FRAG,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  beam.renderOrder = 6; beam.frustumCulled = false;
  group.add(beam);

  // 每圈 [半径(相对最外圈), 宽度, 亮度, 颗数, 绕圈速度]
  const RINGS = [
    [1.00, 0.006, 0.55, 9000, 0.02],
    [0.86, 0.004, 0.16, 3500, -0.015],
    [0.37, 0.016, 0.85, 7000, 0.05],
    [0.30, 0.006, 0.45, 2500, -0.06],
    [0.21, 0.008, 0.75, 2500, 0.08],
    [0.14, 0.010, 0.95, 2200, -0.1],
    [0.08, 0.010, 1.05, 1600, 0.12],
    [0.00, 0.022, 1.20, 1200, 0.0],
  ];
  const NR = RINGS.reduce((n, r) => n + r[3], 0);
  const rp = new Float32Array(NR * 3), rd = new Float32Array(NR * 4);   // rd: 亮度、绕圈速度、种子、起始角
  let k = 0;
  for (const [r, w, b, n, spin] of RINGS) {
    for (let i = 0; i < n; i++, k++) {
      const a = rand() * Math.PI * 2;
      const rr = Math.max(0, r + gauss(rand) * w);
      rp[k * 3] = rr; rp[k * 3 + 1] = gauss(rand) * 0.004; rp[k * 3 + 2] = a;   // 存极坐标
      rd[k * 4] = b; rd[k * 4 + 1] = spin; rd[k * 4 + 2] = rand(); rd[k * 4 + 3] = a;
    }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  rg.setAttribute('data', new THREE.BufferAttribute(rd, 4));
  const rings = new THREE.Points(rg, new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: /* glsl */`
      uniform float uTime, uOpen, uPix, uRingR, uSurge; attribute vec4 data; varying float vA; varying float vHot;
      void main(){
        float e = 1.0 - pow(1.0 - uOpen, 3.0);
        float r = position.x * uRingR * e * (1.0 + uSurge * 0.1);
        float a = position.z + uTime * data.y;
        vec3 p = vec3(cos(a) * r, position.y, sin(a) * r);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float ps = (0.9 + 1.1 * data.z) * uPix * (4.0 / -mv.z);
        gl_PointSize = clamp(ps, 1.0, 7.0 * uPix);
        gl_Position = projectionMatrix * mv;
        vA = data.x * (0.55 + 0.45 * data.z) * smoothstep(0.0, 0.15, uOpen) * min(1.0, ps * ps) * (1.0 + uSurge * 0.8);
        vHot = (1.0 - smoothstep(0.0, 0.25, position.x)) * 0.55;
      }`,
    fragmentShader: FRAG,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  rings.position.y = RING_Y; rings.renderOrder = 7; rings.frustumCulled = false;
  group.add(rings);

  let t0 = -1, sT0 = 0, sK = 0;
  return {
    group,
    surge(k = 1) { sT0 = performance.now(); sK = k; },
    reset() { t0 = -1; sT0 = 0; U.uShoot.value = 0; U.uOpen.value = 0; U.uSurge.value = 0; },
    start(instant) { t0 = instant ? -2 : performance.now(); if (instant) { U.uShoot.value = 1; U.uOpen.value = 1; } },
    update(now) {
      // 涌亮：0.35 秒涨起，1.6 秒退回
      let sv = 0;
      if (sT0) { const t = (now - sT0) / 1000; sv = t < 0.35 ? Math.sin(t / 0.35 * Math.PI / 2) : Math.max(0, 1 - (t - 0.35) / 1.6); sv = sv * sv * (3 - 2 * sv) * sK; if (t > 2) sT0 = 0; }
      U.uSurge.value = sv;
      if (t0 < 0) return;
      const t = (now - t0) / 1000;
      U.uShoot.value = Math.min(1, Math.pow(Math.min(1, t / 0.9), 2.2));
      const tRing = 0.9 * Math.pow(RING_Y / H, 1 / 2.2);
      U.uOpen.value = Math.min(1, Math.max(0, (t - tRing) / 0.9));
      if (U.uShoot.value >= 1 && U.uOpen.value >= 1) t0 = -2;
    },
  };
}

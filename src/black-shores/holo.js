// 黑海岸全息颗粒地图：预烘焙颗粒 + 只写深度的遮挡模型（挡住背面的颗粒）
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { grainMaterial } from './grains.js'
import { createBeacon, PILLAR_TOP } from './beacon.js'
import { createSea } from './sea.js'
import { createCallouts } from './callouts.js'

const BASE = import.meta.env.BASE_URL

// 数据下载与 DRACO 解码不占主线程，进入首页就先拉；挂载时直接用
let dataPromise = null
export function preloadBlackShoresHolo() {
  if (!dataPromise) {
    const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(`${BASE}draco/`))
    dataPromise = Promise.all([
      fetch(`${BASE}holo/grains.bin`).then((r) => { if (!r.ok) throw new Error('grains ' + r.status); return r.arrayBuffer() }),
      loader.loadAsync(`${BASE}holo/occluder.glb`),
    ])
  }
  return dataPromise
}

export function mountBlackShoresHolo(section) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const canvas = document.createElement('canvas')
  canvas.className = 'holo-canvas'
  canvas.setAttribute('aria-label', '黑海岸全息投影，拖动旋转，双击回正')
  const status = document.createElement('p')
  status.className = 'holo-status'
  status.textContent = '正在接收投影数据…'
  section.append(canvas, status)
  const callouts = createCallouts(section, { reduced })

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75))
  renderer.setClearColor(0x000000, 0)
  const PIX = { value: renderer.getPixelRatio() }
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 100)
  const HOME_POS = new THREE.Vector3(0, 4.3, 7.4), HOME_TARGET = new THREE.Vector3(0, 0.15, 0)
  camera.position.copy(HOME_POS)

  const controls = new OrbitControls(camera, canvas)
  controls.target.copy(HOME_TARGET)
  controls.enableDamping = true; controls.dampingFactor = 0.08
  controls.enablePan = false
  controls.enableZoom = false              // 滚轮留给页面滚动
  controls.maxPolarAngle = Math.PI * 0.47
  controls.autoRotate = !reduced; controls.autoRotateSpeed = 0.55
  canvas.style.touchAction = 'pan-y'       // 手机竖滑仍然滚页面
  let idleTimer
  controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(idleTimer) })
  controls.addEventListener('end', () => { clearTimeout(idleTimer); if (!reduced) idleTimer = setTimeout(() => { controls.autoRotate = true }, 6000) })

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }))
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.45, 0.32)
  composer.addPass(bloom)
  // 光柱在泛光之后单独画，不加光晕
  const beaconScene = new THREE.Scene()
  const beaconPass = new RenderPass(beaconScene, camera)
  beaconPass.clear = false
  composer.addPass(beaconPass)
  composer.addPass(new OutputPass())

  const U = {
    uTime: { value: 0 },
    uReveal: { value: reduced ? 99 : -1 },
    uPulse: { value: 0 },
    uScanSpeed: { value: reduced ? 0 : 1 },
    uMinPx: { value: 2 },
    uRadius: { value: 2.0 },
    uCenter: { value: new THREE.Vector2() },
    uWave: { value: -1 },
    uWaveK: { value: 0 },
    uWaveO: { value: new THREE.Vector2() },
  }

  const depthMat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float uReveal, uRadius; uniform vec2 uCenter; varying vec3 vW; void main(){ if (vW.y > uReveal || length(vW.xz - uCenter) > uRadius) discard; gl_FragColor = vec4(0.0); }',
    colorWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8,
  })

  const world = new THREE.Group(); scene.add(world)
  const RADIUS = 2.35, BASE_Y = -0.42, coneH = -BASE_Y + 0.02
  const N = reduced ? 300 : 1400
  const pg = new THREE.BufferGeometry()
  const pp = new Float32Array(N * 3), ps = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const t = Math.random(), r = Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2
    const R = 0.62 + (RADIUS * 0.95 - 0.62) * t
    pp[i * 3] = Math.cos(a) * r * R; pp[i * 3 + 1] = BASE_Y + t * coneH * 1.6; pp[i * 3 + 2] = Math.sin(a) * r * R
    ps[i] = 0.3 + Math.random()
  }
  pg.setAttribute('position', new THREE.BufferAttribute(pp, 3))
  pg.setAttribute('seed', new THREE.BufferAttribute(ps, 1))
  const particles = new THREE.Points(pg, new THREE.ShaderMaterial({
    uniforms: { ...U, uPix: PIX },
    vertexShader: /* glsl */`
      uniform float uTime, uScanSpeed, uPix; attribute float seed; varying float vA;
      void main(){
        vec3 p = position;
        float span = ${(coneH * 1.6).toFixed(3)};
        p.y = ${BASE_Y.toFixed(3)} + mod(p.y - ${BASE_Y.toFixed(3)} + uTime * 0.05 * seed * uScanSpeed, span);
        vA = smoothstep(span, span * 0.4, p.y - ${BASE_Y.toFixed(3)}) * (0.4 + 0.6 * seed);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float ps = (2.2 + seed * 2.0) * uPix * (3.0 / -mv.z);
        gl_PointSize = max(ps, 1.0); vA *= min(1.0, ps * ps);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.72, 0.8, 0.88) * smoothstep(0.5, 0.0, d) * vA * 0.7, 1.0); }',
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }))
  particles.renderOrder = 4
  world.add(particles)

  let mapRoot = null, minY = 0, maxY = 1, beacon = null, beaconFired = false
  let loaded = false, revealStart = 0, visible = false
  async function loadBaked() {
    const [buf, occ] = await preloadBlackShoresHolo()
    const dv = new DataView(buf)
    if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'HHAG') throw new Error('bad grains file')
    const count = dv.getUint32(8, true), f = (i) => dv.getFloat32(12 + i * 4, true)
    const qmin = [f(0), f(1), f(2)], qmax = [f(3), f(4), f(5)], mmin = [f(6), f(7), f(8)], mmax = [f(9), f(10), f(11)]
    const ccx = f(12), ccz = f(13), R = f(14)
    const s = 4.0 / Math.max(mmax[0] - mmin[0], mmax[2] - mmin[2])
    const ox = -(mmin[0] + mmax[0]) / 2 * s, oz = -(mmin[2] + mmax[2]) / 2 * s
    U.uCenter.value.set(ccx * s + ox, ccz * s + oz); U.uRadius.value = R * s
    const cx = U.uCenter.value.x, cz = U.uCenter.value.y
    HOME_TARGET.set(cx, 0.45, cz); controls.target.copy(HOME_TARGET)
    HOME_POS.set(cx, 3.0, cz + 6.2); camera.position.copy(HOME_POS)
    minY = Math.max(mmin[1] * s, -0.15); maxY = mmax[1] * s

    const n = Math.min(count, reduced ? 150000 : 450000)
    const qp = new Uint16Array(buf, 80, count * 3), qn = new Uint8Array(buf, 80 + count * 6, count * 2), qs = new Uint8Array(buf, 80 + count * 8, count)
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), seed = new Float32Array(n)
    const k = [0, 1, 2].map((j) => (qmax[j] - qmin[j]) / 65535 * s), b = [qmin[0] * s + ox, qmin[1] * s, qmin[2] * s + oz]
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 3; j++) pos[i * 3 + j] = qp[i * 3 + j] * k[j] + b[j]
      let x = qn[i * 2] / 255 * 2 - 1, z = qn[i * 2 + 1] / 255 * 2 - 1
      const y = 1 - Math.abs(x) - Math.abs(z)
      if (y < 0) { const x0 = x; x = (1 - Math.abs(z)) * Math.sign(x0 || 1); z = (1 - Math.abs(x0)) * Math.sign(z || 1) }
      const L = Math.hypot(x, y, z) || 1; nor[i * 3] = x / L; nor[i * 3 + 1] = y / L; nor[i * 3 + 2] = z / L
      seed[i] = qs[i] / 255
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1))
    const grains = new THREE.Points(geo, grainMaterial(U, { uPix: PIX, uSize: { value: 1.0 }, uGain: { value: 0.42 } }))
    grains.frustumCulled = false; grains.renderOrder = 5
    world.add(grains)
    world.add(createSea(U, { count: reduced ? 120000 : 300000, center: U.uCenter.value, radius: U.uRadius.value, pix: PIX }))

    mapRoot = occ.scene; mapRoot.scale.setScalar(s); mapRoot.position.set(ox, 0, oz)
    mapRoot.traverse((o) => { if (o.isMesh) { o.material = depthMat; o.renderOrder = 0; o.frustumCulled = false } })
    world.add(mapRoot)

    // 引线锚点：黑海岸面板钉在岛中央的地表（避开光柱）；告警面板钉在光柱红圈；海岸标注取离中心最远的低处颗粒
    const bx = PILLAR_TOP.x * s + ox, bz = PILLAR_TOP.z * s + oz
    let iCore = -1, iCoast = 0, best = -Infinity, far = -1
    const lowY = minY + (maxY - minY) * 0.08, coreR = U.uRadius.value * 0.3
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
      if (Math.hypot(x - cx, z - cz) < coreR && Math.hypot(x - bx, z - bz) > 0.35 && y > best) { best = y; iCore = i }
      if (y < lowY) { const d = Math.hypot(x - cx, z - cz); if (d > far) { far = d; iCoast = i } }
    }
    const at = (i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
    callouts.setCenter(new THREE.Vector3(cx, 0.3, cz))
    callouts.setAnchor('main', iCore >= 0 ? at(iCore) : new THREE.Vector3(cx, 0.3, cz))
    callouts.setAnchor('coast', at(iCoast))
    callouts.setValue('coast', `颗粒 ${n.toLocaleString('en-US')} · 完整`)

    beacon = createBeacon(new THREE.Vector3(PILLAR_TOP.x * s + ox, PILLAR_TOP.y * s, PILLAR_TOP.z * s + oz), { uTime: U.uTime, pix: PIX })
    callouts.setAnchor('signal', beacon.group.position.clone().add(new THREE.Vector3(0, 1.15, 0)))   // 红圈中心（beacon.js 的 RING_Y）
    U.uWaveO.value.set(beacon.group.position.x, beacon.group.position.z)
    beaconScene.add(beacon.group)
    if (reduced) { beacon.start(true); beaconFired = true; callouts.show() } else U.uReveal.value = minY - 0.05
    loaded = true
    status.classList.add('is-hidden')
    if (visible) revealStart = performance.now()
  }
  loadBaked().catch((err) => {
    console.warn('黑海岸投影数据未载入', err)
    status.textContent = '投影数据未接入'
  })

  function resize() {
    const w = section.clientWidth, h = section.clientHeight
    if (!w || !h) return
    PIX.value = renderer.getPixelRatio() * h / 1100
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const ro = new ResizeObserver(resize); ro.observe(section); resize()

  // 双击：镜头回正并重播进场
  let fly = null
  canvas.addEventListener('dblclick', () => {
    fly = { t0: performance.now(), p0: camera.position.clone(), t1: controls.target.clone() }
    if (!loaded || reduced) return
    waveT0 = 0; U.uWave.value = -1; U.uWaveK.value = 0
    beacon?.reset(); beaconFired = false; callouts.hide()
    U.uReveal.value = minY - 0.05
    revealStart = performance.now()
  })

  let waveT0 = 0, waveK = 0
  function beaconHit(x, y) {
    if (!beacon || !beaconFired) return false
    const rect = canvas.getBoundingClientRect()
    const g = beacon.group.position, H = 4.2
    const a = new THREE.Vector3(g.x, 0, g.z).project(camera), b = new THREE.Vector3(g.x, g.y + H, g.z).project(camera)
    const toPx = (v) => [rect.left + (v.x + 1) / 2 * rect.width, rect.top + (1 - v.y) / 2 * rect.height]
    const [ax, ay] = toPx(a), [bx, by] = toPx(b)
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) < 14
  }
  let downAt = null
  canvas.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY] })
  canvas.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return
    downAt = null
    if (beaconHit(e.clientX, e.clientY) && !reduced) { waveT0 = performance.now(); waveK = 1; beacon?.surge(1); callouts.pulse() }
  })

  // 只在这一屏可见、且没被模块浮层盖住时渲染
  const host = section.closest('main')
  const clock = new THREE.Clock()
  function frame() {
    const dt = Math.min(clock.getDelta(), 0.1)
    if (host?.inert) return
    U.uTime.value += dt
    if (mapRoot && !reduced && revealStart) {
      const k = Math.min(1, (performance.now() - revealStart) / 2600)
      const e = 1 - Math.pow(1 - k, 3)
      U.uReveal.value = (minY - 0.05) + (maxY - minY + 0.1) * e
      if (k >= 1 && beacon && !beaconFired) { beaconFired = true; beacon.start(); callouts.show() }
    }
    if (fly) {
      const k = Math.min(1, (performance.now() - fly.t0) / 900), e = k * k * (3 - 2 * k)
      camera.position.lerpVectors(fly.p0, HOME_POS, e); controls.target.lerpVectors(fly.t1, HOME_TARGET, e)
      if (k >= 1) fly = null
    }
    if (waveT0) {
      const t = (performance.now() - waveT0) / 1000
      U.uWave.value = t; U.uWaveK.value = waveK * Math.max(0, 1 - t / 2.8)
      if (t > 2.8) { waveT0 = 0; U.uWave.value = -1; U.uWaveK.value = 0 }
    }
    U.uPulse.value *= 0.94
    beacon?.update(performance.now())
    controls.update(dt)
    composer.render()
    callouts.update(camera)
  }
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) {
      if (loaded && !revealStart) revealStart = performance.now()   // 第一次看到时才播进场
      clock.getDelta()
      renderer.setAnimationLoop(frame)
    } else {
      renderer.setAnimationLoop(null)
    }
  })
  io.observe(section)
}

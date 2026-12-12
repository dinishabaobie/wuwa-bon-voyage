// 全息颗粒地图：预烘焙颗粒 + 只写深度的遮挡模型（挡住背面的颗粒）。
// 黑海岸和夜之城共用；光柱、引线标注只在黑海岸开。数据由 tools/bake-holo.py 烘焙。
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { grainMaterial } from './grains.js'
import { createBeacon, PILLAR_TOP } from './beacon.js'
import { createSea } from './sea.js'
import { createCallouts } from './callouts.js'

const BASE = import.meta.env.BASE_URL

// 每张地图的数据目录（public 下）
export const HOLO_MAPS = {
  'black-shores': { dir: 'holo/', label: '黑海岸', extras: true },
  // view：默认（双击回正）镜头。az 水平方位（弧度，0 为正南 +z），el 俯角，dist 距离，ty 注视点高度
  // route：有 route.json（追车路线，bake-holo.py --route 生成），进场后画一条红线
  // beats：路线每个节点的剧情（顺序与 route.json 的 points 一一对应，原始标注见 tools/night-city-route.json）
  'night-city': { dir: 'holo/night-city/', label: '夜之城', extras: false, route: true, max: 2500000,
    // boxes：在地图上框出的区域，烘焙坐标（米，与 route.json 同一坐标系）。
    // 樱花广场：按「夜之城 · 联动剧情地点」图上的粉框换算——用路线点 1/7/13 拟合出图上约 4.17 米/像素，
    // 粉框约为 UE X -118..287、Y -200..216；再按 bake-holo.py 的换算（X+380.34、Y+822.30、h+175）得到下面的值。地面取起点高度 h=-9，框高 80 米（屏幕瞄准框按这个立体范围投影）
    boxes: [{ key: 'plaza', min: [262.8, 166, 622.3], max: [667.3, 246, 1038.3] }],
    beats: ['追车起点', '隧道前 · 荒坂拦截', '骇入服务器 · 闸门开启', '亚当重锤现身', '骇入道岔 · 双轨列车', '列车之上 · 重锤导弹', '导弹炸毁桥梁', '急刹下桥 · 钩锁脱险', '双桥崩塌', '楼体倒塌', '导弹再袭', '最后一搏', '抵达摩天楼'], view: { az: -Math.PI / 2, el: 0.3, dist: 5.0, ty: 0.3 } },
  // 阿维纽林（七丘）：浮空城，没有海面和地面浮尘，镜头可以转到城底下（flip）
  avinulin: { dir: 'holo/avinulin/', label: '阿维纽林', extras: false, flip: true, max: 1800000, sea: false, dust: false, view: { az: -Math.PI / 2, el: 1.565, dist: 6.3, ty: 0.75 } },   // 默认正上方俯视
  // 黯原：巨树和树下的台地（含地形），没有海面
  anyuan: { dir: 'holo/anyuan/', label: '黯原', extras: false, max: 1600000, sea: false, view: { az: 0.5, el: 0.18, dist: 7.6, ty: 1.35 } },
}

// 数据下载与 DRACO 解码不占主线程，提前拉；挂载时直接用
const dataPromises = {}
let dracoLoader = null
export function preloadHolo(key) {
  if (!dataPromises[key]) {
    const dir = HOLO_MAPS[key].dir
    dracoLoader ||= new DRACOLoader().setDecoderPath(`${BASE}draco/`)
    const loader = new GLTFLoader().setDRACOLoader(dracoLoader)
    dataPromises[key] = Promise.all([
      fetch(`${BASE}${dir}grains.bin`).then((r) => { if (!r.ok) throw new Error('grains ' + r.status); return r.arrayBuffer() }),
      loader.loadAsync(`${BASE}${dir}occluder.glb`),
      HOLO_MAPS[key].route ? fetch(`${BASE}${dir}route.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
    ])
  }
  return dataPromises[key]
}

export function mountHolo(section, key) {
  const { label, extras, view, flip, max, under = 0.12, sea = true, dust = true } = HOLO_MAPS[key]
  let route = null, routeStart = 0
  const tmpV = new THREE.Vector3()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const canvas = document.createElement('canvas')
  canvas.className = 'holo-canvas'
  canvas.setAttribute('aria-label', `${label}全息投影，拖动旋转，双击回正`)
  const status = document.createElement('p')
  status.className = 'holo-status'
  status.textContent = '正在接收投影数据…'
  section.append(canvas, status)
  const callouts = extras ? createCallouts(section, { reduced })
    : HOLO_MAPS[key].route ? createCallouts(section, { reduced, preset: 'night-city' }) : null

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
  controls.maxPolarAngle = flip ? Math.PI : Math.PI * 0.47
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

  // 边缘颗粒在淡出（grains.js 同一条曲线），遮挡也按同样比例逐像素抖动着淡出：
  // 全遮会显出黑色剪影，全不遮会透出楼里每层的颗粒叠成亮斑
  const depthMat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float uReveal, uRadius; uniform vec2 uCenter; varying vec3 vW; void main(){ if (vW.y > uReveal) discard; float fade = 1.0 - smoothstep(uRadius * 0.6, uRadius, length(vW.xz - uCenter)); if (fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) > fade) discard; gl_FragColor = vec4(0.0); }',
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
        vA = (1.0 - smoothstep(span * 0.4, span, p.y - ${BASE_Y.toFixed(3)})) * (0.4 + 0.6 * seed);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float ps = (2.2 + seed * 2.0) * uPix * (3.0 / -mv.z);
        gl_PointSize = max(ps, 1.0); vA *= min(1.0, ps * ps);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vec3(0.72, 0.8, 0.88) * (1.0 - smoothstep(0.0, 0.5, d)) * vA * 0.7, 1.0); }',
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }))
  particles.renderOrder = 4
  if (dust) world.add(particles)

  let mapRoot = null, minY = 0, maxY = 1, beacon = null, beaconFired = false
  let loaded = false, revealStart = 0, visible = false
  let grainCount = 0, setGrainCount = null
  async function loadBaked() {
    const [buf, occ, routeData] = await preloadHolo(key)
    const dv = new DataView(buf)
    if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'HHAG') throw new Error('bad grains file')
    const count = dv.getUint32(8, true), f = (i) => dv.getFloat32(12 + i * 4, true)
    const qmin = [f(0), f(1), f(2)], qmax = [f(3), f(4), f(5)], mmin = [f(6), f(7), f(8)], mmax = [f(9), f(10), f(11)]
    const ccx = f(12), ccz = f(13), R = f(14)
    const s = 4.0 / Math.max(mmax[0] - mmin[0], mmax[2] - mmin[2])
    const ox = -(mmin[0] + mmax[0]) / 2 * s, oz = -(mmin[2] + mmax[2]) / 2 * s
    U.uCenter.value.set(ccx * s + ox, ccz * s + oz); U.uRadius.value = R * s
    const cx = U.uCenter.value.x, cz = U.uCenter.value.y
    if (view) {
      HOME_TARGET.set(cx, view.ty, cz)
      HOME_POS.set(cx + view.dist * Math.sin(view.az) * Math.cos(view.el), view.ty + view.dist * Math.sin(view.el), cz + view.dist * Math.cos(view.az) * Math.cos(view.el))
    } else {
      HOME_TARGET.set(cx, 0.75, cz); HOME_POS.set(cx, 3.3, cz + 6.2)
    }
    controls.target.copy(HOME_TARGET); camera.position.copy(HOME_POS)
    minY = Math.max(mmin[1] * s, -0.15); maxY = mmax[1] * s

    const n = Math.min(count, reduced ? 150000 : (max ?? 450000))   // max：这张图最多画多少颗（默认 45 万）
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
    const gainAt = (m) => 0.42 * Math.min(1, (450000 / m) ** 0.6)   // 颗粒越多越密，叠加越亮，按数量压一点
    const uGain = { value: gainAt(n) }
    setGrainCount = (m) => { geo.setDrawRange(0, m); uGain.value = gainAt(m) }
    grainCount = n
    const grains = new THREE.Points(geo, grainMaterial(U, { uPix: PIX, uSize: { value: 1.0 }, uGain, uUnder: { value: under } }))
    grains.frustumCulled = false; grains.renderOrder = 5
    world.add(grains)
    if (sea) world.add(createSea(U, { count: reduced ? 120000 : 300000, center: U.uCenter.value, radius: U.uRadius.value, pix: PIX }))

    mapRoot = occ.scene; mapRoot.scale.setScalar(s); mapRoot.position.set(ox, 0, oz)
    mapRoot.traverse((o) => { if (o.isMesh) { o.material = depthMat; o.renderOrder = 0; o.frustumCulled = false } })
    world.add(mapRoot)

    if (extras) addBlackShoresExtras(pos, n, s, ox, oz, cx, cz)
    if (routeData?.points?.length > 1) route = addRoute(routeData.points, s, ox, oz)
    for (const b of HOLO_MAPS[key].boxes || []) addBox(b, s, ox, oz)
    if (reduced) { beacon?.start(true); beaconFired = true; callouts?.show() } else U.uReveal.value = minY - 0.05
    loaded = true
    status.classList.add('is-hidden')
    if (visible) revealStart = performance.now()
  }
  // 路线红线：每段细分成小段，进场后按顺序一段段画出来（geometry.instanceCount）
  function addRoute(points, s, ox, oz) {
    const P = points.map(([x, y, z]) => new THREE.Vector3(x * s + ox, y * s, z * s + oz))
    const flat = []
    for (let i = 0; i < P.length - 1; i++) {
      const steps = Math.max(2, Math.ceil(P[i].distanceTo(P[i + 1]) / 0.02))
      for (let k = 0; k < steps; k++) { const q = P[i].clone().lerp(P[i + 1], k / steps); flat.push(q.x, q.y, q.z) }
    }
    const last = P[P.length - 1]; flat.push(last.x, last.y, last.z)
    const geo = new LineGeometry(); geo.setPositions(flat)
    const mat = new LineMaterial({ color: 0xff3b52, linewidth: 2.4, transparent: true, opacity: 0.95, depthWrite: false })
    const line = new Line2(geo, mat)
    line.renderOrder = 6; line.frustumCulled = false
    const total = flat.length / 3 - 1
    geo.instanceCount = reduced ? total : 0
    world.add(line)
    resize()
    // 引线：路程（glTF 米）和节点数；锚点先放在起点，画线时跟着绘制头走
    let len = 0
    for (let i = 0; i < points.length - 1; i++) len += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1], points[i + 1][2] - points[i][2])
    callouts?.setValue('route-len', `${(len / 1000).toFixed(2)} km`)
    callouts?.setAnchor('route', reduced ? last : P[0])
    // 每个节点在细分后的序号，用来判断红线画到了第几个剧情节点
    const marks = [0]
    for (let i = 0, acc = 0; i < P.length - 1; i++) { acc += Math.max(2, Math.ceil(P[i].distanceTo(P[i + 1]) / 0.02)); marks.push(acc) }
    const r = { geo, mat, total, flat, marks }
    showBeat(r, reduced ? total : 0)
    return r
  }

  // 区域框：不画 3D 线（会被周围高楼挡住），把框的 8 个角交给引线层，每帧投影到屏幕画四角瞄准框
  function addBox({ key: bk, min, max }, s, ox, oz) {
    callouts?.setFrame(bk,
      new THREE.Vector3(min[0] * s + ox, min[1] * s, min[2] * s + oz),
      new THREE.Vector3(max[0] * s + ox, max[1] * s, max[2] * s + oz))
  }

  // 红线画到第 drawn 个细分段时，显示已经经过的最后一个剧情节点
  function showBeat(r, drawn) {
    const beats = HOLO_MAPS[key].beats
    if (!beats || !callouts) return
    let i = 0
    while (i + 1 < r.marks.length && r.marks[i + 1] <= drawn) i++
    callouts.setBeat(beats[i] || '')
    callouts.setValue('route-node', `${String(i + 1).padStart(2, '0')} / ${r.marks.length}`)
  }

  // 黑海岸专属：引线锚点 + 红色光柱
  function addBlackShoresExtras(pos, n, s, ox, oz, cx, cz) {
    // 黑海岸面板钉在光柱右侧那座圆顶建筑的顶上；告警面板钉在光柱红圈
    const DOME = [0.10, 0.85], domeYs = []
    for (let i = 0; i < n; i++) {
      if (Math.hypot(pos[i * 3] - DOME[0], pos[i * 3 + 2] - DOME[1]) < 0.12) domeYs.push(i)
    }
    domeYs.sort((a, b) => pos[a * 3 + 1] - pos[b * 3 + 1])
    const iTop = domeYs[Math.floor(domeYs.length * 0.995)]
    callouts.setCenter(new THREE.Vector3(cx, 0.3, cz))
    callouts.setAnchor('main', iTop != null ? new THREE.Vector3(pos[iTop * 3], pos[iTop * 3 + 1], pos[iTop * 3 + 2]) : new THREE.Vector3(cx, 0.3, cz))

    beacon = createBeacon(new THREE.Vector3(PILLAR_TOP.x * s + ox, PILLAR_TOP.y * s, PILLAR_TOP.z * s + oz), { uTime: U.uTime, pix: PIX })
    callouts.setAnchor('signal', beacon.group.position.clone().add(new THREE.Vector3(0, 1.15, 0)))   // 红圈中心（beacon.js 的 RING_Y）
    U.uWaveO.value.set(beacon.group.position.x, beacon.group.position.z)
    beaconScene.add(beacon.group)
  }

  loadBaked().catch((err) => {
    console.warn(`${label}投影数据未载入`, err)
    status.textContent = '投影数据未接入'
  })

  function resize() {
    const w = section.clientWidth, h = section.clientHeight
    if (!w || !h) return
    PIX.value = renderer.getPixelRatio() * h / 1100
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h)
    route?.mat.resolution.set(w, h)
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
    beacon?.reset(); beaconFired = false; callouts?.hide()
    if (route) { route.geo.instanceCount = 0; routeStart = 0; callouts?.setAnchor('route', tmpV.fromArray(route.flat, 0)); showBeat(route, 0) }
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
    if (beaconHit(e.clientX, e.clientY) && !reduced) { waveT0 = performance.now(); waveK = 1; beacon?.surge(1); callouts?.pulse() }
  })

  // 只在这一屏可见、且没被模块浮层盖住时渲染
  const host = section.closest('main')
  const clock = new THREE.Clock()
  // 自适应：进场播完后连续 45 帧平均低于约 48 帧/秒，就少画 25% 颗粒（顺序是随机的，减少只会均匀变稀），最低 40 万
  let slowSum = 0, slowN = 0
  function adapt(dt) {
    if (!beaconFired || !setGrainCount || grainCount <= 400000 || dt > 0.1) return
    slowSum += dt
    if (++slowN < 45) return
    if (slowSum / slowN > 1 / 48) { grainCount = Math.max(400000, Math.round(grainCount * 0.75)); setGrainCount(grainCount) }
    slowSum = slowN = 0
  }
  function frame() {
    const rawDt = clock.getDelta(), dt = Math.min(rawDt, 0.1)
    if (host?.inert) return
    adapt(rawDt)
    U.uTime.value += dt
    if (mapRoot && !reduced && revealStart) {
      const k = Math.min(1, (performance.now() - revealStart) / 2600)
      const e = 1 - Math.pow(1 - k, 3)
      U.uReveal.value = (minY - 0.05) + (maxY - minY + 0.1) * e
      if (k >= 1 && !beaconFired) { beaconFired = true; beacon?.start(); callouts?.show(); routeStart = performance.now() }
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
    if (route && routeStart) {
      // 约 10 秒匀速画完，让每个剧情节点都看得清（原先 3.2 秒 + 缓出，节点一闪而过）
      const k = Math.min(1, (performance.now() - routeStart) / 10000)
      route.geo.instanceCount = Math.round(route.total * k)
      const h = route.geo.instanceCount * 3, f = route.flat
      callouts?.setAnchor('route', tmpV.set(f[h], f[h + 1], f[h + 2]))
      showBeat(route, route.geo.instanceCount)
      if (k >= 1) routeStart = 0
    }
    U.uPulse.value *= 0.94
    beacon?.update(performance.now())
    controls.update(dt)
    composer.render()
    callouts?.update(camera)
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
  }, { rootMargin: '-8px 0px' })   // 相邻两屏贴边也算相交，会在屏幕外白白渲染另一张图：往里收 8px
  io.observe(section)
}

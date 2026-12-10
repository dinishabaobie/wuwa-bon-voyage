// 黑海岸全息的引线标注：面板固定在屏幕上，线头钉在 3D 地图的点上，随镜头旋转实时重算折线。
// 折线：锚点 → 45° 斜线 → 水平线 → 面板接线口。小标注在锚点转到地图背面那一侧时淡出，避免引线横穿地图。
import * as THREE from 'three'

const SVG_NS = 'http://www.w3.org/2000/svg'
// 透明度写成定点小数：极小值用 String() 会变成 1e-36 这类科学计数法，CSS 不认，元素反而全亮
const op = (x) => (x < 0.002 ? '0' : x.toFixed(3))

function el(tag, cls, html) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html != null) e.innerHTML = html
  return e
}

// preset：'black-shores'（区域面板 + 光柱告警）或 'night-city'（追车路线）
export function createCallouts(section, { reduced = false, preset = 'black-shores' } = {}) {
  const root = el('div', 'holo-ui')
  root.setAttribute('aria-hidden', 'false')
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.classList.add('holo-lines')
  root.append(svg)
  section.append(root)

  const defs = preset === 'night-city' ? [
    {
      // 追车红线：线头跟着路线的绘制头走，画完停在终点
      key: 'route', side: 'left', cls: 'co co--signal co--route',
      html: `
        <div class="co-tags"><span class="is-alert">心域异象</span><span>R-3.4</span><i class="co-port"></i></div>
        <p class="co-route-title">心之集域 · 夜之城</p>
        <p class="co-route-beat" data-k="route-beat">—</p>
        <p class="co-sig-freq">路程：<b data-k="route-len">—</b></p>
        <p class="co-sig-freq">节点：<b data-k="route-node">—</b></p>`,
    },
    {
      // 区域瞄准框：四角括号框住区域（每帧按立体范围投影），再从框角拉一根引线到左下的名字
      key: 'plaza', frame: true, cls: 'co co-area',
      html: '<div class="co-area-name">樱花广场<i class="co-port"></i></div>',
    },
  ] : [
    {
      key: 'main', side: 'left', cls: 'co co--main',
      html: `
        <div class="co-status"><span class="co-status-tag">区域状态</span><span class="co-status-val">泰提斯 · 校正后运转</span><i class="co-port"></i></div>
        <dl class="co-metrics">
          <div><dt>核心系统</dt><dd>泰提斯</dd></div>
          <div><dt>管理者</dt><dd>守岸人</dd></div>
        </dl>`,
    },
    {
      // 红色光柱：泰提斯对黎那汐塔岁主信号熄灭的告警标记
      key: 'signal', side: 'right', cls: 'co co--signal',
      html: `
        <div class="co-tags"><i class="co-port"></i><span class="is-alert">频率异常</span><span>R-2.2</span></div>
        <p class="co-sig-title">IMPERATOR</p>
        <p class="co-sig-freq">频率：<b>0.00 Hz</b></p>`,
    },
  ]

  const items = defs.map((d) => {
    const panel = el('div', d.cls, d.html)
    root.append(panel)
    const path = document.createElementNS(SVG_NS, 'path')
    if (d.frame) path.classList.add('co-frame', `co-frame--${d.key}`)
    else { path.setAttribute('pathLength', '1'); path.classList.add('co-line', `co-line--${d.key}`) }
    svg.append(path)
    let lead = null
    if (d.frame) {
      lead = document.createElementNS(SVG_NS, 'path')
      lead.setAttribute('pathLength', '1')
      lead.classList.add('co-line', `co-line--${d.key}`)
      svg.append(lead)
    }
    return { ...d, panel, path, lead, port: [0, 0], anchor: null, draw: 0, alpha: 1 }
  })
  const byKey = Object.fromEntries(items.map((it) => [it.key, it]))

  let W = 1, H = 1
  function measure() {
    const r = section.getBoundingClientRect()
    W = r.width; H = r.height
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
    for (const it of items) {
      const port = it.panel.querySelector('.co-port')
      if (!port) continue
      const p = port.getBoundingClientRect()
      it.port = [p.left + p.width / 2 - r.left, p.top + p.height / 2 - r.top]
    }
  }
  const ro = new ResizeObserver(measure); ro.observe(section)

  // 进场：面板依次亮起，引线从面板一侧画向锚点
  let shownAt = 0
  function show() {
    measure()
    shownAt = reduced ? -1 : performance.now()
    root.classList.add('is-on')
  }
  function hide() {
    shownAt = 0
    root.classList.remove('is-on')
    for (const it of items) { it.draw = 0; it.path.style.opacity = '0'; if (it.lead) it.lead.style.opacity = '0' }
  }

  const v = new THREE.Vector3()
  let cam = null
  function update(camera) {
    cam = camera
    if (!shownAt) return
    const now = performance.now()
    const mid = (() => { v.copy(center).project(camera); return (v.x + 1) / 2 * W })()
    items.forEach((it, i) => {
      if (it.frame) { if (it.corners) drawFrame(it, now); return }
      if (!it.anchor) return
      v.copy(it.anchor).project(camera)
      const ax = (v.x + 1) / 2 * W, ay = (1 - v.y) / 2 * H
      const [px, py] = it.port

      // 画线进度：主标注先画，小标注错开
      const t = shownAt < 0 ? 1 : Math.min(1, Math.max(0, (now - shownAt - 250 - i * 280) / 750))
      it.draw = 1 - Math.pow(1 - t, 3)

      // 小标注：锚点转到另一侧时淡出
      let target = 1
      if (it.fade) {
        const d = it.side === 'right' ? ax - mid : mid - ax
        target = Math.min(1, Math.max(0, (d + 10) / 90))
      }
      it.alpha += (target - it.alpha) * 0.12
      const a = it.alpha * Math.min(1, it.draw * 3)

      // 折线：从面板口水平出发，最后一段斜线到锚点（够远时正好 45°，太近时保留一小段水平线再变陡）
      const dx = ax - px, dy = ay - py, dir = Math.sign(dx) || 1
      const run = Math.max(Math.min(28, Math.abs(dx) * 0.5), Math.abs(dx) - Math.abs(dy))
      const ex = px + dir * run
      it.path.setAttribute('d', `M${px.toFixed(1)},${py.toFixed(1)} H${ex.toFixed(1)} L${ax.toFixed(1)},${ay.toFixed(1)}`)
      it.path.style.strokeDashoffset = op(1 - it.draw)
      it.path.style.opacity = op(a)
      it.panel.style.opacity = op(it.fade ? it.alpha : 1)
    })
  }

  // 四角瞄准框：8 个角投影到屏幕取外接矩形，四个角各画一个 L；进场时从大往里收拢
  function drawFrame(it, now) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, behind = false
    for (const c of it.corners) {
      v.copy(c).project(cam)
      if (v.z > 1) behind = true
      const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
    }
    const t = shownAt < 0 ? 1 : Math.min(1, Math.max(0, (now - shownAt - 600) / 700))
    const e = 1 - Math.pow(1 - t, 3), pad = 8 + (1 - e) * 40
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad
    const L = Math.max(8, Math.min(22, (x1 - x0) * 0.22, (y1 - y0) * 0.22))
    const f = (n) => n.toFixed(1)
    it.path.setAttribute('d',
      `M${f(x0)},${f(y0 + L)} V${f(y0)} H${f(x0 + L)} M${f(x1 - L)},${f(y0)} H${f(x1)} V${f(y0 + L)}` +
      ` M${f(x1)},${f(y1 - L)} V${f(y1)} H${f(x1 - L)} M${f(x0 + L)},${f(y1)} H${f(x0)} V${f(y1 - L)}`)
    const a = behind ? 0 : e
    it.path.style.opacity = op(a)
    // 引线：框收拢后，从名字的接线口拉到离它最近的框角（折线规则同其他引线）
    const [px, py] = it.port
    const cx = Math.abs(px - x0) < Math.abs(px - x1) ? x0 : x1, cy = Math.abs(py - y0) < Math.abs(py - y1) ? y0 : y1
    const tl = shownAt < 0 ? 1 : Math.min(1, Math.max(0, (now - shownAt - 1300) / 700))
    const dl = 1 - Math.pow(1 - tl, 3)
    const dx = cx - px, dy = cy - py, dir = Math.sign(dx) || 1
    const run = Math.max(Math.min(28, Math.abs(dx) * 0.5), Math.abs(dx) - Math.abs(dy))
    it.lead.setAttribute('d', `M${f(px)},${f(py)} H${f(px + dir * run)} L${f(cx)},${f(cy)}`)
    it.lead.style.strokeDashoffset = op(1 - dl)
    it.lead.style.opacity = op(behind ? 0 : Math.min(1, dl * 3))
    it.panel.style.opacity = op(behind ? 0 : 1)
  }

  const center = new THREE.Vector3()
  return {
    show, hide, update, measure,
    setCenter(c) { center.copy(c) },
    // 区域框的立体范围（两个对角点）
    setFrame(key, a, b) {
      byKey[key].corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? b.x : a.x, i & 2 ? b.y : a.y, i & 4 ? b.z : a.z))
    },
    setAnchor(key, p) { const it = byKey[key]; if (it.anchor) it.anchor.copy(p); else it.anchor = p.clone() },
    // 点击光柱：告警面板闪一下，心电线短暂出现一次回响
    pulse() {
      const p = byKey.signal?.panel
      if (!p) return
      p.classList.remove('is-surge'); void p.offsetWidth; p.classList.add('is-surge')
      clearTimeout(p._t); p._t = setTimeout(() => p.classList.remove('is-surge'), 1900)
    },
    setValue(key, text) { const n = root.querySelector(`[data-k="${key}"]`); if (n) n.textContent = text },
    // 换一个剧情节点：文字更新并带一下进场动画
    setBeat(text) {
      const n = root.querySelector('[data-k="route-beat"]')
      if (!n || n.textContent === text) return
      n.textContent = text; n.classList.remove('is-tick'); void n.offsetWidth; n.classList.add('is-tick')
    },
  }
}

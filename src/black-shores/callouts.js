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

export function createCallouts(section, { reduced = false } = {}) {
  const root = el('div', 'holo-ui')
  root.setAttribute('aria-hidden', 'false')
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.classList.add('holo-lines')
  root.append(svg)
  section.append(root)

  const defs = [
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
    path.setAttribute('pathLength', '1')
    path.classList.add('co-line', `co-line--${d.key}`)
    svg.append(path)
    return { ...d, panel, path, port: [0, 0], anchor: null, draw: 0, alpha: 1 }
  })
  const byKey = Object.fromEntries(items.map((it) => [it.key, it]))

  let W = 1, H = 1
  function measure() {
    const r = section.getBoundingClientRect()
    W = r.width; H = r.height
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
    for (const it of items) {
      const p = it.panel.querySelector('.co-port').getBoundingClientRect()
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
    for (const it of items) { it.draw = 0; it.path.style.opacity = '0' }
  }

  const v = new THREE.Vector3()
  function update(camera) {
    if (!shownAt) return
    const now = performance.now()
    const mid = (() => { v.copy(center).project(camera); return (v.x + 1) / 2 * W })()
    items.forEach((it, i) => {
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

  const center = new THREE.Vector3()
  return {
    show, hide, update, measure,
    setCenter(c) { center.copy(c) },
    setAnchor(key, p) { byKey[key].anchor = p.clone() },
    // 点击光柱：告警面板闪一下，心电线短暂出现一次回响
    pulse() {
      const p = byKey.signal.panel
      p.classList.remove('is-surge'); void p.offsetWidth; p.classList.add('is-surge')
      clearTimeout(p._t); p._t = setTimeout(() => p.classList.remove('is-surge'), 1900)
    },
    setValue(key, text) { const n = root.querySelector(`[data-k="${key}"]`); if (n) n.textContent = text },
  }
}

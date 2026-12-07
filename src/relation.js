import './view-chrome.css' // 返回按钮等通用外壳
import './relation.css'  // 关系看板样式
import canvasRaw from './relations.canvas?raw'

const PRESET = { '1': '#fb464c', '2': '#e9973f', '3': '#e0de71', '4': '#44cf6e', '5': '#53dfdd', '6': '#a882ff' }
const colorOf = (c, fb = '#5eadc8') => (!c ? fb : (PRESET[c] || c))

// 把群像关系看板渲染进 root，返回 cleanup 函数。onBack 为「返回」回调。
export function mountRelation(root, onBack) {
  root.innerHTML = `
    <a class="back" href="./index.html#home"><span aria-hidden="true">◂</span> 返回泰提斯终端</a>
    <header class="rel-head">
      <p class="rel-kicker">RELATION MAP</p>
      <h1 class="rel-title">群像</h1>
      <p class="rel-hint">势力人物关系总图　·　横向滚动 · 悬停预览 · 点击锁定关系</p>
    </header>
    <div class="board-wrap">
      <div class="board-inner">
        <svg class="board-lines" xmlns="http://www.w3.org/2000/svg"></svg>
        <div class="board-cols"></div>
        <svg class="board-labels" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"></svg>
      </div>
    </div>`
  root.querySelector('.back').addEventListener('click', (e) => { e.preventDefault(); onBack && onBack() })

  const data = JSON.parse(canvasRaw)
  const NODES = data.nodes || []
  const EDGES = data.edges || []

  const groups = NODES.filter((n) => n.type === 'group')
  const inside = (n, g) =>
    n.x >= g.x - 5 && n.y >= g.y - 5 &&
    n.x + n.width <= g.x + g.width + 5 && n.y + n.height <= g.y + g.height + 5
  const groupOf = (n) => { const g = groups.find((gp) => inside(n, gp)); return g ? g.label : null }

  const items = NODES
    .filter((n) => n.type === 'text' && n.text && n.text.trim())
    .map((n) => ({ id: n.id, color: colorOf(n.color), text: n.text, group: groupOf(n) }))
  const hasCard = new Set(items.map((i) => i.id))

  const rel = {}
  EDGES.forEach((e) => {
    if (!hasCard.has(e.fromNode) || !hasCard.has(e.toNode)) return
    const info = { color: colorOf(e.color, 'rgba(150,170,200,.7)'), label: e.label || '' }
    ;(rel[e.fromNode] = rel[e.fromNode] || new Map()).set(e.toNode, info)
    ;(rel[e.toNode] = rel[e.toNode] || new Map()).set(e.fromNode, info)
  })

  const mdHTML = (t) => t.split('\n').map((line) =>
    line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')).join('<br>')

  const BS = (groups.find((g) => /黑海岸/.test(g.label)) || {}).label
  const CENTER = (groups.find((g) => /主线/.test(g.label)) || {}).label
  const ANTAG = (groups.find((g) => /残星会/.test(g.label)) || {}).label
  const INTL = (groups.find((g) => /国际/.test(g.label)) || {}).label
  const pinnedCols = [BS, CENTER, ANTAG, INTL].filter(Boolean)
  const verKey = (label) => {
    const m = label.match(/(\d+)\.(\d+)/)
    return m ? parseInt(m[1], 10) * 100 + parseInt(m[2], 10) : -1
  }
  const rest = groups.map((g) => g.label).filter((l) => !pinnedCols.includes(l))
  rest.sort((a, b) => {
    const va = verKey(a), vb = verKey(b)
    if (va === vb) return 0
    if (va === -1) return 1
    if (vb === -1) return -1
    return vb - va
  })
  const order = [...pinnedCols, ...rest]

  const cols = root.querySelector('.board-cols')
  const cardById = {}
  function makeColumn(label, arr, gcol) {
    if (!arr.length) return
    const col = document.createElement('section')
    col.className = 'board-col'
    col.style.setProperty('--c', gcol)
    const head = document.createElement('h3')
    head.className = 'col-head'
    head.innerHTML = `<span>${label}</span><i>${arr.length}</i>`
    col.appendChild(head)
    arr.forEach((it) => {
      const card = document.createElement('article')
      card.className = 'bcard'
      card.style.setProperty('--c', it.color)
      card.dataset.id = it.id
      card.setAttribute('role', 'button')
      card.setAttribute('tabindex', '0')
      card.setAttribute('aria-pressed', 'false')
      card.setAttribute('aria-label', it.text.replace(/\*\*/g, '').replace(/\n/g, ' '))
      card.innerHTML = mdHTML(it.text)
      col.appendChild(card)
      cardById[it.id] = card
    })
    cols.appendChild(col)
  }
  const CAT_RANK = { '#1565C0': 1, '#2E7D32': 1, '#5D4037': 2, '#00838F': 3, '#8E24AA': 4, '#EF6C00': 5, '#455A64': 6 }
  const degOf = (id) => (rel[id] ? rel[id].size : 0)
  // 卡片首行的中文名（去掉 ** 和英文/括号后缀），用于匹配分组标题里的地区锚点
  const cnName = (it) => it.text.replace(/\*\*/g, '').trim().split(/[\s/·（(]/)[0]
  // 每列的「地区/势力锚点」：标题里最先出现的那个节点（如 黑海岸列 → 黑海岸）
  const anchorIds = new Set()
  order.forEach((label) => {
    const cands = items.filter((i) => i.group === label && cnName(i) && label.includes(cnName(i)))
    if (!cands.length) return
    cands.sort((a, b) => (label.indexOf(cnName(a)) - label.indexOf(cnName(b))) || (degOf(b.id) - degOf(a.id)))
    anchorIds.add(cands[0].id)
  })
  // 重要程度分层：地区锚点(0) → 系统/鸣式·橙(1) → 守岸人阵营·红(2) → 其余(3)；同层按关系数多→少
  const impRank = (it) => anchorIds.has(it.id) ? 0 : it.color === '#EF6C00' ? 1 : it.color === '#fb464c' ? 2 : 3
  const impSort = (arr) => arr.slice().sort((a, b) =>
    (impRank(a) - impRank(b)) || (degOf(b.id) - degOf(a.id)) || ((CAT_RANK[a.color] ?? 7) - (CAT_RANK[b.color] ?? 7)))
  order.forEach((label) => {
    makeColumn(label, impSort(items.filter((i) => i.group === label)),
      colorOf((groups.find((g) => g.label === label) || {}).color))
  })
  const loose = items.filter((i) => i.group === null)
  if (loose.length) makeColumn('其它', impSort(loose), '#8aa0b8')

  const binner = root.querySelector('.board-inner')
  const lines = root.querySelector('.board-lines')
  const labels = root.querySelector('.board-labels')
  const SVGNS = 'http://www.w3.org/2000/svg'
  function sizeLines() {
    const width = binner.scrollWidth
    const height = binner.scrollHeight
    ;[lines, labels].forEach((layer) => {
      layer.setAttribute('width', width)
      layer.setAttribute('height', height)
    })
  }
  sizeLines()
  // 字体加载完成后列宽会变，重新量一次画布
  document.fonts?.ready?.then(sizeLines)
  const onResize = () => {
    sizeLines()
    // 窗口变化令列重排：锁定中的连线按新坐标重画，悬停态的直接清掉
    if (pinned) drawRelations(pinned)
    else { lines.innerHTML = ''; labels.innerHTML = '' }
  }
  window.addEventListener('resize', onResize)

  function cardPosition(card) {
    const ir = binner.getBoundingClientRect()
    const r = card.getBoundingClientRect()
    return {
      x: r.left - ir.left + r.width / 2,
      y: r.top - ir.top + r.height / 2,
      right: r.right - ir.left,
      top: r.top - ir.top,
    }
  }
  function drawRelations(id) {
    lines.innerHTML = ''
    labels.innerHTML = ''
    const m = rel[id]; if (!m) return
    const source = cardById[id]
    const a = cardPosition(source)
    const sameColumn = [...m.keys()]
      .filter((oid) => cardById[oid]?.parentElement === source.parentElement)
      .map((oid) => ({ oid, y: cardPosition(cardById[oid]).y }))
      .sort((first, second) => Math.abs(first.y - a.y) - Math.abs(second.y - a.y))
    const lanes = new Map(sameColumn.map(({ oid }, index) => [oid, index]))
    const laneStep = Math.min(5, 17 / Math.max(1, lanes.size - 1))

    m.forEach((info, oid) => {
      const c = cardById[oid]; if (!c) return
      const b = cardPosition(c)
      const same = lanes.has(oid)
      const mx = (a.x + b.x) / 2
      const path = document.createElementNS(SVGNS, 'path')
      if (same) {
        const lane = lanes.get(oid)
        const rail = a.right + 5 + lane * laneStep
        const sourceY = a.y + (lane - (lanes.size - 1) / 2) * Math.min(4, 30 / lanes.size)
        path.setAttribute('d', `M ${a.right} ${sourceY} H ${rail} V ${b.y} H ${b.right}`)
      } else {
        path.setAttribute('d', `M ${a.x} ${a.y} C ${mx} ${a.y}, ${mx} ${b.y}, ${b.x} ${b.y}`)
      }
      path.setAttribute('fill', 'none')
      path.setAttribute('stroke', info.color)
      path.setAttribute('stroke-width', '2')
      path.setAttribute('stroke-opacity', '.9')
      lines.appendChild(path)
      if (info.label) {
        const group = document.createElementNS(SVGNS, 'g')
        group.setAttribute('class', 'edge-label-group')
        const tx = document.createElementNS(SVGNS, 'text')
        const txX = same ? b.right - 9 : mx
        const ty = same ? b.top - 8 : (a.y + b.y) / 2 - 4
        tx.setAttribute('x', txX); tx.setAttribute('y', ty)
        tx.setAttribute('text-anchor', same ? 'end' : 'middle'); tx.setAttribute('class', 'edge-label')
        tx.textContent = info.label
        group.appendChild(tx)
        labels.appendChild(group)

        // 标签单独浮在卡片上方，并用底板隔开卡片正文，避免文字被背景内容吞没。
        const textWidth = tx.getComputedTextLength()
        const bg = document.createElementNS(SVGNS, 'rect')
        bg.setAttribute('class', 'edge-label-bg')
        bg.setAttribute('x', txX - (same ? textWidth : textWidth / 2) - 7)
        bg.setAttribute('y', ty - 14)
        bg.setAttribute('width', textWidth + 14)
        bg.setAttribute('height', 19)
        bg.setAttribute('rx', '4')
        bg.setAttribute('stroke', info.color)
        group.insertBefore(bg, tx)
      }
    })
  }

  let pinned = null
  function setFocus(id) {
    clearFocusUI()
    const card = cardById[id]; if (!card) return
    binner.classList.add('focusing')
    card.classList.add('hl', 'is-src')
    const m = rel[id]
    if (m) m.forEach((_, oid) => cardById[oid] && cardById[oid].classList.add('hl'))
    drawRelations(id)
  }
  function clearFocusUI() {
    binner.classList.remove('focusing')
    root.querySelectorAll('.bcard.hl, .bcard.is-src').forEach((c) => c.classList.remove('hl', 'is-src'))
    lines.innerHTML = ''
    labels.innerHTML = ''
  }

  Object.entries(cardById).forEach(([id, card]) => {
    card.addEventListener('pointerenter', () => { if (!pinned) setFocus(id) })
    card.addEventListener('pointerleave', () => { if (!pinned) clearFocusUI() })
    const activate = () => {
      if (pinned === id) { pinned = null; clearFocusUI() }
      else { pinned = id; setFocus(id) }
      Object.entries(cardById).forEach(([cardId, item]) => item.setAttribute('aria-pressed', String(cardId === pinned)))
    }
    card.addEventListener('click', (e) => { e.stopPropagation(); activate() })
    card.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      e.stopPropagation()
      activate()
    })
  })
  binner.addEventListener('click', () => {
    if (!pinned) return
    pinned = null
    clearFocusUI()
    Object.values(cardById).forEach((card) => card.setAttribute('aria-pressed', 'false'))
  })

  return () => window.removeEventListener('resize', onResize)
}

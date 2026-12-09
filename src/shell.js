// 主页与独立子页共用：自定义光标 + BGM 跨页续播

// 悬停放大的元素（主页与子页选择器的并集）
const HOVER_SEL = 'a, button, .bcard, .subject-card, .wall-chip, .hero-module, .tl-item'

// 光标初始隐藏，首次移动时才在指针处出现，避免开屏时停在屏幕正中
export function setupCursor(cursor) {
  let ready = false
  cursor.style.opacity = '0'
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return
    cursor.style.translate = `${e.clientX}px ${e.clientY}px`
    if (!ready) { cursor.style.opacity = '1'; ready = true }
  }, { passive: true })
  document.addEventListener('pointerover', (e) => { if (e.target.closest(HOVER_SEL)) cursor.classList.add('is-active') })
  document.addEventListener('pointerout', (e) => {
    if (e.target.closest(HOVER_SEL) && !e.relatedTarget?.closest(HOVER_SEL)) cursor.classList.remove('is-active')
  })
}

// BGM 开关：跨页恢复进度并写回 sessionStorage；被自动播放策略拦下时在首次交互时补播
export function setupBGM(btn) {
  const bgm = new Audio('bgm.mp3')
  bgm.preload = 'metadata'
  bgm.loop = true
  bgm.volume = 0.7
  const savedT = parseFloat(sessionStorage.getItem('bgmTime') || '0')
  if (savedT) bgm.addEventListener('loadedmetadata', () => { try { bgm.currentTime = savedT } catch {} })

  const ui = (on) => {
    btn.classList.toggle('playing', on)
    btn.querySelector('.bgm-label').textContent = on ? '音乐 开' : '音乐 关'
  }
  const soundOn = () => bgm.play().then(() => { ui(true); sessionStorage.setItem('bgmOn', '1') }).catch(() => {})
  const soundOff = () => { bgm.pause(); ui(false); sessionStorage.setItem('bgmOn', '0') }
  btn.addEventListener('click', () => (bgm.paused ? soundOn() : soundOff()))

  setInterval(() => { if (!bgm.paused) sessionStorage.setItem('bgmTime', String(bgm.currentTime)) }, 1000)
  window.addEventListener('pagehide', () => sessionStorage.setItem('bgmTime', String(bgm.currentTime)))

  const resumeIfOn = () => {
    if (sessionStorage.getItem('bgmOn') !== '1') return
    const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    const stop = () => EVENTS.forEach((ev) => window.removeEventListener(ev, kick))
    // 补播只做一次；点在音乐开关上时交给按钮自己切换
    function kick(e) {
      stop()
      if (btn.contains(e.target)) return
      if (bgm.paused && sessionStorage.getItem('bgmOn') === '1') soundOn()
    }
    EVENTS.forEach((ev) => window.addEventListener(ev, kick, { passive: true }))
    soundOn().then(() => { if (!bgm.paused) stop() })
  }
  return { soundOn, soundOff, resumeIfOn }
}

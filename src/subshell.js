// 独立访问子页面时的外壳：创建光标/音乐按钮 DOM（SPA 内这些 DOM 在 index.html）
import { setupCursor, setupBGM } from './shell.js'

const cursor = document.createElement('div')
cursor.id = 'cursor'
cursor.setAttribute('aria-hidden', 'true')
document.body.appendChild(cursor)
setupCursor(cursor)

const btn = document.createElement('button')
btn.id = 'bgm-toggle'
btn.setAttribute('aria-label', '音乐开关')
btn.innerHTML = '<span class="bgm-bars"><i></i><i></i><i></i><i></i></span><span class="bgm-label">音乐 关</span>'
document.body.appendChild(btn)
setupBGM(btn).resumeIfOn()

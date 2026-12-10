// 独立访问 tide.html 时的入口
import './tethys-fonts.css'
import './page.css'
import './subshell.js'
import { mountTide } from './tide.js'

document.documentElement.style.setProperty('--accent', '#3a9fe8')
const root = document.getElementById('view-root')
root.style.cssText = 'position:fixed;inset:0;overflow:auto'
mountTide(root, () => { location.href = './index.html#home' })

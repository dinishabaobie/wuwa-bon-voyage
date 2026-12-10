// 独立访问 observation.html 时的入口
import './tethys-fonts.css'
import './page.css'
import './subshell.js'
import { mountObservation } from './observation.js'

document.documentElement.style.setProperty('--accent', '#8b9aff')
const root = document.getElementById('view-root')
root.style.cssText = 'position:fixed;inset:0;overflow:auto'
mountObservation(root, () => { location.href = './index.html#home' })

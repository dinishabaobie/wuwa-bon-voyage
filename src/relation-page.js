// 独立访问 relation.html 时的入口；SPA 内由 main.js 调 mountRelation
import './tethys-fonts.css'
import './page.css'
import './subshell.js'
import { mountRelation } from './relation.js'

document.documentElement.style.setProperty('--accent', '#ffb066')
mountRelation(document.getElementById('view-root'), () => { location.href = './index.html#home' })

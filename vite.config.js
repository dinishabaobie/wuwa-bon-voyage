import { defineConfig } from 'vite'
import { existsSync } from 'node:fs'

// 相对路径：打包产物部署在 GitHub Pages 子路径下
export default defineConfig({
  base: './',
  // 哪些全息地图的颗粒数据在：缺数据的那张不挂载
  define: {
    __HOLO_DATA__: JSON.stringify({
      'black-shores': existsSync('public/holo/grains.bin') && existsSync('public/holo/occluder.glb'),
      'night-city': existsSync('public/holo/night-city/grains.bin') && existsSync('public/holo/night-city/occluder.glb'),
    }),
  },
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        observation: 'observation.html',
        tide: 'tide.html',
        relation: 'relation.html',
      },
    },
  },
})

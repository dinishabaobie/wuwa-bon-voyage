import { defineConfig } from 'vite'
import { existsSync } from 'node:fs'

// 相对路径：打包产物部署在 GitHub Pages 子路径下
export default defineConfig({
  base: './',
  // 没有颗粒数据文件时不挂载黑海岸全息
  define: {
    __HOLO_DATA__: JSON.stringify(existsSync('public/holo/grains.bin') && existsSync('public/holo/occluder.glb')),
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

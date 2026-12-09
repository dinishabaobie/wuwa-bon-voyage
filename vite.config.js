import { defineConfig } from 'vite'
import { existsSync } from 'node:fs'

// base 用相对路径，让打包产物在 GitHub Pages 的子路径下也能正常加载
export default defineConfig({
  base: './',
  // 黑海岸全息的颗粒数据在本地才有：没有时不挂载，避免请求 404
  define: {
    __HOLO_DATA__: JSON.stringify(existsSync('public/holo/grains.bin') && existsSync('public/holo/occluder.glb')),
  },
  build: {
    rollupOptions: {
      // 多页面：首页 + 三个模块子页面
      input: {
        main: 'index.html',
        observation: 'observation.html',
        tide: 'tide.html',
        relation: 'relation.html',
      },
    },
  },
})

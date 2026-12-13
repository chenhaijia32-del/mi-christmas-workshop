import { defineConfig } from 'vite'

export default defineConfig({
  // The GitHub Pages project site is served from /mi-christmas-workshop/.
  base: '/mi-christmas-workshop/',
  optimizeDeps: { include: ['@mediapipe/tasks-vision'] },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three'
        },
      },
    },
  },
})

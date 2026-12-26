import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { loadEnv } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '')

  return {
    main: {
      plugins: [externalizeDepsPlugin()],
      define: {
        __POMOPLAY_SPOTIFY_CLIENT_ID__: JSON.stringify(
          env.POMOPLAY_SPOTIFY_CLIENT_ID ?? '',
        ),
      },
      build: {
        rollupOptions: {
          input: {
            index: resolve(root, 'src/main/index.ts'),
          },
        },
      },
    },
    preload: {
      plugins: [externalizeDepsPlugin()],
      build: {
        rollupOptions: {
          input: {
            index: resolve(root, 'src/preload/index.ts'),
          },
          output: {
            format: 'cjs',
            entryFileNames: '[name].cjs',
          },
        },
      },
    },
    renderer: {
      resolve: {
        alias: {
          '@': resolve(root, 'src/renderer/src'),
        },
      },
      plugins: [react(), tailwindcss()],
    },
  }
})

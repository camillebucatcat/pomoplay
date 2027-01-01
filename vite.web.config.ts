import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const root = fileURLToPath(new URL('.', import.meta.url))
const webRoot = resolve(root, 'src/renderer/web')

const webCspPlugin: Plugin = {
  name: 'pomoplay-web-csp',
  transformIndexHtml(html, context) {
    if (!context.server) return html
    return html
      .replace("script-src 'self';", "script-src 'self' 'unsafe-inline';")
      .replace(
        "connect-src 'self' https://accounts.spotify.com https://api.spotify.com;",
        "connect-src 'self' https://accounts.spotify.com https://api.spotify.com ws://127.0.0.1:5173 http://127.0.0.1:5173;",
      )
  },
}

const githubPagesFallbackPlugin = (base: string): Plugin => ({
  name: 'pomoplay-github-pages-fallback',
  apply: 'build',
  generateBundle() {
    const source = readFileSync(resolve(webRoot, '404.html'), 'utf8')
      .replace('__POMOPLAY_BASE_PATH__', base)
    this.emitFile({ type: 'asset', fileName: '404.html', source })
  },
})

export default defineConfig(({ mode }) => {
  // Reads .env.development for `vite` and .env.production for `vite build` and `vite preview`.
  const appUrl = loadEnv(mode, root, 'VITE_').VITE_APP_URL
  if (!appUrl) throw new Error(`VITE_APP_URL is not set for the "${mode}" mode.`)
  // The base path is the path of the app URL: "/" locally, "/pomoplay/" on GitHub Pages.
  const base = new URL(`${appUrl.replace(/\/+$/, '')}/`).pathname

  return {
    base,
    root: webRoot,
    envDir: root,
    plugins: [webCspPlugin, githubPagesFallbackPlugin(base), react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
    },
    preview: {
      host: '127.0.0.1',
    },
    build: {
      outDir: resolve(root, 'dist-web'),
      emptyOutDir: true,
    },
  }
})

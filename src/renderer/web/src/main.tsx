import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '../../src/App'
import { createWebApis } from '../../src/web-api'
import { SpotifyCallback } from '../../src/web-callback'
import { WebPushClient } from './push-client'
import './web.css'

const appBasePath = import.meta.env.BASE_URL
const githubPagesRedirectKey = 'pomoplay.github-pages-redirect'

function restoreGitHubPagesRoute(): void {
  const currentUrl = new URL(window.location.href)
  let redirectPath: string | null = null
  try {
    redirectPath = sessionStorage.getItem(githubPagesRedirectKey)
    sessionStorage.removeItem(githubPagesRedirectKey)
  } catch {
    // The fallback query parameter is used if browser storage is unavailable.
  }
  redirectPath ??= currentUrl.searchParams.get('__pomoplay_redirect')
  if (
    !redirectPath ||
    !redirectPath.startsWith('/') ||
    redirectPath.startsWith('//')
  ) {
    return
  }
  window.history.replaceState(null, '', redirectPath)
}

restoreGitHubPagesRoute()
window.pomoplayWebApp = true
window.pomoplayBasePath = appBasePath
document.documentElement.classList.add('web-app')
Object.assign(window, createWebApis())
if (import.meta.env.VITE_WEB_PUSH_ENABLED !== 'false') {
  window.webPush = new WebPushClient()
}

const callbackPath = new URL('callback', new URL(appBasePath, window.location.origin)).pathname
const isSpotifyCallback = window.location.pathname === callbackPath

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isSpotifyCallback ? <SpotifyCallback /> : <App />}
  </React.StrictMode>,
)

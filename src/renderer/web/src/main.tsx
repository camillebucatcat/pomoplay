import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '../../src/App'
import { createWebApis } from '../../src/web-api'
import { SpotifyCallback } from '../../src/web-callback'
import './web.css'

window.pomoplayWebApp = true
document.documentElement.classList.add('web-app')
Object.assign(window, createWebApis())

const isSpotifyCallback = window.location.pathname === '/callback'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isSpotifyCallback ? <SpotifyCallback /> : <App />}
  </React.StrictMode>,
)

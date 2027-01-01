/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_ENV: 'development' | 'production'
  readonly VITE_APP_URL: string
  readonly VITE_SPOTIFY_REDIRECT_URI?: string
  readonly VITE_SPOTIFY_CLIENT_ID?: string
}

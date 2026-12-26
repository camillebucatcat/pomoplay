# PomoPlay

A calm desktop Pomodoro timer with optional Spotify playback controls. The app is built with Electron, React, TypeScript, Vite, and Tailwind CSS.

## Run locally

Use Node.js 22.12 or newer. With nvm, run `nvm use` from the project root to select the version in `.nvmrc`.

```sh
npm install
npm run dev
```

PomoPlay includes a default Spotify Client ID, so you can choose **Connect Spotify** without entering one. To use a different Spotify app, set `POMOPLAY_SPOTIFY_CLIENT_ID` for Electron or `VITE_SPOTIFY_CLIENT_ID` for the web app. Copy `.env.example` to `.env.local` to configure these values from a local environment file. Client IDs are public OAuth configuration, not client secrets; PomoPlay uses Authorization Code with PKCE and does not use or request a client secret.

Electron's callback uses an available loopback port (`http://127.0.0.1:<port>/callback`); the port is selected when connecting. Spotify supports dynamic ports for loopback redirects. For web, register the exact web callback URL as described below.

Spotify's current playback endpoints require an active Spotify playback device, and playback control may require Premium. Start Spotify on a device if PomoPlay reports that no playback device is available.

The player can browse your Spotify playlists and a set of featured focus playlists. Playlist access requests Spotify's private and collaborative playlist scopes; if access is denied after an app update, disconnect and reconnect Spotify to approve the added permissions. Playback stays on your Spotify device, and device volume is adjustable when Spotify reports it.

## Timer settings

Open **Settings** to customize Pomodoro, short-break, and long-break durations, as well as the number of completed focus sessions before a long break. Defaults are 25, 5, and 15 minutes, with a long break every 4 focus sessions. Timer and alarm preferences are saved locally and restored on launch; timer changes do not interrupt an in-progress session. Alarm settings let you enable completion sounds, choose and preview an original synthesized tone, and set its volume.

## Projects and tasks

Create projects and Pomodoro tasks from the **Projects & tasks** panel. Select a task before starting a focus session to track completed Pomodoros against its estimate. Use the **To do** and **Done** tabs to manage active and completed tasks; restore completed tasks or clear them all after confirmation. Tasks keep their estimate, completed-session count, notes, completion state, and optional project assignment across app restarts. Data is saved locally in PomoPlay's Electron user-data directory; deleting a project keeps its tasks and removes only their project assignment.

## Security

Spotify authorization, token exchange, refresh, and API requests stay in Electron's main process. The renderer receives only a narrow, typed IPC API exposed from a sandboxed preload. Access and refresh tokens are encrypted with Electron `safeStorage` and are not saved when the OS keychain-backed encryption provider is unavailable. The renderer uses context isolation and has Node integration disabled.

## Build

```sh
npm run build
npm run package
```

## Web app

The browser app is a separate Vite entry that reuses the React dashboard and styles without loading Electron. Start it with:

```sh
npm run web:dev
```

Create a Spotify app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and add the exact web callback URL (`http://127.0.0.1:5173/callback` for local development). For a deployed site, add `https://your-domain.example/callback` and configure the same URL as `VITE_SPOTIFY_REDIRECT_URI`.

Copy `.env.example` to `.env.local` if you want to override the default with `VITE_SPOTIFY_CLIENT_ID`. The client ID is public OAuth configuration; never put a client secret in a `VITE_*` variable or in this app. The redirect URI defaults to the current origin plus `/callback` when `VITE_SPOTIFY_REDIRECT_URI` is unset.

The web app uses Spotify Authorization Code with PKCE and performs token exchange and refresh directly in the browser without a client secret. Browser session tokens are kept in `sessionStorage` and cleared when the browser session ends or Spotify is disconnected. Unlike Electron's OS-keychain-backed storage, browser storage is accessible to scripts running on the app's origin; deploy only over HTTPS, protect the app against script injection, and do not use browser storage as a substitute for server-side secret storage.

Build and preview the static web app with:

```sh
npm run web:build
npm run web:preview
```

The production files are written to `dist-web/`. `vercel.json` configures the build output and rewrites `/callback` to the SPA entry. For Netlify, use `npm run web:build` as the build command, `dist-web` as the publish directory, and add the SPA rewrite `/* /index.html 200`.

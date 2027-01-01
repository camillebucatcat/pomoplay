# Running project

https://camillebucatcat.github.io/pomoplay/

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

PomoPlay is a remote control: audio plays in Spotify on one of your devices, and playback control may require Premium. The player shows the active device and lets you switch between available ones. When none is active, it explains that Spotify needs to be open on a device.

The player can browse your Spotify playlists and a set of featured focus playlists. Playlist access requests Spotify's private and collaborative playlist scopes; if access is denied after an app update, disconnect and reconnect Spotify to approve the added permissions. Playback stays on your Spotify device, and device volume is adjustable when Spotify reports it.

## Timer settings

Open **Settings** to customize Pomodoro, short-break, and long-break durations, as well as the number of completed focus sessions before a long break. Defaults are 25, 5, and 15 minutes, with a long break every 4 focus sessions. Timer and alarm preferences are saved locally and restored on launch; timer changes do not interrupt an in-progress session. Alarm settings let you enable completion sounds, choose and preview an original synthesized tone, and set its volume.

## Projects and tasks

Create projects and Pomodoro tasks from the **Projects & tasks** panel. Select a task before starting a focus session to track completed Pomodoros against its estimate. Use the **To do** and **Done** tabs to manage active and completed tasks; restore completed tasks or clear them all after confirmation. Tasks keep their estimate, completed-session count, notes, completion state, and optional project assignment across app restarts. Data is saved locally in PomoPlay's Electron user-data directory; deleting a project keeps its tasks and removes only their project assignment.

## Security

Spotify authorization, token exchange, refresh, and API requests stay in Electron's main process. The renderer receives only a narrow, typed IPC API exposed from a sandboxed preload. Access and refresh tokens are encrypted with Electron `safeStorage` and are not saved when the OS keychain-backed encryption provider is unavailable. The renderer uses context isolation and has Node integration disabled.

## Build

Run these from the project root. First switch to Node 22:

```sh
nvm use
```

Build the app:

```sh
npm run build
```

Build the DMGs for Apple Silicon and Intel:

```sh
npx electron-builder --mac dmg --arm64 --x64 -c.mac.identity=- -c.mac.hardenedRuntime=false
```

Build the Windows EXE. Keep `--x64`, or building on an Apple Silicon Mac may target Windows on ARM:

```sh
npx electron-builder --win nsis --x64
```

The installers are written to `release/`.

> **Note: code signing**
>
> The installers are not signed with a paid developer certificate, so macOS and Windows warn when they are first opened:
>
> - **macOS:** open the app once, then go to **System Settings → Privacy & Security** and choose **Open Anyway**.
> - **Windows:** if SmartScreen shows “Windows protected your PC”, choose **More info**, then **Run anyway**.
>
> Removing these warnings requires an Apple Developer ID certificate with notarization, and a Windows code-signing certificate.
>
> Without a Developer ID certificate, a plain `npm run package` produces a macOS app with a broken signature, which macOS can report as “damaged”. The two `-c.mac...` settings in the DMG command above avoid this by signing ad hoc.

## Web app

The browser app is a separate Vite entry that reuses the React dashboard and styles without loading Electron. Start it with:

```sh
npm run web:dev
```

Create a Spotify app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and add the exact web callback URL (`http://127.0.0.1:5173/callback` for local development). For a deployed site, add `https://your-domain.example/callback` and configure the same URL as `VITE_SPOTIFY_REDIRECT_URI`.

URLs are set per Vite mode and selected automatically: `npm run web:dev` reads `.env.development`, while `npm run web:build` and `npm run web:preview` read `.env.production`. The base path is taken from the path of `VITE_APP_URL`. Both files are committed and hold public values only. Variables set in the shell or CI take precedence over them.

Copy `.env.example` to `.env.local` if you want to override the default with `VITE_SPOTIFY_CLIENT_ID`. The client ID is public OAuth configuration; never put a client secret in a `VITE_*` variable or in this app.

The web app uses Spotify Authorization Code with PKCE and performs token exchange and refresh directly in the browser without a client secret. Browser session tokens are kept in `sessionStorage` and cleared when the browser session ends or Spotify is disconnected. Unlike Electron's OS-keychain-backed storage, browser storage is accessible to scripts running on the app's origin; deploy only over HTTPS, protect the app against script injection, and do not use browser storage as a substitute for server-side secret storage.

### GitHub Pages

The GitHub repository is `camillebucatcat/pomoplay` and its default branch is `main`. The Pages build uses `/pomoplay/` as Vite's base path and includes a Pages-compatible route fallback for direct navigation, refreshes, and Spotify's `/callback`.

The workflow at `.github/workflows/deploy-pages.yml` builds and deploys `dist-web/` on pushes to `main` and on manual workflow dispatch. In GitHub, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. The first deployment requires that setting and a successful workflow run.

The published URL will be:

```text
https://camillebucatcat.github.io/pomoplay/
```

In the Spotify Developer Dashboard, add this exact redirect URI to the Spotify app:

```text
https://camillebucatcat.github.io/pomoplay/callback
```

The existing public default Spotify Client ID is used automatically. To override it for Pages, set the repository Actions variable `VITE_SPOTIFY_CLIENT_ID`; no Spotify client secret or other secret is needed in the web build. To check the Pages build locally, run `npm run web:build && npm run web:preview` and open the `/pomoplay/` URL it prints. Spotify sign-in does not work in that preview, because the redirect URI points at the deployed site.

### Static web build

Build and preview the web client with:

```sh
npm run web:build
npm run web:preview
```

The production files are written to `dist-web/`. The web app is fully static and needs no backend.

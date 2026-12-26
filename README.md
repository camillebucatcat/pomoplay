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

Copy `.env.example` to `.env.local` if you want to override the default with `VITE_SPOTIFY_CLIENT_ID`. The client ID is public OAuth configuration; never put a client secret in a `VITE_*` variable or in this app. The redirect URI defaults to `/callback` relative to the configured Vite base path when `VITE_SPOTIFY_REDIRECT_URI` is unset.

The web app uses Spotify Authorization Code with PKCE and performs token exchange and refresh directly in the browser without a client secret. Browser session tokens are kept in `sessionStorage` and cleared when the browser session ends or Spotify is disconnected. Unlike Electron's OS-keychain-backed storage, browser storage is accessible to scripts running on the app's origin; deploy only over HTTPS, protect the app against script injection, and do not use browser storage as a substitute for server-side secret storage.

### GitHub Pages

The GitHub repository is `camillebucatcat/pomoplay` and its default branch is `main`. The Pages build uses `/pomoplay/` as Vite's base path and includes a Pages-compatible route fallback for direct navigation, refreshes, and Spotify's `/callback`. The workflow disables backend-dependent push controls in this static deployment.

The workflow at `.github/workflows/deploy-pages.yml` builds and deploys `dist-web/` on pushes to `main` and on manual workflow dispatch. In GitHub, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. The first deployment requires that setting and a successful workflow run.

The published URL will be:

```text
https://camillebucatcat.github.io/pomoplay/
```

In the Spotify Developer Dashboard, add this exact redirect URI to the Spotify app:

```text
https://camillebucatcat.github.io/pomoplay/callback
```

The existing public default Spotify Client ID is used automatically. To override it for Pages, set the repository Actions variable `VITE_SPOTIFY_CLIENT_ID`; no Spotify client secret or other secret is needed in the web build. To test the Pages build locally, use `GITHUB_PAGES=true GITHUB_REPOSITORY=camillebucatcat/pomoplay VITE_SPOTIFY_REDIRECT_URI=https://camillebucatcat.github.io/pomoplay/callback VITE_WEB_PUSH_ENABLED=false npm run web:build`.

GitHub Pages only hosts static files. SSO login, subscription management, durable timer scheduling, and Web Push delivery require the separately hosted Node/PostgreSQL backend described below; they are intentionally unavailable in the Pages build.

### Web Push deployment

Background push requires the self-hosted Node API and PostgreSQL backend. A static-only deployment (including GitHub Pages and the current Vercel static configuration) cannot run the durable timer dispatcher; use a continuously running Node host with PostgreSQL and serve the web app and `/api` from the same origin. For the self-hosted API, deploy Pomora at the origin root. Use HTTPS in production. Push delivery may be delayed or suppressed when a device is offline, in power-saving mode, or the browser has been force-quit.

Copy `.env.example` to `.env` for the backend and configure:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. Use a private database and TLS where available. |
| `WEB_ORIGIN` | Exact public web origin, e.g. `https://pomora.example` (no trailing slash). |
| `OIDC_ISSUER_URL` | OIDC issuer URL from your identity provider. |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | Server-side OIDC client credentials; never use `VITE_` names for these. |
| `OIDC_REDIRECT_URI` | Register this exact URL at the provider; defaults to `${WEB_ORIGIN}/api/auth/callback`. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Web Push VAPID key pair. The private key stays on the backend. |
| `VAPID_SUBJECT` | Contact URI, typically `mailto:admin@your-domain.example`. |
| `PUSH_SUBSCRIPTION_ENCRYPTION_KEY` | Base64-encoded 32-byte key used for AES-256-GCM encryption of stored subscription credentials. |
| `PORT` | Backend listen port; defaults to `3000`. |
| `TRUST_PROXY` | Optional comma-separated trusted proxy addresses when running behind a reverse proxy. |

Generate fresh VAPID keys and the subscription-encryption key; keep all private values in the server's secret manager:

```sh
npx web-push generate-vapid-keys
openssl rand -base64 32
```

Back up the subscription-encryption key securely; rotating it requires re-encrypting existing stored subscriptions before replacing the key.

In the OIDC provider, register the redirect URI exactly as configured above. For local development, set `WEB_ORIGIN=http://127.0.0.1:5173` and use `http://127.0.0.1:5173/api/auth/callback`. The backend reads `.env`; Vite can continue to read `.env.local` for public `VITE_*` settings.

Run local development with PostgreSQL and configured server variables in one terminal:

```sh
npm run api:dev
```

Then start the web app in a second terminal:

```sh
npm run web:dev
```

Build both the web app and API with:

```sh
npm run web:push:build
```

This writes the static client to `dist-web/` and the API to `dist-server/`. In production, set `NODE_ENV=production`, `WEB_ORIGIN` to the HTTPS origin, and start `npm run start` from the deployment directory containing both build outputs. Keep the process running so the database-backed dispatcher can deliver due notifications. Use an OIDC provider, private PostgreSQL instance, HTTPS reverse proxy, and secret storage appropriate for your deployment; never put OIDC, VAPID-private, or subscription-encryption secrets in frontend variables.

### Static web build

Build and preview the web client without the push backend with:

```sh
npm run web:build
npm run web:preview
```

The production files are written to `dist-web/`. This is useful for previewing the client or deploying the non-push web app; it does not provide background push delivery by itself.

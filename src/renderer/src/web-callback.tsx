import { useEffect, useRef, useState } from 'react'
import brandLogo from './assets/pomoplay-logo.png'
import { completeSpotifyAuthorization } from './web-api'

type CallbackState =
  | { kind: 'connecting'; message: string }
  | { kind: 'success'; message: string }
  | { kind: 'error'; message: string }

const appBaseUrl = new URL(import.meta.env.BASE_URL, window.location.origin)
const appHomePath = appBaseUrl.pathname
const callbackPath = new URL('callback', appBaseUrl).pathname

export function SpotifyCallback(): React.JSX.Element {
  const [state, setState] = useState<CallbackState>({
    kind: 'connecting',
    message: 'Please wait while PomoPlay completes the secure sign-in.',
  })
  const handled = useRef(false)

  useEffect(() => {
    if (handled.current) return
    handled.current = true
    const callbackUrl = window.location.href
    window.history.replaceState(null, '', callbackPath)
    void completeSpotifyAuthorization(callbackUrl)
      .then(() => {
        setState({
          kind: 'success',
          message: 'Your Spotify account is ready. Returning to PomoPlay…',
        })
        window.setTimeout(() => window.location.replace(appHomePath), 1800)
      })
      .catch((cause: unknown) => {
        setState({
          kind: 'error',
          message: cause instanceof Error
            ? cause.message
            : 'Spotify could not complete sign-in. Return to PomoPlay and try again.',
        })
      })
  }, [])

  return (
    <main className="callback-shell">
      <section className="callback-card panel" aria-live="polite">
        <a className="brand" aria-label="PomoPlay home" href={appHomePath}>
          <img className="brand-mark" src={brandLogo} alt="" />
          <span className="brand-name">pomo<span>play</span></span>
        </a>
        <div className={`callback-status callback-status-${state.kind}`} aria-hidden="true">
          {state.kind === 'connecting' ? (
            <span className="spinner" />
          ) : state.kind === 'success' ? (
            <span>✓</span>
          ) : (
            <span>!</span>
          )}
        </div>
        <h1>
          {state.kind === 'connecting'
            ? 'Connecting to Spotify...'
            : state.kind === 'success'
              ? 'Spotify connected successfully!'
              : 'Spotify sign-in wasn’t completed'}
        </h1>
        <p>{state.message}</p>
        {state.kind === 'error' && (
          <a className="callback-return-button" href={appHomePath}>Return to PomoPlay</a>
        )}
      </section>
    </main>
  )
}

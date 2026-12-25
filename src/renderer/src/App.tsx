import { useEffect, useMemo, useState } from 'react'
import {
  AlarmClock,
  Check,
  ChevronRight,
  CircleHelp,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react'
import type {
  SpotifyConnection,
  SpotifyProfile,
  SpotifyTrack,
} from '../../shared/types'

type SessionMode = 'focus' | 'short' | 'long'

const SESSION_MINUTES: Record<SessionMode, number> = {
  focus: 25,
  short: 5,
  long: 15,
}

const MODE_LABELS: Record<SessionMode, string> = {
  focus: 'Focus',
  short: 'Short break',
  long: 'Long break',
}

function App(): React.JSX.Element {
  const [mode, setMode] = useState<SessionMode>('focus')
  const [secondsLeft, setSecondsLeft] = useState(SESSION_MINUTES.focus * 60)
  const [isRunning, setIsRunning] = useState(false)
  const [completedSessions, setCompletedSessions] = useState(0)
  const [connection, setConnection] = useState<SpotifyConnection | null>(null)
  const [clientId, setClientId] = useState('')
  const [track, setTrack] = useState<SpotifyTrack | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showSettings, setShowSettings] = useState(false)

  useEffect(() => {
    void window.spotify.getConnection()
      .then((status) => {
        setConnection(status)
        if (status.clientId) setClientId(status.clientId)
      })
      .catch((cause: Error) => setError(cause.message))
  }, [])

  useEffect(() => {
    if (!connection?.connected) {
      setTrack(null)
      return
    }
    let active = true
    const updateTrack = async () => {
      try {
        const current = await window.spotify.getCurrentTrack()
        if (active) {
          setTrack(current)
          setError('')
        }
      } catch (cause) {
        if (active) setError((cause as Error).message)
      }
    }
    void updateTrack()
    const interval = window.setInterval(() => void updateTrack(), 6000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [connection?.connected])

  useEffect(() => {
    if (!isRunning) return
    const timer = window.setInterval(() => {
      setSecondsLeft((remaining) => Math.max(0, remaining - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [isRunning, mode])

  useEffect(() => {
    if (!isRunning || secondsLeft !== 0) return
    setIsRunning(false)
    if (mode === 'focus') setCompletedSessions((count) => count + 1)
  }, [isRunning, mode, secondsLeft])

  const totalSeconds = SESSION_MINUTES[mode] * 60
  const progress = 1 - secondsLeft / totalSeconds
  const timeLabel = useMemo(() => {
    const minutes = Math.floor(secondsLeft / 60).toString().padStart(2, '0')
    const seconds = (secondsLeft % 60).toString().padStart(2, '0')
    return `${minutes}:${seconds}`
  }, [secondsLeft])

  const changeMode = (nextMode: SessionMode) => {
    setMode(nextMode)
    setSecondsLeft(SESSION_MINUTES[nextMode] * 60)
    setIsRunning(false)
  }

  const connectSpotify = async () => {
    setBusy(true)
    setError('')
    try {
      const profile: SpotifyProfile = await window.spotify.connect()
      setConnection({ connected: true, configured: true, profile })
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const saveClientId = async () => {
    setBusy(true)
    setError('')
    try {
      await window.spotify.setClientId(clientId)
      setConnection((current) => ({
        connected: current?.connected ?? false,
        configured: true,
        clientId: clientId.trim(),
        ...(current?.profile ? { profile: current.profile } : {}),
      }))
      setShowSettings(false)
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const runPlayback = async (action: () => Promise<void>) => {
    try {
      setError('')
      await action()
      const current = await window.spotify.getCurrentTrack()
      setTrack(current)
    } catch (cause) {
      setError((cause as Error).message)
    }
  }

  const disconnectSpotify = async () => {
    setBusy(true)
    try {
      await window.spotify.disconnect()
      setConnection({ connected: false, configured: connection?.configured ?? false })
      setTrack(null)
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const ringRadius = 108
  const ringCircumference = 2 * Math.PI * ringRadius

  return (
    <main className="app-shell min-h-screen px-5 py-5 sm:px-8 sm:py-7">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <a className="brand" href="#" aria-label="PomoPlay home">
          <span className="brand-mark"><AlarmClock size={18} strokeWidth={2.2} /></span>
          <span className="brand-name">pomo<span>play</span></span>
        </a>
        <div className="header-actions">
          <span className="today-label"><Sparkles size={14} /> A little more present</span>
          <button
            className="icon-button settings-trigger"
            aria-label="Spotify settings"
            onClick={() => setShowSettings((show) => !show)}
          >
            <SlidersHorizontal size={17} />
          </button>
        </div>
      </header>

      <section className="workspace mx-auto grid w-full max-w-5xl gap-5 lg:grid-cols-[1.13fr_0.87fr]">
        <section className="timer-card panel">
          <div className="timer-card-top">
            <div className="eyebrow"><span className="status-dot" /> YOUR LITTLE FOCUS SPACE</div>
          </div>

          <div className="mode-tabs" role="tablist" aria-label="Pomodoro mode">
            {(['focus', 'short', 'long'] as const).map((item) => (
              <button
                key={item}
                role="tab"
                aria-selected={mode === item}
                className={`mode-tab ${mode === item ? 'active' : ''}`}
                onClick={() => changeMode(item)}
              >
                {MODE_LABELS[item]}
              </button>
            ))}
          </div>

          <div className="timer-face" aria-label={`${timeLabel} remaining`}>
            <svg className="timer-ring" viewBox="0 0 240 240" aria-hidden="true">
              <circle className="ring-track" cx="120" cy="120" r={ringRadius} />
              <circle
                className="ring-progress"
                cx="120"
                cy="120"
                r={ringRadius}
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringCircumference * (1 - progress)}
              />
            </svg>
            <div className="timer-readout">
              <span className="timer-time">{timeLabel}</span>
              <span className="timer-caption">{isRunning ? 'you’re in the zone' : 'take it one thing at a time'}</span>
            </div>
            <span className="timer-orbit orbit-one" />
            <span className="timer-orbit orbit-two" />
          </div>

          <div className="timer-controls">
            <button
              className="round-control secondary-control"
              onClick={() => setSecondsLeft(SESSION_MINUTES[mode] * 60)}
              aria-label="Reset timer"
            >
              <RotateCcw size={17} />
            </button>
            <button
              className="start-button"
              onClick={() => {
                if (secondsLeft === 0) setSecondsLeft(totalSeconds)
                setIsRunning((running) => !running)
              }}
            >
              {isRunning ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
              <span>{isRunning ? 'Pause' : secondsLeft === 0 ? 'Start again' : 'Start focus'}</span>
            </button>
            <button
              className="round-control secondary-control"
              onClick={() => changeMode(mode === 'focus' ? 'short' : 'focus')}
              aria-label="Skip to next session"
            >
              <ChevronRight size={19} />
            </button>
          </div>

          <div className="session-footer">
            <span className="session-message"><span className="tiny-sun">✳</span> Small steps count.</span>
            <div className="session-count" aria-label={`${completedSessions} sessions completed`}>
              {Array.from({ length: 4 }, (_, index) => (
                <span key={index} className={`session-seed ${index < completedSessions % 5 ? 'done' : ''}`} />
              ))}
              <span className="session-count-label">{completedSessions} today</span>
            </div>
          </div>
        </section>

        <aside className="side-column">
          <section className="welcome-card panel">
            <div className="welcome-copy">
              <span className="welcome-kicker">A gentle reminder</span>
              <h1>Make room<br />for <em>one thing.</em></h1>
              <p>Good things grow when you give them your full attention.</p>
            </div>
            <div className="plant-art" aria-hidden="true">
              <div className="plant-leaf leaf-a" /><div className="plant-leaf leaf-b" />
              <div className="plant-leaf leaf-c" /><div className="plant-leaf leaf-d" />
              <div className="plant-stem" /><div className="plant-pot" />
            </div>
            <span className="decor-sparkle sparkle-a">✳</span>
            <span className="decor-sparkle sparkle-b">·</span>
          </section>

          <section className="music-card panel">
            <div className="music-heading">
              <div className="music-title">
                <span className="spotify-icon"><Headphones size={17} /></span>
                <div>
                  <h2>Focus soundtrack</h2>
                  <p>{connection?.connected ? `Connected as ${connection.profile?.displayName ?? 'Spotify'}` : 'A little music, if you like'}</p>
                </div>
              </div>
              {connection?.connected && (
                <button className="text-button disconnect-link" onClick={() => void disconnectSpotify()}>
                  Disconnect
                </button>
              )}
            </div>

            {connection?.connected ? (
              <div className="track-area">
                <div className="track-card">
                  {track?.artworkUrl ? (
                    <img className="album-art" src={track.artworkUrl} alt={`${track.album} album cover`} />
                  ) : (
                    <div className="album-placeholder"><Volume2 size={20} /></div>
                  )}
                  <div className="track-copy">
                    <span className="track-name">{track?.name ?? 'Nothing playing right now'}</span>
                    <span className="track-artist">{track ? `${track.artists.join(', ')} · ${track.album}` : 'Choose something soothing on Spotify'}</span>
                  </div>
                  <button
                    className="play-track-button"
                    aria-label={track?.isPlaying ? 'Pause Spotify' : 'Play Spotify'}
                    onClick={() => void runPlayback(track?.isPlaying ? window.spotify.pause : window.spotify.play)}
                  >
                    {track?.isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                  </button>
                </div>
                <div className="playback-row">
                  <button className="playback-button" aria-label="Previous track" onClick={() => void runPlayback(window.spotify.previous)}><SkipBack size={16} fill="currentColor" /></button>
                  <span className="playback-hint">Playing from your Spotify device</span>
                  <button className="playback-button" aria-label="Next track" onClick={() => void runPlayback(window.spotify.next)}><SkipForward size={16} fill="currentColor" /></button>
                </div>
              </div>
            ) : (
              <div className="connect-content">
                <p>Bring your own soundtrack. Your music keeps playing while you focus.</p>
                {connection?.configured ? (
                  <button className="connect-button" disabled={busy} onClick={() => void connectSpotify()}>
                    {busy ? <span className="spinner" /> : <span className="spotify-glyph">◉</span>}
                    {busy ? 'Waiting for Spotify…' : 'Connect Spotify'}
                  </button>
                ) : (
                  <button className="connect-button" onClick={() => setShowSettings(true)}>
                    <span className="spotify-glyph">◉</span> Set up Spotify
                  </button>
                )}
              </div>
            )}
            {busy && connection?.configured && !connection?.connected && (
              <button className="cancel-auth" onClick={() => void window.spotify.cancelConnect()}>
                <X size={13} /> Cancel sign in
              </button>
            )}
          </section>

          <div className="tip-card">
            <span className="tip-icon"><CircleHelp size={15} /></span>
            <p><strong>A small tip</strong> — Focus for 25 minutes, then give yourself a proper little break.</p>
          </div>
        </aside>
      </section>

      <footer className="page-footer mx-auto w-full max-w-5xl">
        <span>Made for slower, more thoughtful days.</span>
        <span className="footer-flower">✳</span>
      </footer>

      {error && (
        <div className="error-toast" role="alert">
          <span>{error}</span>
          <button aria-label="Dismiss error" onClick={() => setError('')}><X size={15} /></button>
        </div>
      )}

      {showSettings && (
        <div className="modal-backdrop" onClick={() => setShowSettings(false)}>
          <section
            className="settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button className="modal-close icon-button" aria-label="Close settings" onClick={() => setShowSettings(false)}><X size={17} /></button>
            <span className="settings-icon"><SlidersHorizontal size={18} /></span>
            <h2 id="settings-title">Your Spotify setup</h2>
            <p>Create a Spotify app in the Developer Dashboard, then paste its client ID here. Your ID is stored locally on this device.</p>
            <label htmlFor="client-id">Spotify client ID</label>
            <input
              id="client-id"
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              placeholder="Paste your client ID"
              autoComplete="off"
              spellCheck={false}
            />
            <div className="redirect-note">
              <span className="redirect-check"><Check size={12} /></span>
              <p>Set your app’s redirect URI to <code>http://127.0.0.1:8888/callback</code> in Spotify’s dashboard.</p>
            </div>
            <button className="save-settings-button" disabled={busy || !clientId.trim()} onClick={() => void saveClientId()}>
              {busy ? 'Saving…' : 'Save client ID'}
            </button>
            <a className="dashboard-link" href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">
              Open Spotify Developer Dashboard <ChevronRight size={14} />
            </a>
          </section>
        </div>
      )}
    </main>
  )
}

export default App

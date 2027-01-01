import {
  useEffect,
  useMemo,
  useRef,
  useState,
  memo,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from 'react'
import {
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  ChevronRight,
  CircleHelp,
  FolderPlus,
  GripVertical,
  Headphones,
  ListTodo,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  Pencil,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'
import { ConfirmDialog, type Confirmation } from './confirm-dialog'
import brandLogo from './assets/pomoplay-logo.png'
import { AlarmSoundService } from './alarm-sound-service'
import { SpotifyDevicePicker } from './spotify-device-picker'
import {
  canOpenSpotifyApp,
  errorMessage,
  SPOTIFY_PHASE_LABELS,
  SpotifyConnectCancelled,
  startSpotifyPlayback,
  type SpotifyConnectPhase,
} from './spotify-connect'
import {
  DEFAULT_ALARM_SETTINGS,
  DEFAULT_TIMER_SETTINGS,
  FEATURED_SPOTIFY_PLAYLISTS,
  type AlarmSettings,
  type AlarmSound,
  type SpotifyPlaylist,
  type TimerSettings,
} from '../../shared/types'
import { reorderProjects, reorderTasks } from '../../shared/work-order'
import { useDragReorder } from './use-drag-reorder'
import { useFullscreen } from './use-fullscreen'
import { useSpaceShortcut } from './use-space-shortcut'
import type {
  PomodoroProject,
  PomodoroTask,
  PomodoroTaskInput,
  SpotifyConnection,
  SpotifyDevice,
  SpotifyProfile,
  SpotifyTrack,
  WorkItemsSnapshot,
} from '../../shared/types'

type SessionMode = 'focus' | 'short' | 'long'

type TimerSettingsForm = Record<keyof TimerSettings, string>

const SESSION_CYCLE_MARKERS = 4
const SPOTIFY_WEB_URL = 'https://open.spotify.com'
// Devices are refreshed less often than the track to limit API requests.
const DEVICE_REFRESH_TICKS = 5
const SETTINGS_FEEDBACK_TIMEOUT_MS = 20_000
const PLAYING_STATUS_TIMEOUT_MS = 4_000
const ALARM_SOUND_OPTIONS: { value: AlarmSound; label: string }[] = [
  { value: 'gentle-bell', label: 'Gentle Bell' },
  { value: 'soft-chime', label: 'Soft Chime' },
  { value: 'digital-beep', label: 'Digital Beep' },
  { value: 'morning-alarm', label: 'Morning Alarm' },
  { value: 'soft-notification', label: 'Soft Notification' },
]

type WelcomeArtworkKind =
  | 'sprout'
  | 'pathway'
  | 'sunrise'
  | 'moon'
  | 'leaf'
  | 'seed'
  | 'waves'
  | 'sun'
  | 'flower'
  | 'book'

interface WelcomeMessage {
  id: string
  kicker: string
  firstLine: string
  secondLine: string
  emphasis: string
  body: string
  artwork: WelcomeArtworkKind
}

const DEFAULT_WELCOME_MESSAGE: WelcomeMessage = {
  id: 'make-room',
  kicker: 'A gentle reminder',
  firstLine: 'Make room',
  secondLine: 'for',
  emphasis: 'one thing.',
  body: 'Good things grow when you give them your full attention.',
  artwork: 'sprout',
}

const WELCOME_MESSAGES: readonly WelcomeMessage[] = [
  DEFAULT_WELCOME_MESSAGE,
  {
    id: 'one-step',
    kicker: 'Hello there',
    firstLine: 'One step',
    secondLine: 'at a',
    emphasis: 'time.',
    body: 'Small, steady progress is still progress.',
    artwork: 'pathway',
  },
  {
    id: 'begin-again',
    kicker: 'A little encouragement',
    firstLine: 'You can',
    secondLine: 'begin',
    emphasis: 'again.',
    body: 'Every moment is a fresh place to start.',
    artwork: 'sunrise',
  },
  {
    id: 'rest-is-work',
    kicker: 'Take a breath',
    firstLine: 'Rest is',
    secondLine: 'part of',
    emphasis: 'the work.',
    body: 'A pause can be the kindest way forward.',
    artwork: 'moon',
  },
  {
    id: 'your-own-pace',
    kicker: 'Welcome back',
    firstLine: 'Keep going',
    secondLine: 'at your',
    emphasis: 'own pace.',
    body: 'You do not need to rush to make meaningful progress.',
    artwork: 'leaf',
  },
  {
    id: 'small-step',
    kicker: 'A note for today',
    firstLine: 'The next',
    secondLine: 'small step',
    emphasis: 'is enough.',
    body: 'You can move forward one gentle step at a time.',
    artwork: 'seed',
  },
  {
    id: 'slow-down',
    kicker: 'A quiet thought',
    firstLine: 'Give your',
    secondLine: 'mind some',
    emphasis: 'space.',
    body: 'Clarity often arrives when you slow down.',
    artwork: 'waves',
  },
  {
    id: 'this-moment',
    kicker: 'You are here',
    firstLine: 'Breathe in',
    secondLine: 'and',
    emphasis: 'begin.',
    body: 'There is no perfect time to start—only this one.',
    artwork: 'sun',
  },
  {
    id: 'practice',
    kicker: 'A small reminder',
    firstLine: 'Your focus',
    secondLine: 'is a',
    emphasis: 'practice.',
    body: 'Return to what matters, one moment at a time.',
    artwork: 'flower',
  },
  {
    id: 'meaningful',
    kicker: 'Make a little space',
    firstLine: 'Let calm',
    secondLine: 'lead the',
    emphasis: 'way.',
    body: 'Meaningful work can begin with a softer pace.',
    artwork: 'book',
  },
]

const WELCOME_ARTWORKS: Record<WelcomeArtworkKind, React.JSX.Element> = {
  sprout: (
    <g>
      <path d="M69 145V76" fill="none" stroke="#879779" strokeLinecap="round" strokeWidth="3" />
      <path d="M69 108C44 103 37 84 42 67C60 68 71 83 69 108Z" fill="#9fac8b" />
      <path d="M70 86C70 62 88 49 106 51C105 71 93 85 70 86Z" fill="#bac4aa" />
      <path d="M51 138H88L83 170H57Z" fill="#d3bda1" />
      <path d="M50 139H89" fill="none" stroke="#c5aa8c" strokeLinecap="round" strokeWidth="4" />
    </g>
  ),
  pathway: (
    <g>
      <path d="M10 153C35 133 52 145 70 126C91 103 99 118 131 89" fill="none" stroke="#a4b092" strokeLinecap="round" strokeWidth="5" />
      <path d="M11 166C37 148 54 159 74 141C97 121 111 135 137 110V185H11Z" fill="#d9e2d0" />
      <ellipse cx="36" cy="145" rx="8" ry="4" fill="#c5b697" />
      <ellipse cx="66" cy="130" rx="7" ry="4" fill="#c5b697" />
      <ellipse cx="93" cy="112" rx="6" ry="3.5" fill="#c5b697" />
      <circle cx="111" cy="71" r="18" fill="#eadfbd" />
    </g>
  ),
  sunrise: (
    <g>
      <circle cx="78" cy="92" r="31" fill="#e6c995" />
      <path d="M31 113C46 101 58 105 73 113C88 121 102 120 119 107" fill="none" stroke="#c4a982" strokeLinecap="round" strokeWidth="3" />
      <path d="M14 134C36 119 53 124 74 134C96 145 113 137 132 126V185H14Z" fill="#c7d0b8" />
      <path d="M20 154C44 143 63 148 83 157C103 166 118 160 133 153" fill="none" stroke="#a6b293" strokeLinecap="round" strokeWidth="3" />
      <circle cx="108" cy="54" r="3" fill="#b5a77f" />
      <circle cx="39" cy="75" r="2.5" fill="#b5a77f" />
    </g>
  ),
  moon: (
    <g>
      <path d="M91 43C65 45 51 69 58 92C65 115 92 123 111 108C92 111 76 99 74 81C72 65 79 51 91 43Z" fill="#c4b891" />
      <path d="M27 144C44 135 55 140 69 145C86 151 101 147 117 139V185H27Z" fill="#d9e3d2" />
      <path d="M37 156C57 151 69 159 84 163C98 166 108 163 119 158" fill="none" stroke="#acb99d" strokeLinecap="round" strokeWidth="3" />
      <path d="M109 63L112 70L119 73L112 76L109 83L106 76L99 73L106 70Z" fill="#b8a982" />
      <circle cx="43" cy="91" r="3" fill="#c8b98f" />
      <circle cx="112" cy="112" r="2.5" fill="#c8b98f" />
    </g>
  ),
  leaf: (
    <g>
      <path d="M34 145C46 107 67 75 106 56" fill="none" stroke="#8c9b79" strokeLinecap="round" strokeWidth="3" />
      <path d="M41 130C17 109 21 86 37 72C57 88 60 110 41 130Z" fill="#b9c5a8" />
      <path d="M57 104C51 75 69 57 92 56C98 79 84 99 57 104Z" fill="#93a682" />
      <path d="M70 86C76 61 97 51 117 59C114 79 98 91 70 86Z" fill="#c8d0b7" />
      <path d="M48 122C58 102 75 84 100 68" fill="none" stroke="#718566" strokeLinecap="round" strokeWidth="1.5" />
      <path d="M39 127L36 94M57 99L76 68M73 84L104 64" fill="none" stroke="#879779" strokeWidth="1.4" />
    </g>
  ),
  seed: (
    <g>
      <path d="M27 144C47 137 64 141 79 147C96 154 111 147 127 140" fill="none" stroke="#a1ad8f" strokeLinecap="round" strokeWidth="4" />
      <path d="M73 145V105" fill="none" stroke="#879779" strokeLinecap="round" strokeWidth="3" />
      <path d="M72 119C51 118 45 104 48 91C63 91 73 101 72 119Z" fill="#a8b596" />
      <path d="M73 107C73 90 85 79 100 81C100 96 90 106 73 107Z" fill="#c0c9b2" />
      <ellipse cx="77" cy="161" rx="12" ry="8" fill="#d4c19f" />
      <path d="M78 157C81 161 82 165 79 168" fill="none" stroke="#b89d7d" strokeLinecap="round" strokeWidth="1.5" />
      <circle cx="38" cy="121" r="3" fill="#c9b892" />
      <circle cx="112" cy="122" r="4" fill="#c9b892" />
    </g>
  ),
  waves: (
    <g>
      <circle cx="96" cy="67" r="20" fill="#e8d5aa" />
      <path d="M14 117C31 104 48 104 64 117C80 130 97 130 114 117C123 110 131 109 138 113" fill="none" stroke="#98b8b7" strokeLinecap="round" strokeWidth="5" />
      <path d="M9 139C27 126 44 126 61 139C78 152 96 152 113 139C123 131 132 131 140 135" fill="none" stroke="#b4ccca" strokeLinecap="round" strokeWidth="5" />
      <path d="M15 161C32 149 48 149 64 161C81 174 98 174 115 161C124 154 132 154 139 157" fill="none" stroke="#d1dfd8" strokeLinecap="round" strokeWidth="5" />
      <path d="M32 75C45 66 55 60 67 54" fill="none" stroke="#8d9d7c" strokeLinecap="round" strokeWidth="2" />
      <path d="M46 68C35 54 38 42 49 34C60 44 60 58 46 68Z" fill="#b8c5a8" />
    </g>
  ),
  sun: (
    <g>
      <circle cx="83" cy="90" r="29" fill="#e7ca91" />
      <g fill="none" stroke="#c4ac7c" strokeLinecap="round" strokeWidth="3">
        <path d="M83 43V33M83 147V137M36 90H26M140 90H130M50 57L43 50M123 130L116 123M116 57L123 50M43 130L50 123" />
      </g>
      <path d="M12 158C34 137 55 139 75 151C97 164 118 158 139 140V185H12Z" fill="#c9d3bd" />
      <path d="M37 165C52 155 62 156 75 163" fill="none" stroke="#a7b596" strokeLinecap="round" strokeWidth="3" />
    </g>
  ),
  flower: (
    <g>
      <path d="M74 110V164M74 140C61 127 50 129 45 140C57 148 66 148 74 140ZM74 151C87 137 98 139 103 150C91 158 82 159 74 151Z" fill="none" stroke="#879779" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
      <g fill="#c7b790">
        <ellipse cx="74" cy="70" rx="11" ry="20" />
        <ellipse cx="74" cy="70" rx="11" ry="20" transform="rotate(60 74 70)" />
        <ellipse cx="74" cy="70" rx="11" ry="20" transform="rotate(120 74 70)" />
      </g>
      <circle cx="74" cy="70" r="10" fill="#e1c982" />
      <path d="M55 164H93L87 181H61Z" fill="#d7c4a7" />
    </g>
  ),
  book: (
    <g>
      <path d="M71 94C56 81 37 79 20 84V146C39 141 56 144 71 157C86 144 103 141 122 146V84C105 79 86 81 71 94Z" fill="#eee6d4" stroke="#b6aa8e" strokeLinejoin="round" strokeWidth="3" />
      <path d="M71 95V156M30 98C43 95 54 98 63 104M30 113C43 110 54 113 63 119M81 104C90 98 101 95 113 98M81 119C91 113 102 110 113 113" fill="none" stroke="#c4b99e" strokeLinecap="round" strokeWidth="2" />
      <path d="M71 94C72 77 82 61 98 53" fill="none" stroke="#899779" strokeLinecap="round" strokeWidth="2.5" />
      <path d="M79 77C74 64 80 54 91 50C98 61 94 73 79 77ZM88 64C91 51 102 46 113 50C112 62 102 69 88 64Z" fill="#aab797" />
      <circle cx="101" cy="35" r="3" fill="#c8b991" />
    </g>
  ),
}

function WelcomeIllustration({ kind }: { kind: WelcomeArtworkKind }): React.JSX.Element {
  return (
    <svg
      className={`welcome-artwork welcome-artwork-${kind}`}
      viewBox="0 0 140 175"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {WELCOME_ARTWORKS[kind] ?? WELCOME_ARTWORKS.sprout}
    </svg>
  )
}

const MODE_LABELS: Record<SessionMode, string> = {
  focus: 'Focus',
  short: 'Short break',
  long: 'Long break',
}

const TIMER_SETTING_FIELDS: {
  key: keyof TimerSettings
  label: string
  suffix: string
}[] = [
  { key: 'focusMinutes', label: 'Pomodoro', suffix: 'minutes' },
  { key: 'shortBreakMinutes', label: 'Short Break', suffix: 'minutes' },
  { key: 'longBreakMinutes', label: 'Long Break', suffix: 'minutes' },
  { key: 'longBreakInterval', label: 'Long Break Interval', suffix: 'sessions' },
]

function getSessionDurationSeconds(mode: SessionMode, settings: TimerSettings): number {
  const minutes = {
    focus: settings.focusMinutes,
    short: settings.shortBreakMinutes,
    long: settings.longBreakMinutes,
  }[mode]
  return minutes * 60
}

function selectWelcomeMessage(current?: WelcomeMessage): WelcomeMessage {
  const candidates = current
    ? WELCOME_MESSAGES.filter((message) => message.id !== current.id)
    : WELCOME_MESSAGES
  const index = Math.floor(Math.random() * candidates.length)
  return candidates[index] ?? DEFAULT_WELCOME_MESSAGE
}

const WelcomeCard = memo(function WelcomeCard(): React.JSX.Element {
  const [message, setMessage] = useState(() => selectWelcomeMessage())

  useEffect(() => {
    const interval = window.setInterval(
      () => setMessage((current) => selectWelcomeMessage(current)),
      60 * 60_000,
    )
    return () => window.clearInterval(interval)
  }, [])

  return (
    <section className="welcome-card panel">
      <div className="welcome-copy welcome-message" key={`${message.id}-copy`}>
        <span className="welcome-kicker">{message.kicker}</span>
        <h1>
          {message.firstLine} {message.secondLine} <em>{message.emphasis}</em>
        </h1>
        <p>{message.body}</p>
      </div>
      <WelcomeIllustration key={`${message.id}-artwork`} kind={message.artwork} />
      <span className="decor-sparkle sparkle-a">✳</span>
      <span className="decor-sparkle sparkle-b">·</span>
    </section>
  )
})

function useAutoClearMessage(
  message: string,
  setMessage: Dispatch<SetStateAction<string>>,
): void {
  useEffect(() => {
    if (!message) return
    const timeout = window.setTimeout(
      () => setMessage(''),
      SETTINGS_FEEDBACK_TIMEOUT_MS,
    )
    return () => window.clearTimeout(timeout)
  }, [message, setMessage])
}

function createTimerSettingsForm(settings: TimerSettings): TimerSettingsForm {
  return {
    focusMinutes: String(settings.focusMinutes),
    shortBreakMinutes: String(settings.shortBreakMinutes),
    longBreakMinutes: String(settings.longBreakMinutes),
    longBreakInterval: String(settings.longBreakInterval),
  }
}

function parseTimerSettingsForm(form: TimerSettingsForm): TimerSettings | null {
  const settings = {
    focusMinutes: Number(form.focusMinutes),
    shortBreakMinutes: Number(form.shortBreakMinutes),
    longBreakMinutes: Number(form.longBreakMinutes),
    longBreakInterval: Number(form.longBreakInterval),
  }
  const maxSafeMinutes = Math.floor(Number.MAX_SAFE_INTEGER / 60)
  if (
    !Number.isSafeInteger(settings.focusMinutes) ||
    settings.focusMinutes < 1 ||
    settings.focusMinutes > maxSafeMinutes ||
    !Number.isSafeInteger(settings.shortBreakMinutes) ||
    settings.shortBreakMinutes < 1 ||
    settings.shortBreakMinutes > maxSafeMinutes ||
    !Number.isSafeInteger(settings.longBreakMinutes) ||
    settings.longBreakMinutes < 1 ||
    settings.longBreakMinutes > maxSafeMinutes ||
    !Number.isSafeInteger(settings.longBreakInterval) ||
    settings.longBreakInterval < 1
  ) {
    return null
  }
  return settings
}

function App(): React.JSX.Element {
  const [mode, setMode] = useState<SessionMode>('focus')
  const [timerSettings, setTimerSettings] = useState<TimerSettings>(DEFAULT_TIMER_SETTINGS)
  const [timerSettingsReady, setTimerSettingsReady] = useState(false)
  const [alarmSettings, setAlarmSettings] = useState<AlarmSettings>(DEFAULT_ALARM_SETTINGS)
  const [alarmSettingsReady, setAlarmSettingsReady] = useState(false)
  const [alarmSettingsDraft, setAlarmSettingsDraft] =
    useState<AlarmSettings>(DEFAULT_ALARM_SETTINGS)
  const [savingAlarmSettings, setSavingAlarmSettings] = useState(false)
  const [alarmSettingsMessage, setAlarmSettingsMessage] = useState('')
  const [alarmSettingsError, setAlarmSettingsError] = useState('')
  const [isPreviewingAlarm, setIsPreviewingAlarm] = useState(false)
  const [sessionDurationSeconds, setSessionDurationSeconds] = useState(
    DEFAULT_TIMER_SETTINGS.focusMinutes * 60,
  )
  const [secondsLeft, setSecondsLeft] = useState(
    DEFAULT_TIMER_SETTINGS.focusMinutes * 60,
  )
  const [isRunning, setIsRunning] = useState(false)
  const { isFullscreen, toggleFullscreen } = useFullscreen()
  const startButtonRef = useRef<HTMLButtonElement>(null)
  useSpaceShortcut(startButtonRef)
  const [completedSessions, setCompletedSessions] = useState(0)
  const [workItemsData, setWorkItemsData] = useState<WorkItemsSnapshot>({
    projects: [],
    tasks: [],
  })
  const [workItemsLoading, setWorkItemsLoading] = useState(true)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)
  const completionHandled = useRef(false)
  const [connection, setConnection] = useState<SpotifyConnection | null>(null)
  const [track, setTrack] = useState<SpotifyTrack | null>(null)
  const [playlistSource, setPlaylistSource] = useState<'mine' | 'featured'>('featured')
  const [myPlaylists, setMyPlaylists] = useState<SpotifyPlaylist[]>([])
  const [myPlaylistsLoaded, setMyPlaylistsLoaded] = useState(false)
  const [playlistsLoading, setPlaylistsLoading] = useState(false)
  const [playlistsError, setPlaylistsError] = useState('')
  const [playlistLoadAttempt, setPlaylistLoadAttempt] = useState(0)
  const [playlistSearch, setPlaylistSearch] = useState('')
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null)
  const [playingPlaylistId, setPlayingPlaylistId] = useState<string | null>(null)
  const [volumePercent, setVolumePercent] = useState<number | null>(null)
  // null until the first successful load, so the fallback does not flash.
  const [devices, setDevices] = useState<SpotifyDevice[] | null>(null)
  const [connectPhase, setConnectPhase] = useState<SpotifyConnectPhase | null>(null)
  const [connectError, setConnectError] = useState('')
  const connectRunRef = useRef<object | null>(null)
  const playRequestRef = useRef<string | undefined>(undefined)
  const connecting = connectPhase !== null && connectPhase !== 'playing'
  const playlistRequestRef = useRef<Promise<SpotifyPlaylist[]> | null>(null)
  const volumeRequestTimerRef = useRef<number | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [timerSettingsDraft, setTimerSettingsDraft] = useState<TimerSettingsForm>(
    createTimerSettingsForm(DEFAULT_TIMER_SETTINGS),
  )
  const [savingTimerSettings, setSavingTimerSettings] = useState(false)
  const [timerSettingsMessage, setTimerSettingsMessage] = useState('')
  const [timerSettingsError, setTimerSettingsError] = useState('')
  const pendingTimerSettingsRef = useRef<TimerSettings | null>(null)
  const previewRequestRef = useRef(0)
  const alarmSoundServiceRef = useRef<AlarmSoundService | null>(null)
  if (!alarmSoundServiceRef.current) {
    alarmSoundServiceRef.current = new AlarmSoundService()
  }
  const alarmSoundService = alarmSoundServiceRef.current
  const settingsReady = timerSettingsReady && alarmSettingsReady
  useAutoClearMessage(alarmSettingsMessage, setAlarmSettingsMessage)
  useAutoClearMessage(alarmSettingsError, setAlarmSettingsError)
  useAutoClearMessage(timerSettingsMessage, setTimerSettingsMessage)
  useAutoClearMessage(timerSettingsError, setTimerSettingsError)
  const timerStateRef = useRef({
    mode,
    isRunning,
    secondsLeft,
    sessionDurationSeconds,
  })
  const timerDeadlineRef = useRef<number | null>(null)
  timerStateRef.current = {
    mode,
    isRunning,
    secondsLeft,
    sessionDurationSeconds,
  }

  useEffect(() => {
    let active = true
    void window.timerSettings.get()
      .then((settings) => {
        if (!active) return
        setTimerSettings(settings)
        const duration = getSessionDurationSeconds('focus', settings)
        setSessionDurationSeconds(duration)
        setSecondsLeft(duration)
        setTimerSettingsDraft(createTimerSettingsForm(settings))
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message)
      })
      .finally(() => {
        if (active) setTimerSettingsReady(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    void window.alarmSettings.get()
      .then((settings) => {
        if (!active) return
        setAlarmSettings(settings)
        setAlarmSettingsDraft(settings)
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message)
      })
      .finally(() => {
        if (active) setAlarmSettingsReady(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => () => {
    previewRequestRef.current += 1
    alarmSoundService.dispose()
  }, [alarmSoundService])

  useEffect(() => () => {
    if (volumeRequestTimerRef.current !== null) {
      window.clearTimeout(volumeRequestTimerRef.current)
    }
  }, [])

  useEffect(() => {
    void window.spotify.getConnection()
      .then((status) => {
        setConnection(status)
        if (status.configurationError) setError(status.configurationError)
      })
      .catch((cause: Error) => setError(cause.message))
  }, [])

  useEffect(() => {
    if (!connection?.connected) {
      playlistRequestRef.current = null
      setMyPlaylists([])
      setMyPlaylistsLoaded(false)
      setPlaylistsLoading(false)
      setPlaylistsError('')
      setPlaylistSource('featured')
      setSelectedPlaylistId(null)
      setVolumePercent(null)
      if (volumeRequestTimerRef.current !== null) {
        window.clearTimeout(volumeRequestTimerRef.current)
        volumeRequestTimerRef.current = null
      }
      return
    }
    if (playlistSource !== 'mine' || myPlaylistsLoaded) return

    let active = true
    setPlaylistsLoading(true)
    setPlaylistsError('')
    const request = playlistRequestRef.current ?? window.spotify.getMyPlaylists()
    playlistRequestRef.current = request
    void request
      .then((playlists) => {
        if (!active) return
        setMyPlaylists(playlists)
        setMyPlaylistsLoaded(true)
      })
      .catch((cause: Error) => {
        if (active) setPlaylistsError(cause.message)
      })
      .finally(() => {
        if (playlistRequestRef.current === request) playlistRequestRef.current = null
        if (active) setPlaylistsLoading(false)
      })
    return () => {
      active = false
    }
  }, [
    connection?.connected,
    myPlaylistsLoaded,
    playlistLoadAttempt,
    playlistSource,
  ])

  useEffect(() => {
    let active = true
    void window.workItems.getData()
      .then((items) => {
        if (active) setWorkItemsData(items)
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message)
      })
      .finally(() => {
        if (active) setWorkItemsLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (
      selectedTaskId &&
      !workItemsData.tasks.some(
        (task) => task.id === selectedTaskId && !task.completed,
      )
    ) {
      setSelectedTaskId(null)
    }
  }, [selectedTaskId, workItemsData.tasks])

  const refreshDevices = async () => {
    try {
      setDevices(await window.spotify.getDevices())
    } catch (cause) {
      setError((cause as Error).message)
    }
  }

  // Returns to the Connect button when Spotify has ended the session.
  const checkSession = async () => {
    const status = await window.spotify.getConnection()
    if (status.connected) return
    setConnection(status)
    setError('Your Spotify session has expired. Connect again.')
  }

  // Stops a connection attempt once the session ends or the app closes.
  useEffect(() => () => {
    connectRunRef.current = null
    setConnectPhase(null)
    setConnectError('')
  }, [connection?.connected])

  useEffect(() => {
    if (connectPhase !== 'playing') return
    const timer = window.setTimeout(() => setConnectPhase(null), PLAYING_STATUS_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [connectPhase])

  useEffect(() => {
    if (!connection?.connected) {
      setTrack(null)
      setDevices(null)
      return
    }
    let active = true
    const updateTrack = async () => {
      try {
        const current = await window.spotify.getCurrentTrack()
        if (active) {
          setTrack(current)
          setVolumePercent(current?.volumePercent ?? null)
          setError('')
        }
      } catch (cause) {
        if (!active) return
        setError((cause as Error).message)
        // A failed check leaves the original error visible.
        void checkSession().catch(() => {})
      }
    }
    let ticks = 0
    // Coming back from the Spotify app should show its device right away.
    const refreshNow = () => {
      void updateTrack()
      void refreshDevices()
    }
    refreshNow()
    const interval = window.setInterval(() => {
      ticks += 1
      void updateTrack()
      if (ticks % DEVICE_REFRESH_TICKS === 0) void refreshDevices()
    }, 6000)
    window.addEventListener('focus', refreshNow)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('focus', refreshNow)
    }
  }, [connection?.connected])

  useEffect(() => {
    if (!isRunning) return
    const deadline = Date.now() + secondsLeft * 1000
    timerDeadlineRef.current = deadline
    const updateRemaining = () => {
      setSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)))
    }
    updateRemaining()
    const timer = window.setInterval(updateRemaining, 1000)
    document.addEventListener('visibilitychange', updateRemaining)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', updateRemaining)
      if (timerDeadlineRef.current === deadline) timerDeadlineRef.current = null
    }
  }, [isRunning, mode])

  useEffect(() => {
    if (!isRunning || secondsLeft !== 0 || completionHandled.current) return
    completionHandled.current = true
    setIsRunning(false)
    previewRequestRef.current += 1
    setIsPreviewingAlarm(false)
    alarmSoundService.stop()
    if (alarmSettings.enabled) {
      void alarmSoundService.play(alarmSettings.sound, alarmSettings.volume)
        .catch((cause: Error) => setError(cause.message))
    }
    if (mode === 'focus') {
      const nextCompletedSessions = completedSessions + 1
      setCompletedSessions(nextCompletedSessions)
      if (activeTaskId) {
        void window.workItems.completePomodoro(activeTaskId)
          .then(setWorkItemsData)
          .catch((cause: Error) => setError(cause.message))
      }
      const nextMode: SessionMode =
        nextCompletedSessions % timerSettings.longBreakInterval === 0 ? 'long' : 'short'
      const nextDuration = getSessionDurationSeconds(nextMode, timerSettings)
      setMode(nextMode)
      setSessionDurationSeconds(nextDuration)
      setSecondsLeft(nextDuration)
    } else {
      const nextDuration = getSessionDurationSeconds('focus', timerSettings)
      setMode('focus')
      setSessionDurationSeconds(nextDuration)
      setSecondsLeft(nextDuration)
    }
    setActiveTaskId(null)
  }, [
    activeTaskId,
    alarmSettings,
    alarmSoundService,
    completedSessions,
    isRunning,
    mode,
    secondsLeft,
    timerSettings,
  ])

  useEffect(() => {
    const pendingSettings = pendingTimerSettingsRef.current
    if (!pendingSettings || isRunning || secondsLeft !== sessionDurationSeconds) return
    pendingTimerSettingsRef.current = null
    const duration = getSessionDurationSeconds(mode, pendingSettings)
    setSessionDurationSeconds(duration)
    setSecondsLeft(duration)
  }, [isRunning, mode, secondsLeft, sessionDurationSeconds, timerSettings])

  const totalSeconds = sessionDurationSeconds
  const progress = 1 - secondsLeft / totalSeconds
  const timeLabel = useMemo(() => {
    const minutes = Math.floor(secondsLeft / 60).toString().padStart(2, '0')
    const seconds = (secondsLeft % 60).toString().padStart(2, '0')
    return `${minutes}:${seconds}`
  }, [secondsLeft])

  const changeMode = (nextMode: SessionMode) => {
    const duration = getSessionDurationSeconds(nextMode, timerSettings)
    setMode(nextMode)
    setSessionDurationSeconds(duration)
    setSecondsLeft(duration)
    setIsRunning(false)
    setActiveTaskId(null)
    completionHandled.current = false
  }

  const resetTimer = () => {
    const duration = getSessionDurationSeconds(mode, timerSettings)
    setIsRunning(false)
    setSessionDurationSeconds(duration)
    setSecondsLeft(duration)
    setActiveTaskId(null)
    completionHandled.current = false
  }

  const stopAlarmPreview = () => {
    previewRequestRef.current += 1
    if (isPreviewingAlarm) alarmSoundService.stop()
    setIsPreviewingAlarm(false)
  }

  const previewAlarm = () => {
    const requestId = ++previewRequestRef.current
    setIsPreviewingAlarm(true)
    void alarmSoundService.play(alarmSettingsDraft.sound, alarmSettingsDraft.volume)
      .catch((cause: Error) => {
        if (previewRequestRef.current === requestId) setError(cause.message)
      })
      .finally(() => {
        if (previewRequestRef.current === requestId) setIsPreviewingAlarm(false)
      })
  }

  const persistAlarmSettings = async (settings: AlarmSettings) => {
    setSavingAlarmSettings(true)
    setAlarmSettingsMessage('')
    setAlarmSettingsError('')
    try {
      const saved = await window.alarmSettings.save(settings)
      setAlarmSettings(saved)
      setAlarmSettingsDraft(saved)
      setAlarmSettingsMessage('Alarm settings saved.')
    } catch (cause) {
      setAlarmSettingsError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSavingAlarmSettings(false)
    }
  }

  const saveAlarmSettings = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void persistAlarmSettings(alarmSettingsDraft)
  }

  const updateAlarmSettingsDraft = (changes: Partial<AlarmSettings>) => {
    setAlarmSettingsDraft((current) => ({ ...current, ...changes }))
    setAlarmSettingsMessage('')
    setAlarmSettingsError('')
  }

  const changeAlarmSound = (value: string) => {
    const selected = ALARM_SOUND_OPTIONS.find((option) => option.value === value)
    if (!selected) return
    stopAlarmPreview()
    updateAlarmSettingsDraft({ sound: selected.value })
  }

  const changeAlarmEnabled = (enabled: boolean) => {
    updateAlarmSettingsDraft({ enabled })
    if (enabled) {
      void alarmSoundService.prepare()
        .catch((cause: Error) => setError(cause.message))
    }
  }

  const closeSettings = () => {
    stopAlarmPreview()
    setShowSettings(false)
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

  const persistTimerSettings = async (settings: TimerSettings) => {
    const stateWhenSaving = timerStateRef.current
    const sessionInProgressWhenSaving =
      stateWhenSaving.isRunning ||
      stateWhenSaving.secondsLeft !== stateWhenSaving.sessionDurationSeconds
    setSavingTimerSettings(true)
    setTimerSettingsMessage('')
    setTimerSettingsError('')
    try {
      const saved = await window.timerSettings.save(settings)
      setTimerSettings(saved)
      setTimerSettingsDraft(createTimerSettingsForm(saved))
      const currentTimer = timerStateRef.current
      if (
        sessionInProgressWhenSaving ||
        currentTimer.isRunning ||
        currentTimer.secondsLeft !== currentTimer.sessionDurationSeconds
      ) {
        pendingTimerSettingsRef.current = saved
      } else {
        pendingTimerSettingsRef.current = null
        const duration = getSessionDurationSeconds(currentTimer.mode, saved)
        setSessionDurationSeconds(duration)
        setSecondsLeft(duration)
      }
      setTimerSettingsMessage('Timer settings saved.')
    } catch (cause) {
      setTimerSettingsError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSavingTimerSettings(false)
    }
  }

  const saveTimerSettings = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const settings = parseTimerSettingsForm(timerSettingsDraft)
    if (!settings) {
      setTimerSettingsError('Enter positive whole numbers for each timer setting.')
      return
    }
    void persistTimerSettings(settings)
  }

  const resetTimerSettings = () => {
    const defaults = { ...DEFAULT_TIMER_SETTINGS }
    setTimerSettingsDraft(createTimerSettingsForm(defaults))
    void persistTimerSettings(defaults)
  }

  const openSettings = () => {
    setTimerSettingsDraft(createTimerSettingsForm(timerSettings))
    setTimerSettingsMessage('')
    setTimerSettingsError('')
    setAlarmSettingsDraft(alarmSettings)
    setAlarmSettingsMessage('')
    setAlarmSettingsError('')
    setShowSettings(true)
  }

  const runPlayback = async (action: () => Promise<void>) => {
    try {
      setError('')
      await action()
      const current = await window.spotify.getCurrentTrack()
      setTrack(current)
      setVolumePercent(current?.volumePercent ?? null)
    } catch (cause) {
      setError((cause as Error).message)
    }
  }

  // Opens and connects Spotify first when needed. Without a playlist, resumes.
  const playOnSpotify = async (playlistUri?: string): Promise<boolean> => {
    const api = window.spotify
    if (!canOpenSpotifyApp(api)) {
      await (playlistUri ? api.playPlaylist(playlistUri) : api.play())
      return true
    }
    if (connectRunRef.current) return false
    const run = {}
    connectRunRef.current = run
    playRequestRef.current = playlistUri
    setConnectError('')
    try {
      await startSpotifyPlayback({
        api,
        playlistUri,
        onPhase: setConnectPhase,
        isCancelled: () => connectRunRef.current !== run,
      })
      void refreshDevices()
      return true
    } catch (cause) {
      if (cause instanceof SpotifyConnectCancelled || connectRunRef.current !== run) return false
      setConnectPhase(null)
      setConnectError(errorMessage(cause))
      void refreshDevices()
      void checkSession().catch(() => {})
      return false
    } finally {
      if (connectRunRef.current === run) connectRunRef.current = null
    }
  }

  const resumeOrStart = async () => {
    // A selected playlist that never got to play (or a fresh launch) starts from the playlist.
    const selected = [...FEATURED_SPOTIFY_PLAYLISTS, ...myPlaylists]
      .find((playlist) => playlist.id === selectedPlaylistId)
    const playlistUri = track ? undefined : selected?.uri
    await runPlayback(async () => {
      await playOnSpotify(playlistUri)
    })
  }

  const openSpotifyManually = async () => {
    try {
      await window.spotify.openApp?.(true)
    } catch (cause) {
      setConnectError(errorMessage(cause))
      window.open(SPOTIFY_WEB_URL, '_blank', 'noreferrer')
    }
  }

  const selectPlaylist = async (playlist: SpotifyPlaylist) => {
    if (connectRunRef.current) return
    setPlayingPlaylistId(playlist.id)
    // Remember the choice even if connecting fails, so Play can retry it.
    setSelectedPlaylistId(playlist.id)
    setError('')
    try {
      if (!(await playOnSpotify(playlist.uri))) return
      const current = await window.spotify.getCurrentTrack()
      setTrack(current)
      setVolumePercent(current?.volumePercent ?? null)
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setPlayingPlaylistId(null)
    }
  }

  const changeSpotifyVolume = (volume: number) => {
    setVolumePercent(volume)
    if (volumeRequestTimerRef.current !== null) {
      window.clearTimeout(volumeRequestTimerRef.current)
    }
    volumeRequestTimerRef.current = window.setTimeout(() => {
      volumeRequestTimerRef.current = null
      void runPlayback(() => window.spotify.setVolume(volume))
    }, 250)
  }

  const selectDevice = async (deviceId: string) => {
    setError('')
    try {
      await window.spotify.transferPlayback(deviceId)
      // Spotify can take a moment to report the transfer, so show it right away.
      setDevices((current) =>
        current?.map((device) => ({ ...device, isActive: device.id === deviceId })) ?? null,
      )
    } catch (cause) {
      setError((cause as Error).message)
      await refreshDevices()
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
  const selectedTask = workItemsData.tasks.find((task) => task.id === selectedTaskId)
  const taskSelectionLocked =
    isRunning || (mode === 'focus' && secondsLeft > 0 && secondsLeft < totalSeconds)
  const sessionsInCycle = completedSessions % timerSettings.longBreakInterval
  const completedSessionsInCycle =
    mode === 'long' && completedSessions > 0 && sessionsInCycle === 0
      ? SESSION_CYCLE_MARKERS
      : Math.floor(
          (sessionsInCycle / timerSettings.longBreakInterval) * SESSION_CYCLE_MARKERS,
        )
  const availablePlaylists =
    playlistSource === 'featured' ? FEATURED_SPOTIFY_PLAYLISTS : myPlaylists
  const normalizedPlaylistSearch = playlistSearch.trim().toLocaleLowerCase()
  const visiblePlaylists = availablePlaylists.filter((playlist) =>
    `${playlist.name} ${playlist.description}`
      .toLocaleLowerCase()
      .includes(normalizedPlaylistSearch),
  )
  const workItemsPanel = (
    <WorkItemsPanel
      data={workItemsData}
      loading={workItemsLoading}
      lockedTaskId={activeTaskId}
      onDataChange={setWorkItemsData}
      onError={setError}
    />
  )

  return (
    <main
      className="app-shell min-h-screen px-5 py-5 sm:px-8 sm:py-7"
      data-mode={mode}
      data-fullscreen={isFullscreen || undefined}
    >
      <header className="mx-auto flex w-full max-w-7xl items-center justify-between">
        <a className="brand" href="#" aria-label="PomoPlay home">
          <img className="brand-mark" src={brandLogo} alt="" />
          <span className="brand-name">pomo<span>play</span></span>
        </a>
        <div className="header-actions">
          <span className="today-label"><Sparkles size={14} /> A little more present</span>
          <button
            className="icon-button settings-trigger"
            aria-label="Settings"
            disabled={!settingsReady}
            onClick={() => showSettings ? closeSettings() : openSettings()}
          >
            <SlidersHorizontal size={17} />
          </button>
        </div>
      </header>

      <section className="workspace mx-auto grid w-full max-w-7xl gap-5 lg:grid-cols-[1.13fr_0.87fr]">
        <WelcomeCard />

        <section
          className="timer-card panel"
          // Clicked buttons here do not take focus, so Space stays with the timer.
          onMouseDown={(event) => {
            if ((event.target as Element).closest('button')) event.preventDefault()
          }}
        >
          <div className="timer-card-top">
            <div className="eyebrow" role="status">
              <span className="status-dot" />
              {isFullscreen
                ? mode === 'focus' ? 'Focus session' : MODE_LABELS[mode]
                : 'YOUR LITTLE FOCUS SPACE'}
            </div>
            <button
              type="button"
              className="icon-button subtle-button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title={isFullscreen ? 'Exit fullscreen (F or Esc)' : 'Fullscreen (F)'}
              aria-keyshortcuts="F"
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </div>

          <div className="mode-tabs" role="tablist" aria-label="Pomodoro mode">
            {(['focus', 'short', 'long'] as const).map((item) => (
              <button
                key={item}
                role="tab"
                aria-selected={mode === item}
                className={`mode-tab ${mode === item ? 'active' : ''}`}
                onClick={() => changeMode(item)}
                disabled={!timerSettingsReady}
              >
                {MODE_LABELS[item]}
              </button>
            ))}
          </div>

          <div className="timer-task-control">
            <div className="timer-task-copy">
              <span>{mode === 'focus' ? 'FOCUSING ON' : 'NEXT FOCUS TASK'}</span>
              <strong>{selectedTask?.name ?? 'No task selected'}</strong>
              {selectedTask && (
                <small>
                  {selectedTask.completedPomodoros}/{selectedTask.estimatedPomodoros} Pomodoros
                </small>
              )}
            </div>
            <select
              aria-label="Select task for Pomodoro session"
              value={selectedTaskId ?? ''}
              disabled={taskSelectionLocked || workItemsLoading}
              onChange={(event) => setSelectedTaskId(event.target.value || null)}
            >
              <option value="">No task</option>
              {workItemsData.tasks.filter((task) => !task.completed).map((task) => (
                <option key={task.id} value={task.id}>
                  {task.name} ({task.completedPomodoros}/{task.estimatedPomodoros})
                </option>
              ))}
            </select>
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
              onClick={resetTimer}
              aria-label="Reset timer"
            >
              <RotateCcw size={17} />
            </button>
            <button
              ref={startButtonRef}
              className="start-button"
              title={isRunning ? 'Pause (Space)' : 'Start (Space)'}
              aria-keyshortcuts="Space"
              disabled={!settingsReady}
              onClick={() => {
                if (isRunning) {
                  if (timerDeadlineRef.current !== null) {
                    setSecondsLeft(
                      Math.max(0, Math.ceil((timerDeadlineRef.current - Date.now()) / 1000)),
                    )
                  }
                  setIsRunning(false)
                  return
                }
                if (!settingsReady) return
                const nextDuration =
                  secondsLeft === 0
                    ? getSessionDurationSeconds(mode, timerSettings)
                    : secondsLeft
                if (alarmSettings.enabled) {
                  void alarmSoundService.prepare()
                    .catch((cause: Error) => setError(cause.message))
                }
                if (secondsLeft === 0) {
                  setSessionDurationSeconds(nextDuration)
                  setSecondsLeft(nextDuration)
                }
                if (secondsLeft === totalSeconds || secondsLeft === 0) {
                  completionHandled.current = false
                  setActiveTaskId(mode === 'focus' ? selectedTaskId : null)
                }
                setIsRunning(true)
              }}
            >
              {isRunning ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
              <span>
                {isRunning
                  ? 'Pause'
                  : secondsLeft === 0
                    ? 'Start again'
                    : settingsReady
                      ? `Start ${MODE_LABELS[mode].toLowerCase()}`
                      : 'Loading settings…'}
              </span>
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
            <div
              className="session-count"
              aria-label={`${completedSessions} sessions completed; long break every ${timerSettings.longBreakInterval} sessions`}
            >
              {Array.from({ length: SESSION_CYCLE_MARKERS }, (_, index) => (
                <span key={index} className={`session-seed ${index < completedSessionsInCycle ? 'done' : ''}`} />
              ))}
              <span className="session-count-label">{completedSessions} today</span>
            </div>
          </div>
        </section>

        <aside className="side-column">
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
                    <a href={track.albumUrl ?? SPOTIFY_WEB_URL} target="_blank" rel="noreferrer" aria-label={`Open ${track.album} on Spotify`}>
                      <img className="album-art" src={track.artworkUrl} alt={`${track.album} album cover`} />
                    </a>
                  ) : (
                    <div className="album-placeholder"><Volume2 size={20} /></div>
                  )}
                  <div className="track-copy">
                    {track?.trackUrl ? (
                      <a className="track-name" href={track.trackUrl} target="_blank" rel="noreferrer" title="Open on Spotify">{track.name}</a>
                    ) : (
                      <span className="track-name">{track?.name ?? 'Nothing playing right now'}</span>
                    )}
                    {track?.albumUrl ? (
                      <a className="track-artist" href={track.albumUrl} target="_blank" rel="noreferrer" title="Open album on Spotify">{`${track.artists.join(', ')} · ${track.album}`}</a>
                    ) : (
                      <span className="track-artist">{track ? `${track.artists.join(', ')} · ${track.album}` : 'Choose something soothing on Spotify'}</span>
                    )}
                  </div>
                  <button
                    className="play-track-button"
                    aria-label={track?.isPlaying ? 'Pause Spotify' : 'Play Spotify'}
                    aria-busy={connecting}
                    disabled={connecting}
                    onClick={() =>
                      void (track?.isPlaying
                        ? runPlayback(() => window.spotify.pause())
                        : resumeOrStart())
                    }
                  >
                    {connecting
                      ? <span className="spinner" />
                      : track?.isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                  </button>
                </div>
                <p className="spotify-connect-status" role="status">
                  {connectPhase ? SPOTIFY_PHASE_LABELS[connectPhase] : ''}
                </p>
                {connectError && (
                  <div className="spotify-fallback" role="alert">
                    <p><strong>Unable to connect to Spotify.</strong> {connectError}</p>
                    <div className="spotify-fallback-actions">
                      <button type="button" onClick={() => void playOnSpotify(playRequestRef.current)}>
                        Retry
                      </button>
                      <button type="button" onClick={() => void openSpotifyManually()}>
                        Open Spotify
                      </button>
                    </div>
                  </div>
                )}
                <div className="playback-row">
                  <button
                    className="playback-button"
                    aria-label="Previous track"
                    onClick={() => void runPlayback(() => window.spotify.previous())}
                  >
                    <SkipBack size={16} fill="currentColor" />
                  </button>
                  <span className="playback-hint">Playing from your Spotify device</span>
                  <button
                    className="playback-button"
                    aria-label="Next track"
                    onClick={() => void runPlayback(() => window.spotify.next())}
                  >
                    <SkipForward size={16} fill="currentColor" />
                  </button>
                </div>
                {volumePercent !== null && (
                  <label className="spotify-volume-control">
                    <Volume2 size={14} aria-hidden="true" />
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={volumePercent}
                      aria-label="Spotify device volume"
                      onChange={(event) =>
                        changeSpotifyVolume(event.currentTarget.valueAsNumber)
                      }
                    />
                    <output>{volumePercent}%</output>
                  </label>
                )}
                {devices && (
                  <SpotifyDevicePicker
                    devices={devices}
                    onSelect={(deviceId) => void selectDevice(deviceId)}
                    onRefresh={() => void refreshDevices()}
                    hideFallback={connecting || connectError !== ''}
                  />
                )}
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
                  <button className="connect-button" disabled={!settingsReady} onClick={openSettings}>
                    <span className="spotify-glyph">◉</span> Set up Spotify
                  </button>
                )}
              </div>
            )}
            {connection?.connected && (
              <section className="playlist-picker" aria-label="Spotify playlists">
                <div className="playlist-source-tabs" role="tablist" aria-label="Playlist source">
                  <button
                    className={`playlist-source-tab ${playlistSource === 'mine' ? 'active' : ''}`}
                    type="button"
                    role="tab"
                    id="spotify-my-playlists-tab"
                    aria-selected={playlistSource === 'mine'}
                    aria-controls="spotify-playlists-panel"
                    onClick={() => {
                      setPlaylistSearch('')
                      setPlaylistSource('mine')
                    }}
                  >
                    My Playlists
                  </button>
                  <button
                    className={`playlist-source-tab ${playlistSource === 'featured' ? 'active' : ''}`}
                    type="button"
                    role="tab"
                    id="spotify-featured-playlists-tab"
                    aria-selected={playlistSource === 'featured'}
                    aria-controls="spotify-playlists-panel"
                    onClick={() => {
                      setPlaylistSearch('')
                      setPlaylistSource('featured')
                    }}
                  >
                    Featured
                  </button>
                </div>
                {playlistSource === 'mine' && (
                  <label className="playlist-search">
                    <Search size={14} aria-hidden="true" />
                    <input
                      type="search"
                      placeholder="Search my playlists"
                      aria-label="Search my playlists"
                      value={playlistSearch}
                      onChange={(event) => setPlaylistSearch(event.currentTarget.value)}
                    />
                  </label>
                )}
                <div
                  id="spotify-playlists-panel"
                  role="tabpanel"
                  aria-labelledby={
                    playlistSource === 'mine'
                      ? 'spotify-my-playlists-tab'
                      : 'spotify-featured-playlists-tab'
                  }
                >
                  {playlistSource === 'mine' && playlistsLoading ? (
                    <div className="playlist-state" role="status">
                      <span className="spinner" /> Loading your playlists…
                    </div>
                  ) : playlistSource === 'mine' && playlistsError ? (
                    <div className="playlist-state playlist-state-error" role="alert">
                      <span>{playlistsError}</span>
                      <button
                        type="button"
                        onClick={() => setPlaylistLoadAttempt((attempt) => attempt + 1)}
                      >
                        Try again
                      </button>
                    </div>
                  ) : visiblePlaylists.length > 0 ? (
                    <div className="playlist-grid">
                      {visiblePlaylists.map((playlist) => (
                        <button
                          key={playlist.id}
                          className={`playlist-card ${selectedPlaylistId === playlist.id ? 'selected' : ''}`}
                          type="button"
                          aria-pressed={selectedPlaylistId === playlist.id}
                          disabled={playingPlaylistId !== null || connecting}
                          onClick={() => void selectPlaylist(playlist)}
                        >
                          {playlist.artworkUrl ? (
                            <img
                              src={playlist.artworkUrl}
                              alt=""
                              loading="lazy"
                              className="playlist-artwork"
                            />
                          ) : (
                            <span className="playlist-artwork playlist-artwork-empty">
                              <Headphones size={16} />
                            </span>
                          )}
                          <span className="playlist-copy">
                            <strong>{playlist.name}</strong>
                            <span>{playlist.description || 'Spotify playlist'}</span>
                          </span>
                          {playingPlaylistId === playlist.id && <span className="spinner" />}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="playlist-state">
                      {playlistSource === 'mine' && myPlaylists.length === 0
                        ? 'No playlists found in your Spotify library.'
                        : 'No playlists match your search.'}
                    </div>
                  )}
                </div>
              </section>
            )}
            <p className="spotify-attribution">
              Music and metadata from{' '}
              <a href={SPOTIFY_WEB_URL} target="_blank" rel="noreferrer">Spotify</a>
            </p>
            {busy && connection?.configured && !connection?.connected && (
              <button className="cancel-auth" onClick={() => void window.spotify.cancelConnect()}>
                <X size={13} /> Cancel sign in
              </button>
            )}
          </section>

          <div className="tip-card">
            <span className="tip-icon"><CircleHelp size={15} /></span>
            <p><strong>A small tip</strong> — Find a gentle focus rhythm, then give yourself a proper little break.</p>
          </div>
        </aside>

        {workItemsPanel}
      </section>

      <footer className="page-footer mx-auto w-full max-w-7xl">
        <span>Made for slower, more thoughtful days.</span>
        <span className="footer-flower">✳</span>
      </footer>

      {error && (
        <div className="error-toast" role="alert">
          <CircleAlert size={20} aria-hidden="true" />
          <span>{error}</span>
          <button aria-label="Dismiss error" onClick={() => setError('')}><X size={17} /></button>
        </div>
      )}

      {showSettings && (
        <div className="modal-backdrop" onClick={closeSettings}>
          <section
            className="settings-modal timer-settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button className="modal-close icon-button" aria-label="Close settings" onClick={closeSettings}><X size={17} /></button>
            <span className="settings-icon"><SlidersHorizontal size={18} /></span>
            <h2 id="settings-title">Settings</h2>
            <p>Make your focus sessions feel right for you.</p>

            <section className="timer-settings-section" aria-labelledby="timer-settings-title">
              {(timerSettingsMessage || timerSettingsError) && (
                <div className="timer-settings-feedback-group">
                  {timerSettingsMessage && (
                    <p className="timer-settings-feedback timer-settings-success" role="status">
                      {timerSettingsMessage}
                    </p>
                  )}
                  {timerSettingsError && (
                    <p className="timer-settings-feedback timer-settings-error" role="alert">
                      {timerSettingsError}
                    </p>
                  )}
                </div>
              )}
              <h3 id="timer-settings-title">Timer Settings</h3>
              <p className="timer-settings-caption">Time (minutes)</p>
              <form onSubmit={saveTimerSettings}>
                <div className="timer-settings-grid">
                  {TIMER_SETTING_FIELDS.map((field) => (
                    <div className="timer-setting-field" key={field.key}>
                      <label htmlFor={`timer-${field.key}`}>{field.label}</label>
                      <div className="timer-setting-input-wrap">
                        <input
                          id={`timer-${field.key}`}
                          type="number"
                          min="1"
                          max={field.key === 'longBreakInterval'
                            ? Number.MAX_SAFE_INTEGER
                            : Math.floor(Number.MAX_SAFE_INTEGER / 60)}
                          step="1"
                          required
                          disabled={!timerSettingsReady || savingTimerSettings}
                          value={timerSettingsDraft[field.key]}
                          onChange={(event) => {
                            setTimerSettingsDraft((current) => ({
                              ...current,
                              [field.key]: event.target.value,
                            }))
                            setTimerSettingsMessage('')
                            setTimerSettingsError('')
                          }}
                        />
                        <span>{field.suffix}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="timer-settings-actions">
                  <button
                    className="reset-timer-settings-button"
                    type="button"
                    disabled={savingTimerSettings}
                    onClick={resetTimerSettings}
                  >
                    Reset to Defaults
                  </button>
                  <button
                    className="save-settings-button"
                    type="submit"
                    disabled={savingTimerSettings || !parseTimerSettingsForm(timerSettingsDraft)}
                  >
                    {savingTimerSettings ? 'Saving…' : 'Save Settings'}
                  </button>
                </div>
              </form>
            </section>

            <section className="alarm-settings-section" aria-labelledby="alarm-settings-title">
              {alarmSettingsMessage && (
                <div className="timer-settings-feedback-group">
                  <p className="timer-settings-feedback timer-settings-success" role="status">
                    {alarmSettingsMessage}
                  </p>
                </div>
              )}
              <h3 id="alarm-settings-title">Alarm Sound</h3>
              <p className="timer-settings-caption">Choose what you hear when a timer session ends.</p>
              <form onSubmit={saveAlarmSettings}>
                <div className="alarm-settings-grid">
                  <label className="alarm-enable-control" htmlFor="alarm-enabled">
                    <span>Enable Alarm</span>
                    <input
                      id="alarm-enabled"
                      type="checkbox"
                      checked={alarmSettingsDraft.enabled}
                      disabled={!alarmSettingsReady || savingAlarmSettings}
                      onChange={(event) => changeAlarmEnabled(event.target.checked)}
                    />
                  </label>
                  <div className="alarm-setting-field">
                    <label htmlFor="alarm-sound">Alarm Sound</label>
                    <select
                      id="alarm-sound"
                      value={alarmSettingsDraft.sound}
                      disabled={!alarmSettingsReady || savingAlarmSettings}
                      onChange={(event) => changeAlarmSound(event.target.value)}
                    >
                      {ALARM_SOUND_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="alarm-volume-field">
                    <label htmlFor="alarm-volume">
                      Volume <output htmlFor="alarm-volume">{alarmSettingsDraft.volume}%</output>
                    </label>
                    <input
                      className="alarm-volume-range"
                      id="alarm-volume"
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={alarmSettingsDraft.volume}
                      disabled={!alarmSettingsReady || savingAlarmSettings}
                      onChange={(event) => updateAlarmSettingsDraft({
                        volume: Number(event.target.value),
                      })}
                    />
                  </div>
                </div>
                <div className="alarm-preview-actions">
                  <button
                    className="secondary-action-button alarm-preview-button"
                    type="button"
                    aria-pressed={isPreviewingAlarm}
                    disabled={!alarmSettingsReady}
                    onClick={previewAlarm}
                  >
                    <Volume2 size={14} />
                    {isPreviewingAlarm ? 'Previewing…' : 'Preview Sound'}
                  </button>
                  <button
                    className="secondary-action-button alarm-preview-button"
                    type="button"
                    disabled={!isPreviewingAlarm}
                    onClick={stopAlarmPreview}
                  >
                    <Pause size={14} />
                    Stop Preview
                  </button>
                  <button
                    className="save-settings-button"
                    type="submit"
                    disabled={!alarmSettingsReady || savingAlarmSettings}
                  >
                    {savingAlarmSettings ? 'Saving…' : 'Save Alarm Settings'}
                  </button>
                </div>
                {alarmSettingsError && (
                  <p className="timer-settings-feedback timer-settings-error" role="alert">
                    {alarmSettingsError}
                  </p>
                )}
              </form>
            </section>

            <div className="settings-divider" />
            <section className="spotify-settings-section" aria-labelledby="spotify-settings-title">
              <h3 id="spotify-settings-title">Spotify</h3>
              <p>
                Pomora includes a default Spotify Client ID. To override it, set{' '}
                <code>{window.pomoplayWebApp ? 'VITE_SPOTIFY_CLIENT_ID' : 'POMOPLAY_SPOTIFY_CLIENT_ID'}</code>{' '}
                in your environment. No client secret is used.
              </p>
              <div className="redirect-note">
                <span className="redirect-check"><Check size={12} /></span>
                {window.pomoplayWebApp ? (
                  <p>
                    Add this exact redirect URI to your Spotify app:{' '}
                    <code>
                      {connection?.redirectUri ??
                        `${window.location.origin}${window.pomoplayBasePath ?? '/'}callback`}
                    </code>
                  </p>
                ) : (
                  <p>
                    Desktop authentication uses an available loopback port, for example{' '}
                    <code>{'http://127.0.0.1:<port>/callback'}</code>.
                  </p>
                )}
              </div>
              <a className="dashboard-link" href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">
                Open Spotify Developer Dashboard <ChevronRight size={14} />
              </a>
            </section>
          </section>
        </div>
      )}
    </main>
  )
}

type WorkItemEditor =
  | { kind: 'project'; id: string | null }
  | { kind: 'task'; id: string | null }
  | null

function WorkItemsPanel({
  data,
  loading,
  lockedTaskId,
  onDataChange,
  onError,
}: {
  data: WorkItemsSnapshot
  loading: boolean
  lockedTaskId: string | null
  onDataChange: (data: WorkItemsSnapshot) => void
  onError: (message: string) => void
}): React.JSX.Element {
  const [taskView, setTaskView] = useState<'active' | 'done'>('active')
  const [saving, setSaving] = useState(false)
  const [filterProjectId, setFilterProjectId] = useState<string | null>(null)
  const [editor, setEditor] = useState<WorkItemEditor>(null)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  // Kept for the session only, and independent for each project.
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(new Set())
  const [projectName, setProjectName] = useState('')
  const [taskForm, setTaskForm] = useState<PomodoroTaskInput>({
    name: '',
    estimatedPomodoros: 1,
    notes: '',
    projectId: null,
  })

  const activeTaskCount = data.tasks.filter((task) => !task.completed).length
  const doneTaskCount = data.tasks.filter((task) => task.completed).length
  // Sidebar counts follow the To do / Done tab, whichever project is selected.
  const viewTaskCount = taskView === 'done' ? doneTaskCount : activeTaskCount
  const filteredTasks = useMemo(() => {
    return data.tasks.filter(
      (task) =>
        task.completed === (taskView === 'done') &&
        (filterProjectId === null || task.projectId === filterProjectId),
    )
  }, [data.tasks, filterProjectId, taskView])

  // Show the new order right away, then save it. A failed save reloads what is stored.
  const saveOrder = async (
    reorder: (data: WorkItemsSnapshot, orderedIds: string[]) => WorkItemsSnapshot,
    save: (orderedIds: string[]) => Promise<WorkItemsSnapshot>,
    orderedIds: string[],
  ) => {
    onError('')
    try {
      onDataChange(reorder(data, orderedIds))
      onDataChange(await save(orderedIds))
    } catch (cause) {
      onError((cause as Error).message)
      try {
        onDataChange(await window.workItems.getData())
      } catch {
        // The original error is already shown.
      }
    }
  }

  const projectSort = useDragReorder({
    ids: data.projects.map((project) => project.id),
    onReorder: (orderedIds) =>
      void saveOrder(reorderProjects, (ids) => window.workItems.reorderProjects(ids), orderedIds),
  })

  const taskSort = useDragReorder({
    ids: filteredTasks.map((task) => task.id),
    groupOf: (id) => data.tasks.find((task) => task.id === id)?.projectId ?? null,
    onReorder: (orderedIds) =>
      void saveOrder(reorderTasks, (ids) => window.workItems.reorderTasks(ids), orderedIds),
  })

  // Under All projects, tasks sit beneath their project. A project with no task in the
  // current view is left out of this list only; its data and its own view are unaffected.
  const visibleProjects = data.projects.filter((project) =>
    filteredTasks.some((task) => task.projectId === project.id),
  )
  const grouped = filterProjectId === null && data.projects.length > 0 && filteredTasks.length > 0

  // Hidden projects keep their positions when the visible ones are reordered.
  const groupSort = useDragReorder({
    ids: visibleProjects.map((project) => project.id),
    onReorder: (orderedIds) =>
      void saveOrder(reorderProjects, (ids) => window.workItems.reorderProjects(ids), orderedIds),
  })

  const toggleCollapsed = (key: string) => {
    setCollapsedGroups((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }

  const openProjectEditor = (project?: PomodoroProject) => {
    setProjectName(project?.name ?? '')
    setEditor({ kind: 'project', id: project?.id ?? null })
  }

  const openTaskEditor = (task?: PomodoroTask) => {
    setTaskForm(
      task
        ? {
            name: task.name,
            estimatedPomodoros: task.estimatedPomodoros,
            notes: task.notes,
            projectId: task.projectId,
          }
        : { name: '', estimatedPomodoros: 1, notes: '', projectId: null },
    )
    setEditor({ kind: 'task', id: task?.id ?? null })
  }

  const saveEditor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editor) return
    setSaving(true)
    onError('')
    try {
      const updated =
        editor.kind === 'project'
          ? editor.id
            ? await window.workItems.updateProject(editor.id, projectName)
            : await window.workItems.createProject(projectName)
          : editor.id
            ? await window.workItems.updateTask(editor.id, taskForm)
            : await window.workItems.createTask(taskForm)
      onDataChange(updated)
      setEditor(null)
    } catch (cause) {
      onError((cause as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const toggleTask = async (id: string) => {
    try {
      onDataChange(await window.workItems.toggleTask(id))
    } catch (cause) {
      onError((cause as Error).message)
    }
  }

  const deleteTask = async (id: string) => {
    try {
      onDataChange(await window.workItems.deleteTask(id))
    } catch (cause) {
      onError((cause as Error).message)
    }
  }

  const deleteProject = (project: PomodoroProject) => {
    setConfirmation({
      title: 'Delete project?',
      message: `Delete "${project.name}"? Its tasks will be kept without a project.`,
      confirmLabel: 'Delete project',
      onConfirm: async () => {
        try {
          onDataChange(await window.workItems.deleteProject(project.id))
          setFilterProjectId((current) =>
            current === project.id ? null : current,
          )
        } catch (cause) {
          onError((cause as Error).message)
        }
      },
    })
  }

  const clearAllDone = () => {
    if (doneTaskCount === 0) return
    setConfirmation({
      title: 'Clear completed tasks?',
      message: `Permanently delete all ${doneTaskCount} completed ${doneTaskCount === 1 ? 'task' : 'tasks'}? Active tasks and their progress will not be changed.`,
      confirmLabel: 'Clear all done',
      onConfirm: async () => {
        try {
          onDataChange(await window.workItems.clearCompletedTasks())
          setTaskView('active')
        } catch (cause) {
          onError((cause as Error).message)
        }
      },
    })
  }

  const renderTask = (task: PomodoroTask) => {
    const project = data.projects.find((item) => item.id === task.projectId)
    return (
      <article
        className={`task-row sortable ${task.completed ? 'completed' : ''}`}
        key={task.id}
        {...taskSort.itemProps(task.id)}
      >
        <button
          type="button"
          className="drag-handle"
          aria-label={`Reorder ${task.name}. Use the up and down arrow keys.`}
          title="Drag to reorder within its project"
          {...taskSort.handleProps(task.id)}
        >
          <GripVertical size={14} />
        </button>
        <button
          className={`task-complete-button ${task.completed ? 'checked' : ''}`}
          aria-label={task.completed ? `Restore ${task.name} to active tasks` : `Complete ${task.name}`}
          aria-pressed={task.completed}
          title={task.completed ? 'Restore task' : 'Mark task done'}
          disabled={task.id === lockedTaskId}
          onClick={() => void toggleTask(task.id)}
        >
          {task.completed ? <RotateCcw size={12} /> : <Check size={13} />}
        </button>
        <div className="task-main">
          <div className="task-title-line">
            <h3>{task.name}</h3>
            {project && !grouped && <span className="task-project-tag">{project.name}</span>}
            {!project && task.projectId && <span className="task-project-tag orphaned">Unassigned</span>}
            {task.completed && <span className="task-done-tag">Completed</span>}
          </div>
          {task.notes && <p className="task-notes">{task.notes}</p>}
          <div className="task-meta">
            <span>
              <CheckCircle2 size={13} />
              {task.completedPomodoros}/{task.estimatedPomodoros} Pomodoros
            </span>
          </div>
          <div
            className="task-progress"
            role="progressbar"
            aria-label={`${task.name} Pomodoro progress`}
            aria-valuemin={0}
            aria-valuemax={task.estimatedPomodoros}
            aria-valuenow={Math.min(task.completedPomodoros, task.estimatedPomodoros)}
            aria-valuetext={`${task.completedPomodoros} of ${task.estimatedPomodoros} Pomodoros completed`}
          >
            <span
              style={{
                width: `${Math.min(
                  100,
                  (task.completedPomodoros / task.estimatedPomodoros) * 100,
                )}%`,
              }}
            />
          </div>
        </div>
        <div className="task-row-actions">
          <button
            className="project-action-icon"
            aria-label={`Edit ${task.name}`}
            title={`Edit ${task.name}`}
            onClick={() => openTaskEditor(task)}
          >
            <Pencil size={14} />
          </button>
          <button
            className="project-action-icon delete-task-button"
            aria-label={`Delete ${task.name}`}
            title={`Delete ${task.name}`}
            disabled={task.id === lockedTaskId || (taskView === 'done' && saving)}
            onClick={() => void deleteTask(task.id)}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </article>
    )
  }

  return (
    <section className="work-panel panel lg:col-span-2" aria-labelledby="work-title">
      <div className="work-panel-header">
        <div>
          <div className="eyebrow"><span className="status-dot" /> YOUR WORKSPACE</div>
          <h2 id="work-title">Projects &amp; tasks</h2>
          <p>Keep your next small steps close by.</p>
        </div>
        <div className="work-panel-actions">
          <button
            className="clear-done-button"
            disabled={doneTaskCount === 0 || saving}
            onClick={clearAllDone}
          >
            <Trash2 size={14} /> <span>Clear All Done</span>
          </button>
          <button className="secondary-action-button" onClick={() => openProjectEditor()}>
            <FolderPlus size={15} /> <span>New project</span>
          </button>
          <button className="primary-action-button" onClick={() => openTaskEditor()}>
            <Plus size={16} /> <span>Add task</span>
          </button>
        </div>
      </div>

      <div className="work-management-layout">
        <aside className="project-sidebar" aria-label="Projects">
          <div className="project-sidebar-heading">
            <span>Projects</span>
            <span className="project-count">{data.projects.length}</span>
          </div>
          <div className="project-filters" ref={projectSort.listRef}>
            <button
              className={`project-filter ${filterProjectId === null ? 'active' : ''}`}
              onClick={() => setFilterProjectId(null)}
            >
              <span className="project-filter-dot all-projects-dot" />
              All projects <span>{viewTaskCount}</span>
            </button>
            {data.projects.map((project) => {
              const taskCount = data.tasks.filter(
                (task) => task.projectId === project.id && task.completed === (taskView === 'done'),
              ).length
              return (
                <div
                  className="project-filter-group sortable"
                  key={project.id}
                  {...projectSort.itemProps(project.id)}
                >
                  <button
                    type="button"
                    className="drag-handle"
                    aria-label={`Reorder ${project.name}. Use the up and down arrow keys.`}
                    title="Drag to reorder"
                    {...projectSort.handleProps(project.id)}
                  >
                    <GripVertical size={13} />
                  </button>
                  <button
                    className={`project-filter ${filterProjectId === project.id ? 'active' : ''}`}
                    onClick={() => setFilterProjectId(project.id)}
                  >
                    <span className="project-filter-dot" />
                    <span className="project-filter-name ml-1">{project.name}</span>
                    <span>{taskCount}</span>
                  </button>
                  <button
                    className="project-action-icon"
                    aria-label={`Edit ${project.name}`}
                    title={`Edit ${project.name}`}
                    onClick={() => openProjectEditor(project)}
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    className="project-action-icon"
                    aria-label={`Delete ${project.name}`}
                    title={`Delete ${project.name}`}
                    onClick={() => deleteProject(project)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              )
            })}
          </div>
        </aside>

        <section className="task-management" aria-label="Tasks">
          <div className="task-view-tabs" role="tablist" aria-label="Task status">
            <button
              role="tab"
              aria-selected={taskView === 'active'}
              className={`task-view-tab ${taskView === 'active' ? 'active' : ''}`}
              onClick={() => setTaskView('active')}
            >
              <ListTodo size={14} /> To do <span>{activeTaskCount}</span>
            </button>
            <button
              role="tab"
              aria-selected={taskView === 'done'}
              className={`task-view-tab ${taskView === 'done' ? 'active' : ''}`}
              onClick={() => setTaskView('done')}
            >
              <CheckCircle2 size={14} /> Done <span>{doneTaskCount}</span>
            </button>
          </div>

          <div className="task-list" aria-live="polite" ref={taskSort.listRef}>
            {loading ? (
              <div className="task-empty"><span className="spinner" /> Loading your tasks…</div>
            ) : grouped ? (
              <div ref={groupSort.listRef}>
                {visibleProjects.map((project) => {
                  const tasks = filteredTasks.filter((task) => task.projectId === project.id)
                  const collapsed = collapsedGroups.has(project.id)
                  const bodyId = `task-group-${project.id}`
                  return (
                    <section
                      className="task-group sortable"
                      key={project.id}
                      aria-label={project.name}
                      {...groupSort.itemProps(project.id)}
                    >
                      <div className="task-group-heading">
                        <button
                          type="button"
                          className="drag-handle"
                          aria-label={`Reorder project ${project.name}. Use the up and down arrow keys.`}
                          title="Drag to reorder projects"
                          {...groupSort.handleProps(project.id)}
                        >
                          <GripVertical size={14} />
                        </button>
                        <button
                          type="button"
                          className="task-group-toggle"
                          aria-expanded={!collapsed}
                          aria-controls={bodyId}
                          aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${project.name}`}
                          title={collapsed ? 'Expand tasks' : 'Collapse tasks'}
                          onClick={() => toggleCollapsed(project.id)}
                        >
                          {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                        </button>
                        <h3>{project.name}</h3>
                        <span>{tasks.length}</span>
                      </div>
                      <div
                        id={bodyId}
                        className={`task-group-body ${collapsed ? 'collapsed' : ''}`}
                        inert={collapsed}
                      >
                        <div>{tasks.map(renderTask)}</div>
                      </div>
                    </section>
                  )
                })}
                {filteredTasks.some((task) => task.projectId === null) && (
                  <section className="task-group" aria-label="No project">
                    <div className="task-group-heading">
                      <button
                        type="button"
                        className="task-group-toggle"
                        aria-expanded={!collapsedGroups.has('none')}
                        aria-controls="task-group-none"
                        aria-label={`${collapsedGroups.has('none') ? 'Expand' : 'Collapse'} tasks without a project`}
                        onClick={() => toggleCollapsed('none')}
                      >
                        {collapsedGroups.has('none') ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                      </button>
                      <h3>No project</h3>
                    </div>
                    <div
                      id="task-group-none"
                      className={`task-group-body ${collapsedGroups.has('none') ? 'collapsed' : ''}`}
                      inert={collapsedGroups.has('none')}
                    >
                      <div>{filteredTasks.filter((task) => task.projectId === null).map(renderTask)}</div>
                    </div>
                  </section>
                )}
              </div>
            ) : filteredTasks.length === 0 ? (
              <div className="task-empty">
                <span className="task-empty-icon">
                  {taskView === 'done' ? <CheckCircle2 size={19} /> : <ListTodo size={19} />}
                </span>
                <div>
                  <strong>
                    {taskView === 'done'
                      ? 'Nothing done just yet.'
                      : activeTaskCount === 0
                        ? 'A fresh page.'
                        : 'No tasks in this project yet.'}
                  </strong>
                  <p>
                    {taskView === 'done'
                      ? 'Completed tasks will be kept here for you.'
                      : activeTaskCount === 0
                        ? 'Add a task to give your next focus session a direction.'
                        : 'Add a task or choose another project.'}
                  </p>
                </div>
              </div>
            ) : (
              filteredTasks.map(renderTask)
            )}
          </div>
        </section>
      </div>

      {editor && (
        <div className="modal-backdrop" onClick={() => !saving && setEditor(null)}>
          <form
            className="settings-modal work-editor-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="work-editor-title"
            onSubmit={(event) => void saveEditor(event)}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close icon-button"
              aria-label="Close form"
              disabled={saving}
              onClick={() => setEditor(null)}
            >
              <X size={17} />
            </button>
            <span className="settings-icon">
              {editor.kind === 'project' ? <FolderPlus size={18} /> : <ListTodo size={18} />}
            </span>
            <h2 id="work-editor-title">
              {editor.kind === 'project'
                ? editor.id ? 'Edit project' : 'Create a project'
                : editor.id ? 'Edit task' : 'Add a task'}
            </h2>
            {editor.kind === 'project' ? (
              <>
                <label htmlFor="project-name">Project name</label>
                <input
                  id="project-name"
                  value={projectName}
                  onChange={(event) => setProjectName(event.target.value)}
                  maxLength={100}
                  autoFocus
                  required
                />
              </>
            ) : (
              <div className="task-form-fields">
                <label htmlFor="task-name">Task name</label>
                <input
                  id="task-name"
                  value={taskForm.name}
                  onChange={(event) =>
                    setTaskForm((current) => ({ ...current, name: event.target.value }))
                  }
                  maxLength={200}
                  autoFocus
                  required
                />
                <div className="task-form-row">
                  <div>
                    <label htmlFor="task-pomodoros">Estimated Pomodoros</label>
                    <input
                      id="task-pomodoros"
                      type="number"
                      min={1}
                      max={99}
                      step={1}
                      value={taskForm.estimatedPomodoros}
                      onChange={(event) =>
                        setTaskForm((current) => ({
                          ...current,
                          estimatedPomodoros: Number(event.target.value),
                        }))
                      }
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="task-project">Project</label>
                    <select
                      id="task-project"
                      value={taskForm.projectId ?? ''}
                      onChange={(event) =>
                        setTaskForm((current) => ({
                          ...current,
                          projectId: event.target.value || null,
                        }))
                      }
                    >
                      <option value="">No project</option>
                      {data.projects.map((project) => (
                        <option key={project.id} value={project.id}>{project.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <label htmlFor="task-notes">Notes</label>
                <textarea
                  id="task-notes"
                  value={taskForm.notes}
                  onChange={(event) =>
                    setTaskForm((current) => ({ ...current, notes: event.target.value }))
                  }
                  maxLength={5000}
                  rows={4}
                  placeholder="Add a few helpful details…"
                />
              </div>
            )}
            <button className="save-settings-button" type="submit" disabled={saving}>
              {saving ? 'Saving…' : editor.kind === 'project' ? 'Save project' : 'Save task'}
            </button>
          </form>
        </div>
      )}

      {confirmation && (
        <ConfirmDialog
          {...confirmation}
          onCancel={() => setConfirmation(null)}
          onConfirm={() => {
            setConfirmation(null)
            confirmation.onConfirm()
          }}
        />
      )}
    </section>
  )
}

export default App

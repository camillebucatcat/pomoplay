export interface SpotifyProfile {
  displayName: string
}

export interface SpotifyConnection {
  connected: boolean
  configured: boolean
  clientId?: string
  profile?: SpotifyProfile
}

export interface SpotifyTrack {
  name: string
  artists: string[]
  album: string
  artworkUrl?: string
  isPlaying: boolean
}

export interface PomodoroProject {
  id: string
  name: string
  createdAt: string
}

export interface PomodoroTask {
  id: string
  name: string
  estimatedPomodoros: number
  completedPomodoros: number
  notes: string
  projectId: string | null
  completed: boolean
  createdAt: string
  updatedAt: string
}

export interface WorkItemsSnapshot {
  projects: PomodoroProject[]
  tasks: PomodoroTask[]
}

export interface TimerSettings {
  focusMinutes: number
  shortBreakMinutes: number
  longBreakMinutes: number
  longBreakInterval: number
}

export const DEFAULT_TIMER_SETTINGS: TimerSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakInterval: 4,
}

export type AlarmSound =
  | 'gentle-bell'
  | 'soft-chime'
  | 'digital-beep'
  | 'morning-alarm'
  | 'soft-notification'

export interface AlarmSettings {
  enabled: boolean
  sound: AlarmSound
  volume: number
}

export const DEFAULT_ALARM_SETTINGS: AlarmSettings = {
  enabled: true,
  sound: 'gentle-bell',
  volume: 65,
}

export interface PomodoroTaskInput {
  name: string
  estimatedPomodoros: number
  notes: string
  projectId: string | null
}

export interface WorkItemsApi {
  getData(): Promise<WorkItemsSnapshot>
  createProject(name: string): Promise<WorkItemsSnapshot>
  updateProject(id: string, name: string): Promise<WorkItemsSnapshot>
  deleteProject(id: string): Promise<WorkItemsSnapshot>
  createTask(input: PomodoroTaskInput): Promise<WorkItemsSnapshot>
  updateTask(id: string, input: PomodoroTaskInput): Promise<WorkItemsSnapshot>
  completePomodoro(id: string): Promise<WorkItemsSnapshot>
  clearCompletedTasks(): Promise<WorkItemsSnapshot>
  toggleTask(id: string): Promise<WorkItemsSnapshot>
  deleteTask(id: string): Promise<WorkItemsSnapshot>
}

export interface TimerSettingsApi {
  get(): Promise<TimerSettings>
  save(settings: TimerSettings): Promise<TimerSettings>
}

export interface AlarmSettingsApi {
  get(): Promise<AlarmSettings>
  save(settings: AlarmSettings): Promise<AlarmSettings>
}

export interface SpotifyApi {
  getConnection(): Promise<SpotifyConnection>
  setClientId(clientId: string): Promise<void>
  connect(): Promise<SpotifyProfile>
  cancelConnect(): Promise<void>
  disconnect(): Promise<void>
  getCurrentTrack(): Promise<SpotifyTrack | null>
  play(): Promise<void>
  pause(): Promise<void>
  next(): Promise<void>
  previous(): Promise<void>
}

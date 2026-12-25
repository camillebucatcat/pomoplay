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

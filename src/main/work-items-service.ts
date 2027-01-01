import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  PomodoroProject,
  PomodoroTask,
  PomodoroTaskInput,
  WorkItemsSnapshot,
} from '../shared/types'
import {
  renumberWorkItems,
  reorderProjects,
  reorderTasks,
  sortWorkItems,
} from '../shared/work-order'

const MAX_PROJECT_NAME_LENGTH = 100
const MAX_TASK_NAME_LENGTH = 200
const MAX_TASK_NOTES_LENGTH = 5000
const MAX_ESTIMATED_POMODOROS = 99

export class WorkItemsService {
  private readonly filePath: string
  private data: WorkItemsSnapshot = { projects: [], tasks: [] }
  private operationQueue: Promise<void> = Promise.resolve()

  constructor(private readonly dataPath: string) {
    this.filePath = join(dataPath, 'work-items.json')
  }

  async initialize(): Promise<void> {
    await mkdir(this.dataPath, { recursive: true, mode: 0o700 })
    try {
      const saved = JSON.parse(await readFile(this.filePath, 'utf8')) as unknown
      const restored = migrateWorkItemsSnapshot(saved)
      this.data = restored.snapshot
      if (restored.migrated) await this.persist(this.data)
    } catch (error) {
      if (isMissingFile(error)) return
      throw new Error('Could not load your saved projects and tasks.', { cause: error })
    }
  }

  getData(): Promise<WorkItemsSnapshot> {
    return this.operationQueue.then(() => this.snapshot())
  }

  reorderProjects(orderedIds: string[]): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => reorderProjects(current, orderedIds))
  }

  reorderTasks(orderedIds: string[]): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => reorderTasks(current, orderedIds))
  }

  createProject(name: string): Promise<WorkItemsSnapshot> {
    const normalizedName = validateName(name, MAX_PROJECT_NAME_LENGTH, 'project')
    return this.mutate((current) => ({
      ...current,
      projects: [
        ...current.projects,
        {
          id: randomUUID(),
          name: normalizedName,
          createdAt: new Date().toISOString(),
          order: current.projects.length,
        },
      ],
    }))
  }

  updateProject(id: string, name: string): Promise<WorkItemsSnapshot> {
    const normalizedName = validateName(name, MAX_PROJECT_NAME_LENGTH, 'project')
    return this.mutate((current) => {
      if (!current.projects.some((project) => project.id === id)) {
        throw new Error('That project no longer exists.')
      }
      return {
        ...current,
        projects: current.projects.map((project) =>
          project.id === id ? { ...project, name: normalizedName } : project,
        ),
      }
    })
  }

  deleteProject(id: string): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => {
      if (!current.projects.some((project) => project.id === id)) {
        throw new Error('That project no longer exists.')
      }
      return {
        projects: current.projects.filter((project) => project.id !== id),
        tasks: current.tasks.map((task) =>
          task.projectId === id ? { ...task, projectId: null } : task,
        ),
      }
    })
  }

  createTask(input: PomodoroTaskInput): Promise<WorkItemsSnapshot> {
    const taskInput = validateTaskInput(input)
    return this.mutate((current) => {
      validateProjectReference(taskInput.projectId, current.projects)
      const now = new Date().toISOString()
      const task: PomodoroTask = {
        id: randomUUID(),
        ...taskInput,
        completedPomodoros: 0,
        completed: false,
        createdAt: now,
        updatedAt: now,
        order: current.tasks.length,
      }
      return { ...current, tasks: [...current.tasks, task] }
    })
  }

  updateTask(id: string, input: PomodoroTaskInput): Promise<WorkItemsSnapshot> {
    const taskInput = validateTaskInput(input)
    return this.mutate((current) => {
      validateProjectReference(taskInput.projectId, current.projects)
      if (!current.tasks.some((task) => task.id === id)) {
        throw new Error('That task no longer exists.')
      }
      return {
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id
            ? { ...task, ...taskInput, updatedAt: new Date().toISOString() }
            : task,
        ),
      }
    })
  }

  completePomodoro(id: string): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => {
      if (!current.tasks.some((task) => task.id === id)) {
        throw new Error('That task no longer exists.')
      }
      return {
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id
            ? {
                ...task,
                completedPomodoros: task.completedPomodoros + 1,
                updatedAt: new Date().toISOString(),
              }
            : task,
        ),
      }
    })
  }

  clearCompletedTasks(): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => ({
      ...current,
      tasks: current.tasks.filter((task) => !task.completed),
    }))
  }

  toggleTask(id: string): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => {
      if (!current.tasks.some((task) => task.id === id)) {
        throw new Error('That task no longer exists.')
      }
      return {
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id
            ? {
                ...task,
                completed: !task.completed,
                updatedAt: new Date().toISOString(),
              }
            : task,
        ),
      }
    })
  }

  deleteTask(id: string): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => {
      if (!current.tasks.some((task) => task.id === id)) {
        throw new Error('That task no longer exists.')
      }
      return { ...current, tasks: current.tasks.filter((task) => task.id !== id) }
    })
  }

  private mutate(
    update: (current: WorkItemsSnapshot) => WorkItemsSnapshot,
  ): Promise<WorkItemsSnapshot> {
    const operation = this.operationQueue.then(async () => {
      const next = renumberWorkItems(update(this.data))
      await this.persist(next)
      this.data = next
      return this.snapshot()
    })
    this.operationQueue = operation.then(
      () => undefined,
      () => undefined,
    )
    return operation
  }

  private async persist(data: WorkItemsSnapshot): Promise<void> {
    const tempPath = `${this.filePath}.${randomUUID()}.tmp`
    try {
      await writeFile(tempPath, JSON.stringify(data), { mode: 0o600 })
      await rename(tempPath, this.filePath)
    } catch (error) {
      try {
        await unlink(tempPath)
      } catch (cleanupError) {
        if (!isMissingFile(cleanupError)) {
          throw new Error('Could not clean up temporary project data.', {
            cause: cleanupError,
          })
        }
      }
      throw new Error('Could not save your projects and tasks.', { cause: error })
    }
  }

  private snapshot(): WorkItemsSnapshot {
    return {
      projects: this.data.projects.map((project) => ({ ...project })),
      tasks: this.data.tasks.map((task) => ({ ...task })),
    }
  }
}

function validateName(value: string, maxLength: number, label: string): string {
  if (typeof value !== 'string') throw new Error(`Enter a valid ${label} name.`)
  const name = value.trim()
  if (!name || name.length > maxLength) {
    throw new Error(`${label} names must be between 1 and ${maxLength} characters.`)
  }
  return name
}

function validateTaskInput(value: PomodoroTaskInput): PomodoroTaskInput {
  if (!value || typeof value !== 'object') throw new Error('Enter valid task details.')
  const name = validateName(value.name, MAX_TASK_NAME_LENGTH, 'task')
  if (
    !Number.isInteger(value.estimatedPomodoros) ||
    value.estimatedPomodoros < 1 ||
    value.estimatedPomodoros > MAX_ESTIMATED_POMODOROS
  ) {
    throw new Error(`Estimated Pomodoros must be between 1 and ${MAX_ESTIMATED_POMODOROS}.`)
  }
  if (typeof value.notes !== 'string' || value.notes.length > MAX_TASK_NOTES_LENGTH) {
    throw new Error(`Task notes must be ${MAX_TASK_NOTES_LENGTH} characters or fewer.`)
  }
  if (value.projectId !== null && typeof value.projectId !== 'string') {
    throw new Error('Choose a valid project.')
  }
  return {
    name,
    estimatedPomodoros: value.estimatedPomodoros,
    notes: value.notes,
    projectId: value.projectId,
  }
}

function validateProjectReference(
  projectId: string | null,
  projects: PomodoroProject[],
): void {
  if (projectId !== null && !projects.some((project) => project.id === projectId)) {
    throw new Error('The selected project no longer exists.')
  }
}

function isWorkItemsSnapshot(value: unknown): value is WorkItemsSnapshot {
  if (!isRecord(value) || !Array.isArray(value.projects) || !Array.isArray(value.tasks)) {
    return false
  }

  const projectIds = new Set<string>()
  for (const project of value.projects) {
    if (
      !isRecord(project) ||
      typeof project.id !== 'string' ||
      typeof project.name !== 'string' ||
      typeof project.createdAt !== 'string' ||
      projectIds.has(project.id)
    ) {
      return false
    }
    projectIds.add(project.id)
  }

  const taskIds = new Set<string>()
  return value.tasks.every((task: unknown) => {
    if (
      !isRecord(task) ||
      typeof task.id !== 'string' ||
      typeof task.name !== 'string' ||
      typeof task.estimatedPomodoros !== 'number' ||
      !Number.isInteger(task.estimatedPomodoros) ||
      task.estimatedPomodoros < 1 ||
      typeof task.completedPomodoros !== 'number' ||
      !Number.isInteger(task.completedPomodoros) ||
      task.completedPomodoros < 0 ||
      typeof task.notes !== 'string' ||
      (task.projectId !== null && typeof task.projectId !== 'string') ||
      typeof task.completed !== 'boolean' ||
      typeof task.createdAt !== 'string' ||
      typeof task.updatedAt !== 'string' ||
      taskIds.has(task.id) ||
      (task.projectId !== null && !projectIds.has(task.projectId))
    ) {
      return false
    }
    taskIds.add(task.id)
    return true
  })
}

function migrateWorkItemsSnapshot(
  value: unknown,
): { snapshot: WorkItemsSnapshot; migrated: boolean } {
  if (!isRecord(value) || !Array.isArray(value.projects) || !Array.isArray(value.tasks)) {
    throw new Error('Stored project and task data has an invalid format.')
  }

  let migrated = false
  const tasks = value.tasks.map((task: unknown) => {
    if (isRecord(task) && !('completedPomodoros' in task)) {
      migrated = true
      return { ...task, completedPomodoros: 0 }
    }
    return task
  })
  const candidate: unknown = { projects: value.projects, tasks }
  if (!isWorkItemsSnapshot(candidate)) {
    throw new Error('Stored project and task data has an invalid format.')
  }
  const needsOrder = [...candidate.projects, ...candidate.tasks].some(
    (item) => !Number.isInteger(item.order),
  )
  return { snapshot: sortWorkItems(candidate), migrated: migrated || needsOrder }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

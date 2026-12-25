import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DEFAULT_TIMER_SETTINGS,
  type TimerSettings,
} from '../shared/types'

const MAX_SAFE_MINUTES = Math.floor(Number.MAX_SAFE_INTEGER / 60)

export class TimerSettingsService {
  private readonly filePath: string
  private settings: TimerSettings = { ...DEFAULT_TIMER_SETTINGS }
  private operationQueue: Promise<void> = Promise.resolve()

  constructor(private readonly dataPath: string) {
    this.filePath = join(dataPath, 'timer-settings.json')
  }

  async initialize(): Promise<void> {
    await mkdir(this.dataPath, { recursive: true, mode: 0o700 })
    try {
      const saved = JSON.parse(await readFile(this.filePath, 'utf8')) as unknown
      this.settings = validateTimerSettings(saved)
    } catch (error) {
      if (isMissingFile(error)) return
      throw new Error('Could not load your saved timer settings.', { cause: error })
    }
  }

  getSettings(): Promise<TimerSettings> {
    return this.operationQueue.then(() => ({ ...this.settings }))
  }

  async saveSettings(input: unknown): Promise<TimerSettings> {
    const settings = validateTimerSettings(input)
    const operation = this.operationQueue.then(async () => {
      await this.persist(settings)
      this.settings = settings
      return { ...this.settings }
    })
    this.operationQueue = operation.then(
      () => undefined,
      () => undefined,
    )
    return operation
  }

  private async persist(settings: TimerSettings): Promise<void> {
    const tempPath = `${this.filePath}.${randomUUID()}.tmp`
    try {
      await writeFile(tempPath, JSON.stringify(settings), { mode: 0o600 })
      await rename(tempPath, this.filePath)
    } catch (error) {
      try {
        await unlink(tempPath)
      } catch (cleanupError) {
        if (!isMissingFile(cleanupError)) {
          throw new Error('Could not clean up temporary timer settings.', {
            cause: cleanupError,
          })
        }
      }
      throw new Error('Could not save your timer settings.', { cause: error })
    }
  }
}

function validateTimerSettings(value: unknown): TimerSettings {
  if (!isRecord(value)) {
    throw new Error('Enter valid timer settings.')
  }

  if (
    !isPositiveWholeNumber(value.focusMinutes, MAX_SAFE_MINUTES) ||
    !isPositiveWholeNumber(value.shortBreakMinutes, MAX_SAFE_MINUTES) ||
    !isPositiveWholeNumber(value.longBreakMinutes, MAX_SAFE_MINUTES) ||
    !isPositiveWholeNumber(value.longBreakInterval)
  ) {
    throw new Error('Timer values must be positive whole numbers.')
  }

  return {
    focusMinutes: value.focusMinutes,
    shortBreakMinutes: value.shortBreakMinutes,
    longBreakMinutes: value.longBreakMinutes,
    longBreakInterval: value.longBreakInterval,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isPositiveWholeNumber(
  value: unknown,
  maximum = Number.MAX_SAFE_INTEGER,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= maximum
  )
}

function isMissingFile(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  )
}

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DEFAULT_ALARM_SETTINGS,
  type AlarmSettings,
  type AlarmSound,
} from '../shared/types'

const ALARM_SOUNDS: readonly AlarmSound[] = [
  'gentle-bell',
  'soft-chime',
  'digital-beep',
  'morning-alarm',
  'soft-notification',
]

export class AlarmSettingsService {
  private readonly filePath: string
  private settings: AlarmSettings = { ...DEFAULT_ALARM_SETTINGS }
  private operationQueue: Promise<void> = Promise.resolve()

  constructor(private readonly dataPath: string) {
    this.filePath = join(dataPath, 'alarm-settings.json')
  }

  async initialize(): Promise<void> {
    await mkdir(this.dataPath, { recursive: true, mode: 0o700 })
    try {
      const saved = JSON.parse(await readFile(this.filePath, 'utf8')) as unknown
      this.settings = validateAlarmSettings(saved)
    } catch (error) {
      if (isMissingFile(error)) return
      throw new Error('Could not load your saved alarm settings.', { cause: error })
    }
  }

  getSettings(): Promise<AlarmSettings> {
    return this.operationQueue.then(() => ({ ...this.settings }))
  }

  async saveSettings(input: unknown): Promise<AlarmSettings> {
    const settings = validateAlarmSettings(input)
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

  private async persist(settings: AlarmSettings): Promise<void> {
    const tempPath = `${this.filePath}.${randomUUID()}.tmp`
    try {
      await writeFile(tempPath, JSON.stringify(settings), { mode: 0o600 })
      await rename(tempPath, this.filePath)
    } catch (error) {
      try {
        await unlink(tempPath)
      } catch (cleanupError) {
        if (!isMissingFile(cleanupError)) {
          throw new Error('Could not clean up temporary alarm settings.', {
            cause: cleanupError,
          })
        }
      }
      throw new Error('Could not save your alarm settings.', { cause: error })
    }
  }
}

function validateAlarmSettings(value: unknown): AlarmSettings {
  if (!isRecord(value)) throw new Error('Enter valid alarm settings.')
  if (typeof value.enabled !== 'boolean') {
    throw new Error('Choose whether timer alarms are enabled.')
  }
  if (!isAlarmSound(value.sound)) {
    throw new Error('Choose an available alarm sound.')
  }
  if (
    typeof value.volume !== 'number' ||
    !Number.isInteger(value.volume) ||
    value.volume < 0 ||
    value.volume > 100
  ) {
    throw new Error('Alarm volume must be a whole number from 0 to 100.')
  }
  return {
    enabled: value.enabled,
    sound: value.sound,
    volume: value.volume,
  }
}

function isAlarmSound(value: unknown): value is AlarmSound {
  return typeof value === 'string' && ALARM_SOUNDS.some((sound) => sound === value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isMissingFile(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  )
}

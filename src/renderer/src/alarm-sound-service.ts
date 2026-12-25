import type { AlarmSound } from '../../shared/types'

interface Tone {
  frequency: number
  duration: number
  gap: number
  waveform: OscillatorType
}

const ALARM_TONES: Record<AlarmSound, readonly Tone[]> = {
  'gentle-bell': [
    { frequency: 784, duration: 0.42, gap: 0.08, waveform: 'sine' },
    { frequency: 988, duration: 0.48, gap: 0.08, waveform: 'sine' },
    { frequency: 1318, duration: 0.72, gap: 0, waveform: 'sine' },
  ],
  'soft-chime': [
    { frequency: 659, duration: 0.32, gap: 0.07, waveform: 'triangle' },
    { frequency: 880, duration: 0.38, gap: 0.07, waveform: 'triangle' },
    { frequency: 1175, duration: 0.58, gap: 0, waveform: 'sine' },
  ],
  'digital-beep': [
    { frequency: 740, duration: 0.16, gap: 0.1, waveform: 'square' },
    { frequency: 740, duration: 0.16, gap: 0.1, waveform: 'square' },
    { frequency: 988, duration: 0.24, gap: 0, waveform: 'square' },
  ],
  'morning-alarm': [
    { frequency: 587, duration: 0.28, gap: 0.06, waveform: 'triangle' },
    { frequency: 784, duration: 0.28, gap: 0.06, waveform: 'triangle' },
    { frequency: 587, duration: 0.28, gap: 0.06, waveform: 'triangle' },
    { frequency: 880, duration: 0.46, gap: 0, waveform: 'triangle' },
  ],
  'soft-notification': [
    { frequency: 880, duration: 0.2, gap: 0.09, waveform: 'sine' },
    { frequency: 1175, duration: 0.42, gap: 0, waveform: 'sine' },
  ],
}

export class AlarmSoundService {
  private context: AudioContext | null = null
  private output: GainNode | null = null
  private playbackToken = 0
  private completionTimer: ReturnType<typeof setTimeout> | null = null
  private resolvePlayback: (() => void) | null = null

  async prepare(): Promise<void> {
    const context = this.getContext()
    if (context.state === 'suspended') await context.resume()
    if (context.state !== 'running') {
      throw new Error('Audio playback is unavailable. Check your device audio settings.')
    }
  }

  async play(sound: AlarmSound, volume: number): Promise<void> {
    if (!Number.isInteger(volume) || volume < 0 || volume > 100) {
      throw new Error('Alarm volume must be a whole number from 0 to 100.')
    }
    this.stop()
    const token = this.playbackToken
    await this.prepare()
    if (token !== this.playbackToken) return

    const context = this.getContext()
    const output = context.createGain()
    const startTime = context.currentTime + 0.04
    output.gain.setValueAtTime(volume / 100, startTime)
    output.connect(context.destination)
    this.output = output

    let offset = 0
    try {
      for (const tone of ALARM_TONES[sound]) {
        const start = startTime + offset
        const end = start + tone.duration
        const oscillator = context.createOscillator()
        const envelope = context.createGain()
        oscillator.type = tone.waveform
        oscillator.frequency.setValueAtTime(tone.frequency, start)
        envelope.gain.setValueAtTime(0.0001, start)
        envelope.gain.exponentialRampToValueAtTime(0.24, start + 0.025)
        envelope.gain.exponentialRampToValueAtTime(0.0001, end)
        oscillator.connect(envelope)
        envelope.connect(output)
        oscillator.addEventListener('ended', () => {
          oscillator.disconnect()
          envelope.disconnect()
        }, { once: true })
        oscillator.start(start)
        oscillator.stop(end + 0.02)
        offset += tone.duration + tone.gap
      }
    } catch (cause) {
      this.stop()
      throw new Error('Could not play the selected alarm sound.', { cause })
    }

    return new Promise((resolve) => {
      this.resolvePlayback = resolve
      this.completionTimer = setTimeout(() => this.finish(token), offset * 1000 + 120)
    })
  }

  stop(): void {
    this.playbackToken += 1
    if (this.completionTimer) clearTimeout(this.completionTimer)
    this.completionTimer = null

    const output = this.output
    this.output = null
    if (output && this.context?.state === 'running') {
      const now = this.context.currentTime
      output.gain.cancelScheduledValues(now)
      output.gain.setValueAtTime(0, now)
    }
    output?.disconnect()

    this.resolvePlayback?.()
    this.resolvePlayback = null
  }

  dispose(): void {
    this.stop()
    const context = this.context
    this.context = null
    if (context && context.state !== 'closed') {
      void context.close().catch((cause: unknown) => {
        console.error('Could not close the alarm audio context:', cause)
      })
    }
  }

  private getContext(): AudioContext {
    if (typeof AudioContext === 'undefined') {
      throw new Error('Audio playback is unavailable in this environment.')
    }
    if (!this.context || this.context.state === 'closed') {
      this.context = new AudioContext()
    }
    return this.context
  }

  private finish(token: number): void {
    if (token !== this.playbackToken) return
    this.completionTimer = null
    this.output?.disconnect()
    this.output = null
    this.resolvePlayback?.()
    this.resolvePlayback = null
  }
}

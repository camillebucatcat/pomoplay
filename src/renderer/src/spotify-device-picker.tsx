import { ExternalLink, MonitorSpeaker } from 'lucide-react'
import type { SpotifyDevice } from '../../shared/types'

interface SpotifyDevicePickerProps {
  devices: SpotifyDevice[]
  openUrl: string
  onSelect: (deviceId: string) => void
  onRefresh: () => void
}

export function SpotifyDevicePicker({
  devices,
  openUrl,
  onSelect,
  onRefresh,
}: SpotifyDevicePickerProps) {
  const activeDevice = devices.find((device) => device.isActive)

  return (
    <div className="spotify-device">
      {devices.length > 0 && (
        <label className="spotify-device-select">
          <MonitorSpeaker size={14} aria-hidden="true" />
          <span>Playing on</span>
          <select
            aria-label="Spotify playback device"
            value={activeDevice?.id ?? ''}
            onFocus={onRefresh}
            onChange={(event) => onSelect(event.currentTarget.value)}
          >
            {!activeDevice && <option value="" disabled>Choose a device</option>}
            {devices.map((device) => (
              <option key={device.id} value={device.id} disabled={device.isRestricted}>
                {device.name}{device.isRestricted ? ' (can’t be controlled)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {!activeDevice && (
        <div className="spotify-fallback" role="status">
          <p>
            PomoPlay controls Spotify but can’t play audio itself.{' '}
            {devices.length > 0
              ? 'Choose a device above, or open Spotify and start playing there.'
              : 'Open Spotify on a device and start playing, then come back here.'}
          </p>
          <div>
            <a className="spotify-open-link" href={openUrl} target="_blank" rel="noreferrer">
              Open in Spotify <ExternalLink size={13} aria-hidden="true" />
            </a>
            <button type="button" onClick={onRefresh}>Check again</button>
          </div>
        </div>
      )}
    </div>
  )
}

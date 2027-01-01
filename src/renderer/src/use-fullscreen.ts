import { useCallback, useEffect, useRef, useState } from 'react'
import { isShortcutBlocked } from './shortcut-keys'

// Uses the Fullscreen API where it exists. `isFullscreen` also drives the layout,
// so browsers without it (or that refuse the request) still get the focused view.
export function useFullscreen(): { isFullscreen: boolean; toggleFullscreen: () => void } {
  const [isFullscreen, setIsFullscreen] = useState(false)
  const pageScrollRef = useRef(0)

  const exit = useCallback(() => {
    setIsFullscreen(false)
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }, [])

  const toggleFullscreen = useCallback(() => {
    if (isFullscreen) {
      exit()
      return
    }
    pageScrollRef.current = window.scrollY
    setIsFullscreen(true)
    // The layout above is the fallback, so a rejected request needs no handling.
    void document.documentElement.requestFullscreen?.().catch(() => {})
  }, [isFullscreen, exit])

  // F toggles, except while the key belongs to a field or a dialog.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'f' || event.repeat || isShortcutBlocked(event)) return
      event.preventDefault()
      toggleFullscreen()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [toggleFullscreen])

  // Keeps the state in step when the browser itself leaves fullscreen.
  useEffect(() => {
    const sync = () => setIsFullscreen(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  useEffect(() => {
    if (!isFullscreen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') exit()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      // Runs after the rest of the page is shown again.
      requestAnimationFrame(() => window.scrollTo(0, pageScrollRef.current))
    }
  }, [isFullscreen, exit])

  return { isFullscreen, toggleFullscreen }
}

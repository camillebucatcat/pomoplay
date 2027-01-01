import { useEffect, type RefObject } from 'react'
import { isShortcutBlocked } from './shortcut-keys'

// Space presses the given button. A focused control keeps its own Space behaviour.
export function useSpaceShortcut(buttonRef: RefObject<HTMLButtonElement | null>): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || isShortcutBlocked(event)) return
      const target = event.target as HTMLElement
      if (target.closest('button, a[href], summary, [role="button"]')) return
      // Also stops the page from scrolling.
      event.preventDefault()
      if (!event.repeat) buttonRef.current?.click()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [buttonRef])
}

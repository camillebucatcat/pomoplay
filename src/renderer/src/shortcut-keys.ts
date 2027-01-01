// True when a key press belongs to something else and must not run a shortcut.
export function isShortcutBlocked(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return true
  const target = event.target as HTMLElement
  if (target.isContentEditable || target.closest('input, textarea, select')) return true
  return document.querySelector('[aria-modal="true"]') !== null
}

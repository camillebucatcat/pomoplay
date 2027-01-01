import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'

// Pointer events rather than HTML5 drag-and-drop, which does not work with touch.
const DRAG_THRESHOLD_PX = 4
const AUTO_SCROLL_EDGE_PX = 48
const AUTO_SCROLL_STEP_PX = 10
const OUTSIDE_LIST_TOLERANCE_PX = 60

type DropPosition = { id: string; edge: 'before' | 'after' }

type DragState = {
  draggedId: string
  drop: DropPosition | null
}

type DragReorderOptions = {
  /** Every visible item, in display order. */
  ids: string[]
  /** Items can only trade places with others in the same group. */
  groupOf?: (id: string) => string | null
  onReorder: (orderedIds: string[]) => void
}

function findScroller(element: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = element
  while (node && node !== document.body && node !== document.documentElement) {
    const { overflowY } = getComputedStyle(node)
    if (/(auto|scroll)/.test(overflowY) && node.scrollHeight > node.clientHeight) return node
    node = node.parentElement
  }
  return null
}

function autoScroll(list: HTMLElement, y: number): void {
  const scroller = findScroller(list)
  const rect = scroller?.getBoundingClientRect()
  const top = Math.max(rect?.top ?? 0, 0)
  const bottom = Math.min(rect?.bottom ?? window.innerHeight, window.innerHeight)
  const edge = Math.min(AUTO_SCROLL_EDGE_PX, (bottom - top) / 4)
  const direction = y < top + edge ? -1 : y > bottom - edge ? 1 : 0
  if (direction === 0) return

  // Scroll the list first, then the page once the list reaches its end.
  const before = scroller?.scrollTop
  scroller?.scrollBy(0, direction * AUTO_SCROLL_STEP_PX)
  if (scroller && scroller.scrollTop !== before) return
  if (y < edge || y > window.innerHeight - edge) {
    window.scrollBy({ top: direction * AUTO_SCROLL_STEP_PX, behavior: 'instant' })
  }
}

export function useDragReorder({ ids, groupOf = () => null, onReorder }: DragReorderOptions) {
  const listRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const cancelRef = useRef<(() => void) | null>(null)
  const latest = useRef({ ids, groupOf, onReorder })
  latest.current = { ids, groupOf, onReorder }

  useEffect(() => () => cancelRef.current?.(), [])

  const groupIds = (id: string): string[] => {
    const { ids: all, groupOf: group } = latest.current
    return all.filter((other) => group(other) === group(id))
  }

  /** Moves `id` to `index` within its group and reports the new order. */
  const move = (id: string, index: number): boolean => {
    const current = groupIds(id)
    const next = current.filter((other) => other !== id)
    next.splice(index, 0, id)
    if (!current.includes(id) || next.every((other, i) => other === current[i])) return false
    latest.current.onReorder(next)
    return true
  }

  /** Where the dragged item would land for a pointer position, if anywhere. */
  const locate = (id: string, x: number, y: number) => {
    const list = listRef.current
    if (!list) return null
    const bounds = list.getBoundingClientRect()
    const tolerance = OUTSIDE_LIST_TOLERANCE_PX
    if (
      x < bounds.left - tolerance ||
      x > bounds.right + tolerance ||
      y < bounds.top - tolerance ||
      y > bounds.bottom + tolerance
    ) {
      return null
    }

    const elements = new Map(
      [...list.querySelectorAll<HTMLElement>('[data-sort-id]')].map((element) => [
        element.dataset.sortId!,
        element,
      ]),
    )
    const current = groupIds(id)
    const others = current.filter((other) => other !== id)
    const index = others.filter((other) => {
      const rect = elements.get(other)?.getBoundingClientRect()
      return rect !== undefined && y > rect.top + rect.height / 2
    }).length
    if (others.length === 0 || index === current.indexOf(id)) return null

    const drop: DropPosition =
      index < others.length
        ? { id: others[index], edge: 'before' }
        : { id: others[others.length - 1], edge: 'after' }
    return { index, drop }
  }

  const startDrag = (id: string, event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !event.isPrimary || cancelRef.current) return
    if (groupIds(id).length < 2) return
    event.preventDefault()

    const { pointerId, clientX: startX, clientY: startY } = event
    let x = startX
    let y = startY
    let active = false
    let frame = 0

    const update = () => setDrag({ draggedId: id, drop: locate(id, x, y)?.drop ?? null })

    const tick = () => {
      if (listRef.current) autoScroll(listRef.current, y)
      update()
      frame = requestAnimationFrame(tick)
    }

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return
      x = moveEvent.clientX
      y = moveEvent.clientY
      if (!active) {
        if (Math.hypot(x - startX, y - startY) < DRAG_THRESHOLD_PX) return
        active = true
        document.documentElement.classList.add('reordering')
        frame = requestAnimationFrame(tick)
      }
      update()
    }

    const finish = () => {
      cancelRef.current = null
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('blur', finish)
      document.documentElement.classList.remove('reordering')
      setDrag(null)
    }

    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return
      const target = active ? locate(id, upEvent.clientX, upEvent.clientY) : null
      finish()
      if (target) move(id, target.index)
    }

    const onCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId === pointerId) finish()
    }

    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') finish()
    }

    cancelRef.current = finish
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('blur', finish)
  }

  const moveWithKeys = (id: string, event: ReactKeyboardEvent<HTMLElement>) => {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
    if (step === 0) return
    event.preventDefault()
    const current = groupIds(id)
    const index = current.indexOf(id) + step
    if (index < 0 || index >= current.length) return
    const handle = event.currentTarget
    // Moving the row in the DOM can drop focus, so restore it after rendering.
    if (move(id, index)) requestAnimationFrame(() => handle.focus())
  }

  return {
    listRef,
    itemProps: (id: string) => ({
      'data-sort-id': id,
      'data-dragging': drag?.draggedId === id || undefined,
      'data-drop': drag?.drop?.id === id ? drag.drop.edge : undefined,
    }),
    handleProps: (id: string) => ({
      disabled: groupIds(id).length < 2,
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => startDrag(id, event),
      onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => moveWithKeys(id, event),
    }),
  }
}

import { useEffect, useRef } from 'react'
import { Trash2 } from 'lucide-react'

export type Confirmation = {
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
}

// An in-app replacement for window.confirm, for destructive actions.
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: Confirmation & { onCancel: () => void }): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)

  // showModal traps focus, starts it on Cancel and hands it back on close.
  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="settings-modal confirm-dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-message"
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      // Only a click on the backdrop targets the dialog itself.
      onClick={(event) => event.target === event.currentTarget && onCancel()}
    >
      <div className="confirm-dialog-body">
        <span className="settings-icon confirm-dialog-icon"><Trash2 size={18} /></span>
        <h2 id="confirm-dialog-title">{title}</h2>
        <p id="confirm-dialog-message">{message}</p>
        <div className="confirm-dialog-actions">
          <button type="button" className="secondary-action-button" onClick={onCancel}>Cancel</button>
          <button type="button" className="danger-action-button" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </dialog>
  )
}

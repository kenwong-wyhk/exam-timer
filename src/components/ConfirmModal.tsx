import { memo, useId } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useModalDialog } from '../hooks/useModalDialog';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  theme: 'dark' | 'light';
  destructive?: boolean;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal = memo(function ConfirmModal({
  isOpen,
  title,
  message,
  confirmLabel,
  theme,
  destructive = true,
  secondaryAction,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useModalDialog({
    isOpen,
    onClose: onCancel,
    allowBackdropDismiss: false,
    allowEscape: true,
  });

  return (
    <dialog
      ref={dialogRef}
      data-theme={theme}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="wyhk-modal w-[calc(100vw-1.5rem)] max-w-md"
      {...({ closedby: 'closerequest' } as Record<string, string>)}
    >
      {isOpen && (
        <div className="w-full rounded-2xl border border-edge-strong bg-surface p-6 text-ink shadow-2xl">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                aria-hidden="true"
                className={`rounded-xl border p-2 ${
                  destructive
                    ? 'border-status-crit-border bg-status-crit-bg text-status-crit-text'
                    : 'border-status-warn-border bg-status-warn-bg text-status-warn-text'
                }`}
              >
                <AlertTriangle className="h-5 w-5" />
              </div>
              <h2 id={titleId} className="text-lg font-bold leading-snug text-ink">
                {title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onCancel}
              aria-label="Close confirmation dialog"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-hover hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <p
            id={descId}
            className="mt-3 text-sm leading-relaxed whitespace-pre-line text-ink-secondary"
          >
            {message}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={onCancel}
              data-testid="confirm-modal-cancel"
              className="rounded-xl border border-secondary-btn-border bg-secondary-btn px-4 py-2.5 text-sm font-semibold text-secondary-btn-text transition hover:bg-secondary-btn-hover cursor-pointer"
            >
              Cancel
            </button>
            {secondaryAction && (
              <button
                type="button"
                onClick={secondaryAction.onClick}
                data-testid="confirm-modal-secondary"
                className="rounded-xl border border-status-warn-border bg-status-warn-bg px-4 py-2.5 text-sm font-bold text-status-warn-text transition hover:opacity-90 cursor-pointer"
              >
                {secondaryAction.label}
              </button>
            )}
            <button
              type="button"
              onClick={onConfirm}
              data-testid="confirm-modal-confirm"
              className={`rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                destructive
                  ? 'bg-danger text-danger-on hover:bg-danger-hover'
                  : 'bg-brand text-brand-on hover:bg-brand-hover'
              }`}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
});

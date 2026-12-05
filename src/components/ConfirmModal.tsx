import { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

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

export function ConfirmModal({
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
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;
  const isDark = theme === 'dark';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div
        className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${
          isDark
            ? 'bg-[#001D44] border-[#2868B5] text-white'
            : 'bg-white border-[#B8CDE6] text-black'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`rounded-xl p-2 ${
                destructive
                  ? isDark
                    ? 'bg-[#D7000F]/30 text-[#FF7A82]'
                    : 'bg-[#FDF0F1] text-[#D7000F]'
                  : isDark
                    ? 'bg-[#C59436]/25 text-[#EFBD2D]'
                    : 'bg-[#FEF4D6] text-[#8A5600]'
              }`}
            >
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h3 id="confirm-modal-title" className="text-lg font-bold">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className={`rounded-lg p-1 cursor-pointer ${
              isDark ? 'hover:bg-[#002D63] text-[#9EC4F0]' : 'hover:bg-[#F0F5FB] text-slate-500'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className={`mt-3 text-sm leading-relaxed whitespace-pre-line ${isDark ? 'text-[#D0E3FA]' : 'text-slate-700'}`}>
          {message}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            data-testid="confirm-modal-cancel"
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer ${
              isDark
                ? 'bg-[#002D63] hover:bg-[#003C82] text-white'
                : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898]'
            }`}
          >
            Cancel
          </button>
          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              data-testid="confirm-modal-secondary"
              className={`rounded-xl px-4 py-2 text-sm font-bold transition cursor-pointer ${
                isDark
                  ? 'bg-[#C59436]/25 hover:bg-[#C59436]/40 text-[#FCE28A] border border-[#C59436]/70'
                  : 'bg-[#FEF4D6] hover:bg-[#FDE9B0] text-[#8A5600] border border-[#C59436]'
              }`}
            >
              {secondaryAction.label}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            data-testid="confirm-modal-confirm"
            className={`rounded-xl px-4 py-2 text-sm font-bold text-white transition cursor-pointer ${
              destructive ? 'bg-[#D7000F] hover:bg-[#B8000D]' : 'bg-[#004898] hover:bg-[#0058B8]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

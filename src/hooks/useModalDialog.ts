import { useEffect, useRef, type RefObject } from 'react';

interface UseModalDialogOptions {
  isOpen: boolean;
  onClose: () => void;
  /** When true, clicking outside the dialog box dismisses it (progressive fallback for `closedby="any"`). */
  allowBackdropDismiss?: boolean;
  /** When false, Escape key cancel event is prevented. Defaults to true. */
  allowEscape?: boolean;
}

/**
 * Synchronizes a native `<dialog>` element with React `isOpen` state using `showModal()`.
 * Provides native top-layer stacking, background inertness, focus containment,
 * automatic focus return on close, Escape dismissal, and drag-safe backdrop dismissal.
 */
export function useModalDialog({
  isOpen,
  onClose,
  allowBackdropDismiss = true,
  allowEscape = true,
}: UseModalDialogOptions): RefObject<HTMLDialogElement | null> {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const invokerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;

    if (isOpen) {
      const justOpened = !el.open;
      if (justOpened) {
        invokerRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (typeof el.showModal === 'function') {
          try {
            el.showModal();
          } catch {
            el.setAttribute('open', '');
          }
        } else {
          el.setAttribute('open', '');
        }
      }
      // Explicitly honor `[data-autofocus]` / `[autofocus]` right after `showModal()`
      // (React's `autoFocus` prop does not emit an HTML `autofocus` attribute for native dialogs)
      const preferredFocus = el.querySelector<HTMLElement>(
        '[data-autofocus]:not([disabled]), [autofocus]:not([disabled])',
      );
      if (justOpened && preferredFocus) {
        preferredFocus.focus();
      } else if (!el.contains(document.activeElement)) {
        const focusable =
          preferredFocus ??
          el.querySelector<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          );
        if (focusable) {
          focusable.focus();
        } else {
          el.focus();
        }
      }
    } else if (el.open) {
      if (typeof el.close === 'function') {
        el.close();
      } else {
        el.removeAttribute('open');
      }
      if (
        invokerRef.current &&
        invokerRef.current.isConnected &&
        (!document.activeElement || document.activeElement === document.body)
      ) {
        invokerRef.current.focus();
      }
      invokerRef.current = null;
    }
  }, [isOpen]);

  // Clean up on unmount if unmounted while open
  useEffect(() => {
    const el = dialogRef.current;
    return () => {
      if (el?.open && typeof el.close === 'function') {
        el.close();
      }
      if (invokerRef.current && invokerRef.current.isConnected) {
        invokerRef.current.focus();
      }
    };
  }, []);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el || !isOpen) return;

    const handleCancel = (e: Event) => {
      e.preventDefault();
      if (allowEscape) {
        onCloseRef.current();
      }
    };

    const handleClose = () => {
      if (el.returnValue) {
        el.returnValue = '';
      }
      onCloseRef.current();
    };

    el.addEventListener('cancel', handleCancel);
    el.addEventListener('close', handleClose);

    // Fallback for browsers without native `<dialog closedby="any">` support (e.g. Safari)
    const needsBackdropFallback =
      allowBackdropDismiss && !('closedBy' in HTMLDialogElement.prototype);
    let pressedOutside = false;

    const isOutside = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        onCloseRef.current();
      }
      pressedOutside = false;
    };

    if (needsBackdropFallback) {
      el.addEventListener('pointerdown', onPointerDown);
      el.addEventListener('pointerup', onPointerUp);
    }

    return () => {
      el.removeEventListener('cancel', handleCancel);
      el.removeEventListener('close', handleClose);
      if (needsBackdropFallback) {
        el.removeEventListener('pointerdown', onPointerDown);
        el.removeEventListener('pointerup', onPointerUp);
      }
    };
  }, [isOpen, allowBackdropDismiss, allowEscape]);

  return dialogRef;
}

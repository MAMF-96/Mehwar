import { ReactNode, useEffect, useRef } from 'react';

interface DialogProps {
  label: string;
  onClose: () => void;
  size?: string;
  children: ReactNode;
}

/** Native modal: keeps focus inside, closes with Escape, and announces its label. */
export function Dialog({ label, onClose, size = 'max-w-2xl', children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      dir="rtl"
      aria-label={label}
      onCancel={(e) => {
        // A file input inside also fires "cancel" when its picker is dismissed.
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      className={`m-auto w-full ${size} max-h-none bg-transparent p-4 text-start backdrop:bg-slate-950/50`}
    >
      {children}
    </dialog>
  );
}

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({ title, message, confirmLabel, onConfirm, onClose }: ConfirmDialogProps) {
  return (
    <Dialog label={title} onClose={onClose} size="max-w-md">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
        <h3 className="text-base font-bold text-[#0f1f3d]">{title}</h3>
        <p className="text-sm text-slate-700 leading-relaxed">{message}</p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 rounded-lg"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-5 py-2 text-sm font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

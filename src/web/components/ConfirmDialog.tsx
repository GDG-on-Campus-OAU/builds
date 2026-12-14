import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

export type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description?: string;
  /** Extra content under the description, like links to check something first. */
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busyLabel?: string;
  busy?: boolean;
  tone?: "default" | "danger";
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
};

export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = "No",
  busyLabel = "Working…",
  busy: externalBusy = false,
  tone = "default",
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [internalBusy, setInternalBusy] = useState(false);
  const busy = externalBusy || internalBusy;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  async function handleConfirm() {
    setInternalBusy(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setInternalBusy(false);
    }
  }

  const confirmClass =
    tone === "danger"
      ? "inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 border-2 border-ink bg-bad px-5 py-2.5 text-sm font-bold text-white shadow-gdg-sm disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
      : "btn-primary w-full sm:w-auto";

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else onClose();
      }}
      onClose={onClose}
      aria-labelledby={titleId}
      className="m-auto w-[calc(100%-2rem)] max-w-sm bg-transparent p-0 text-ink backdrop:bg-ink/60"
    >
      <div className="panel rounded-2xl p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-xl font-bold tracking-tight">
            {title}
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close"
            className="grid size-11 shrink-0 cursor-pointer place-items-center border-2 border-transparent text-ink-muted hover:border-ink hover:bg-surface hover:text-ink"
          >
            <Icon icon={Cancel01Icon} size={18} />
          </button>
        </div>
        {description ? <p className="mt-2 text-sm font-medium text-ink-muted">{description}</p> : null}
        {children}
        <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" disabled={busy} onClick={onClose} className="btn-quiet w-full sm:w-auto">
            {cancelLabel}
          </button>
          <button type="button" disabled={busy} onClick={() => void handleConfirm()} className={confirmClass}>
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

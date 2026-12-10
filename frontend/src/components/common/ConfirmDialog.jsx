import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, HelpCircle } from "lucide-react";
import "./confirmDialog.css";

export function ConfirmDialog({
  open,
  title = "Xác nhận thao tác",
  message,
  confirmLabel = "Xác nhận",
  cancelLabel = "Hủy",
  tone = "primary",
  onConfirm,
  onCancel,
}) {
  const titleId = useId();
  const messageId = useId();
  const confirmBtnRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    confirmBtnRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel?.();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onCancel]);

  if (!open || typeof document === "undefined") return null;

  const IconComponent =
    tone === "danger" || tone === "warning"
      ? AlertTriangle
      : tone === "primary"
        ? CheckCircle2
        : HelpCircle;

  return createPortal(
    <div
      className="rm-confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel?.();
      }}
    >
      <div
        className="rm-confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
      >
        <div className="rm-confirm-dialog__head">
          <span
            className={`rm-confirm-dialog__icon rm-confirm-dialog__icon--${tone}`}
            aria-hidden="true"
          >
            <IconComponent size={20} />
          </span>
          <div className="rm-confirm-dialog__copy">
            <h3 id={titleId} className="rm-confirm-dialog__title">
              {title}
            </h3>
            <p id={messageId} className="rm-confirm-dialog__message">
              {message}
            </p>
          </div>
        </div>
        <div className="rm-confirm-dialog__actions">
          <button
            type="button"
            className="rm-confirm-dialog__btn rm-confirm-dialog__btn--cancel"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            className={`rm-confirm-dialog__btn rm-confirm-dialog__btn--${tone}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function useConfirmDialog() {
  const [state, setState] = useState(null);
  const resolverRef = useRef(null);

  const close = useCallback((result) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setState(null);
    resolve?.(result);
  }, []);

  const confirm = useCallback((options) => {
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
    const normalized =
      typeof options === "string" ? { message: options } : options || {};
    setState(normalized);
    return new Promise((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  useEffect(
    () => () => {
      if (resolverRef.current) {
        resolverRef.current(false);
        resolverRef.current = null;
      }
    },
    [],
  );

  const confirmDialog = (
    <ConfirmDialog
      open={Boolean(state)}
      title={state?.title}
      message={state?.message}
      confirmLabel={state?.confirmLabel}
      cancelLabel={state?.cancelLabel}
      tone={state?.tone}
      onConfirm={() => close(true)}
      onCancel={() => close(false)}
    />
  );

  return { confirm, confirmDialog };
}

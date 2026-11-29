import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from "lucide-react";
import "./imageLightbox.css";

export default function ImageLightbox({
  items = [],
  index = -1,
  onClose,
  onIndexChange,
}) {
  const dialogRef = useRef(null);
  const closeBtnRef = useRef(null);
  const [failedSrc, setFailedSrc] = useState(null);
  const isOpen = items.length > 0 && index >= 0 && index < items.length;
  const current = isOpen ? items[index] : null;
  const hasMultiple = items.length > 1;

  useEffect(() => {
    if (!isOpen) return undefined;
    const dialog = dialogRef.current;
    const trigger = document.activeElement;
    dialog.showModal();
    closeBtnRef.current?.focus();
    return () => {
      dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [isOpen]);

  if (!isOpen || !current) return null;

  const title = current.title || current.downloadName || "Xem ảnh";
  const isPdf = current.type === "application/pdf";

  return createPortal(
    <dialog
      ref={dialogRef}
      className="img-lightbox-backdrop"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
        if (!hasMultiple || isPdf) return;
        if (event.key === "ArrowLeft") {
          onIndexChange?.((index - 1 + items.length) % items.length);
        } else if (event.key === "ArrowRight") {
          onIndexChange?.((index + 1) % items.length);
        }
      }}
    >
      <header className="img-lightbox__toolbar">
        <div className="img-lightbox__meta">
          <span className="img-lightbox__title" title={title}>
            {title}
          </span>
          {hasMultiple && (
            <span className="img-lightbox__counter">
              {index + 1} / {items.length}
            </span>
          )}
        </div>
        <div className="img-lightbox__actions">
          {isPdf && (
            <a
              className="img-lightbox__btn img-lightbox__btn--download"
              href={current.src}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Mở PDF trong tab mới"
            >
              <ExternalLink size={17} aria-hidden="true" />
              <span>Mở PDF</span>
            </a>
          )}
          <a
            className="img-lightbox__btn img-lightbox__btn--download"
            href={current.src}
            download={current.downloadName || title}
            aria-label={`Tải xuống ${title}`}
          >
            <Download size={17} aria-hidden="true" />
            <span>Tải xuống</span>
          </a>
          <button
            ref={closeBtnRef}
            type="button"
            className="img-lightbox__btn img-lightbox__btn--close"
            aria-label={isPdf ? "Đóng xem PDF" : "Đóng xem ảnh"}
            onClick={onClose}
          >
            <X size={19} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div
        className="img-lightbox__stage"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose?.();
        }}
      >
        {hasMultiple && (
          <button
            type="button"
            className="img-lightbox__nav img-lightbox__nav--prev"
            aria-label="Ảnh trước"
            onClick={() =>
              onIndexChange?.((index - 1 + items.length) % items.length)
            }
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
        )}

        {isPdf ? (
          <object
            className="img-lightbox__pdf"
            data={current.src}
            type="application/pdf"
            aria-label={title}
          >
            <p>Chọn “Mở PDF” để xem tệp trong tab mới.</p>
          </object>
        ) : failedSrc === current.src ? (
          <p role="status">Không thể hiển thị ảnh này.</p>
        ) : (
          <img
            className="img-lightbox__image"
            src={current.src}
            alt={title}
            onError={() => setFailedSrc(current.src)}
          />
        )}

        {hasMultiple && (
          <button
            type="button"
            className="img-lightbox__nav img-lightbox__nav--next"
            aria-label="Ảnh tiếp theo"
            onClick={() => onIndexChange?.((index + 1) % items.length)}
          >
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

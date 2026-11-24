import { useEffect, useId, useMemo, useState } from "react";
import { Trash2, ZoomIn } from "lucide-react";
import { billingApi } from "../../services/api/billingApi";
import ImageLightbox from "../common/ImageLightbox";

const maxSize = 10 * 1024 * 1024;
const maxImages = 4;
const acceptedTypes = ["image/jpeg", "image/png", "image/webp"];
const formatHint = "JPEG, PNG hoặc WebP · tối đa 10 MiB mỗi ảnh.";

function isValidImage(file) {
  return file.size > 0 && file.size <= maxSize && acceptedTypes.includes(file.type);
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function EvidencePreview({ file, onRemove, disabled }) {
  const [preview, setPreview] = useState("");

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div className="bill-evidence-preview">
      {preview && <img src={preview} alt="" />}
      <div className="bill-evidence-preview__meta">
        <strong title={file.name}>{file.name}</strong>
        <span>{formatFileSize(file.size)}</span>
      </div>
      <button
        type="button"
        className="bill-evidence-preview__remove"
        aria-label={`Bỏ ảnh ${file.name}`}
        disabled={disabled}
        onClick={onRemove}
      >
        <Trash2 size={14} aria-hidden="true" />
        Bỏ ảnh
      </button>
    </div>
  );
}

export function EvidenceSelector({ selection, onChange, disabled }) {
  const [error, setError] = useState("");

  function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setError("");
    if (!file) {
      onChange(null);
      return;
    }
    if (!isValidImage(file)) {
      setError("Chọn ảnh JPEG, PNG hoặc WebP, dung lượng tối đa 10 MiB.");
      onChange(null);
      return;
    }
    onChange({ file, id: crypto.randomUUID() });
  }

  return (
    <div className="bill-evidence-selector bill-field--wide">
      <label>
        Ảnh bằng chứng (không bắt buộc)
        <input
          type="file"
          accept={acceptedTypes.join(",")}
          disabled={disabled}
          onChange={choose}
        />
      </label>
      <small>JPEG, PNG hoặc WebP · tối đa 10 MiB · chỉ chủ trọ được xem.</small>
      {error && (
        <p className="bill-error" role="alert">
          {error}
        </p>
      )}
      {selection && (
        <EvidencePreview file={selection.file} disabled={disabled} onRemove={() => onChange(null)} />
      )}
    </div>
  );
}

export function TenantEvidenceSelector({ selections, onChange, disabled }) {
  const [error, setError] = useState("");
  const hintId = useId();

  function choose(event) {
    const files = Array.from(event.target.files);
    event.target.value = "";
    const valid = files.filter(isValidImage);
    const remaining = maxImages - selections.length;
    setError([
      files.length > valid.length && "Có tệp sai định dạng hoặc dung lượng.",
      valid.length > remaining && "Chỉ thêm ảnh trong giới hạn 4 ảnh mỗi giao dịch.",
    ].filter(Boolean).join(" "));
    const added = valid.slice(0, remaining).map((file) => ({ file, id: crypto.randomUUID() }));
    onChange([...selections, ...added]);
  }

  return (
    <div className="bill-evidence-selector bill-field--wide">
      <label>
        Ảnh minh chứng (không bắt buộc)
        <input
          type="file"
          accept={acceptedTypes.join(",")}
          multiple
          aria-describedby={hintId}
          disabled={disabled || selections.length >= maxImages}
          onChange={choose}
        />
      </label>
      <small id={hintId} aria-live="polite">
        {selections.length}/{maxImages} ảnh · {formatHint} Chủ trọ có thể xem ảnh.
      </small>
      {error && <p className="bill-error" role="alert">{error}</p>}
      {selections.map((selection) => (
        <EvidencePreview
          key={selection.id}
          file={selection.file}
          disabled={disabled}
          onRemove={() => {
            setError("");
            onChange(selections.filter((item) => item.id !== selection.id));
          }}
        />
      ))}
    </div>
  );
}

function EvidenceImage({ paymentId, image, onOpen, onUrlReady, tenant }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    billingApi
      .paymentEvidenceContent(paymentId, image.id, controller.signal, tenant)
      .then((blob) => {
        if (!controller.signal.aborted) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
          onUrlReady?.(image.id, objectUrl);
        }
      })
      .catch((cause) => {
        if (cause.name !== "AbortError") setError(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      onUrlReady?.(image.id, "");
    };
  }, [paymentId, image.id, onUrlReady, tenant]);

  return (
    <li className="bill-evidence-card">
      {error ? (
        <div className="bill-evidence-card__state">
          Không tải được ảnh {image.fileName}.
        </div>
      ) : url ? (
        <button
          type="button"
          className="bill-evidence-card__btn"
          aria-label={`Xem phóng to ảnh ${image.fileName}`}
          onClick={() => onOpen?.(image.id)}
        >
          <div className="bill-evidence-card__thumb">
            <img src={url} alt={`Bằng chứng: ${image.fileName}`} />
            <span className="bill-evidence-card__zoom" aria-hidden="true">
              <ZoomIn size={17} />
            </span>
          </div>
          <span className="bill-evidence-card__name" title={image.fileName}>
            {image.fileName}
          </span>
        </button>
      ) : (
        <div className="bill-evidence-card__state" role="status">
          Đang tải ảnh…
        </div>
      )}
    </li>
  );
}

export function EvidenceManager({ paymentId, initialOpen = false, readOnly = false, tenant = false, onLimitChange }) {
  const [open, setOpen] = useState(initialOpen);
  const [images, setImages] = useState([]);
  const [urls, setUrls] = useState({});
  const [lightboxIndex, setLightboxIndex] = useState(-1);
  const [selection, setSelection] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);

  const handleUrlReady = useMemo(
    () => (imageId, objectUrl) => {
      setUrls((prev) => {
        if (!objectUrl) {
          if (!(imageId in prev)) return prev;
          const next = { ...prev };
          delete next[imageId];
          return next;
        }
        return { ...prev, [imageId]: objectUrl };
      });
    },
    [],
  );

  useEffect(() => {
    if (!busy) return;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError("");
    setLoading(true);
    billingApi
      .paymentEvidence(paymentId, controller.signal, tenant)
      .then((rows) => {
        if (controller.signal.aborted) return;
        const entries = rows || [];
        setImages(entries);
        onLimitChange?.(entries.length >= maxImages);
      })
      .catch((cause) => {
        if (cause.name !== "AbortError") setError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, paymentId, revision, tenant, onLimitChange]);

  const lightboxItems = useMemo(
    () =>
      images
        .filter((image) => urls[image.id])
        .map((image) => ({
          id: image.id,
          src: urls[image.id],
          title: image.fileName,
          downloadName: image.fileName,
        })),
    [images, urls],
  );

  function openLightbox(imageId) {
    const idx = lightboxItems.findIndex((item) => item.id === imageId);
    if (idx >= 0) setLightboxIndex(idx);
  }

  async function upload() {
    if (!selection) return;
    setBusy(true);
    setError("");
    try {
      await billingApi.uploadPaymentEvidence(paymentId, selection);
      setSelection(null);
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(`Chưa tải được ảnh: ${cause.message}. Bạn có thể thử lại.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bill-evidence-manager">
      <button
        type="button"
        className="bill-link"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "Ẩn ảnh minh chứng" : readOnly ? "Xem ảnh minh chứng" : "Xem / bổ sung ảnh minh chứng"}
      </button>
      {open && (
        <div>
          {loading && <p className="bill-hint" role="status">Đang tải danh sách ảnh…</p>}
          {readOnly && !loading && !error && images.length === 0 && (
            <p className="bill-hint">Chưa có ảnh minh chứng.</p>
          )}
          {images.length > 0 && (
            <ul className="bill-evidence-gallery">
              {images.map((image) => (
                <EvidenceImage
                  key={image.id}
                  paymentId={paymentId}
                  image={image}
                  onOpen={openLightbox}
                  onUrlReady={handleUrlReady}
                  tenant={tenant}
                />
              ))}
            </ul>
          )}
          {error && (
            <p className="bill-error" role="alert">
              {error}{" "}
              <button
                type="button"
                className="bill-link"
                onClick={() => setRevision((value) => value + 1)}
              >
                Tải lại danh sách
              </button>
            </p>
          )}
          {!readOnly && (images.length >= maxImages ? (
            <p className="bill-hint">Giao dịch đã có {images.length} ảnh minh chứng.</p>
          ) : (
            <>
              <EvidenceSelector selection={selection} onChange={setSelection} disabled={busy} />
              <button
                type="button"
                className="bill-button bill-button--secondary"
                disabled={!selection || busy}
                onClick={upload}
              >
                {busy ? "Đang tải ảnh…" : "Thêm ảnh"}
              </button>
            </>
          ))}
          <ImageLightbox
            items={lightboxItems}
            index={lightboxIndex}
            onClose={() => setLightboxIndex(-1)}
            onIndexChange={setLightboxIndex}
          />
        </div>
      )}
    </div>
  );
}

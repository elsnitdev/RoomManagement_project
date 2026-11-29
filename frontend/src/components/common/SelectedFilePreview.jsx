import { useEffect, useState } from "react";
import { FileImage, FileText, ZoomIn } from "lucide-react";
import ImageLightbox from "./ImageLightbox";
import "./selectedFilePreview.css";

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

export default function SelectedFilePreview({ file, detail }) {
  const [preview, setPreview] = useState(null);
  const [failedSrc, setFailedSrc] = useState(null);
  const [openFile, setOpenFile] = useState(null);
  const isImage = imageTypes.has(file.type);
  const canPreview = isImage || file.type === "application/pdf";
  const src = preview?.file === file ? preview.src : null;

  useEffect(() => {
    if (!canPreview) return;
    const url = URL.createObjectURL(file);
    setPreview({ file, src: url });
    return () => URL.revokeObjectURL(url);
  }, [canPreview, file]);

  const content = (
    <>
      <span className="selected-file-preview__thumb" aria-hidden="true">
        {isImage && src && src !== failedSrc ? (
          <img src={src} alt="" onError={() => setFailedSrc(src)} />
        ) : isImage ? (
          <FileImage size={22} />
        ) : (
          <FileText size={22} />
        )}
      </span>
      <span className="selected-file-preview__meta">
        <strong>{file.name}</strong>
        {detail && <small>{detail}</small>}
        {canPreview && (
          <span className="selected-file-preview__action">
            <ZoomIn size={14} aria-hidden="true" /> Xem trước
          </span>
        )}
      </span>
    </>
  );

  if (!canPreview) return <div className="selected-file-preview">{content}</div>;

  return (
    <>
      <button
        type="button"
        className="selected-file-preview"
        aria-label={`Xem trước ${file.name}`}
        aria-haspopup="dialog"
        disabled={!src}
        onClick={() => setOpenFile(file)}
      >
        {content}
      </button>
      {openFile === file && src && (
        <ImageLightbox
          items={[{ src, title: file.name, type: file.type }]}
          index={0}
          onClose={() => setOpenFile(null)}
        />
      )}
    </>
  );
}

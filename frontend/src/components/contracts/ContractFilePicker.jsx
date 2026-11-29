import { useId, useRef, useState } from "react";
import {
  AlertCircle,
  Paperclip,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import SelectedFilePreview from "../common/SelectedFilePreview";
import {
  CONTRACT_DOCUMENT_ACCEPT,
  validateContractFiles,
} from "./contractDocumentFiles";
import "./contractFilePicker.css";

const pdfType = "application/pdf";
const imageAccept = CONTRACT_DOCUMENT_ACCEPT.split(",")
  .filter((type) => type.startsWith("image/"))
  .join(",");
const sizeNumber = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${sizeNumber.format(bytes / 1024)} KiB`;
  return `${sizeNumber.format(bytes / 1024 ** 2)} MiB`;
}

export default function ContractFilePicker({ files, onChange, disabled }) {
  const id = useId();
  const addInput = useRef(null);
  const addButton = useRef(null);
  const replaceInput = useRef(null);
  const replaceIndex = useRef(null);
  const firstReplaceButton = useRef(null);
  const [error, setError] = useState("");
  const hasPdf = files[0]?.type === pdfType;
  const description = error ? `${id}-hint ${id}-error` : `${id}-hint`;

  function selectFiles(event, index = null) {
    const selected = Array.from(event.currentTarget.files);
    event.currentTarget.value = "";
    if (!selected.length) return;

    const next =
      index === null
        ? [...files, ...selected]
        : files.map((file, position) => (position === index ? selected[0] : file));
    const problem = validateContractFiles(next);
    if (problem) {
      const actionError = index === null ? "Không thể thêm tệp." : "Không thể đổi tệp.";
      setError(`${actionError} ${problem}`);
      return;
    }

    setError("");
    onChange(next);
    if (index === null && next[0].type === pdfType) {
      requestAnimationFrame(() => firstReplaceButton.current?.focus());
    }
  }

  function removeFile(index) {
    setError("");
    onChange(files.filter((_, position) => position !== index));
    requestAnimationFrame(() => addButton.current?.focus());
  }

  return (
    <section className="ct-card ct-file-picker" aria-labelledby={`${id}-title`}>
      <div className="ct-file-picker__header">
        <div>
          <h2 id={`${id}-title`}>Ảnh hoặc PDF hợp đồng giấy (tùy chọn)</h2>
          <p id={`${id}-hint`}>
            Chọn nhiều ảnh JPEG, PNG, WebP hoặc một PDF của hợp đồng đã ký.
            Tối đa 10 MiB mỗi tệp.
          </p>
        </div>
        {!hasPdf && (
          <button
            ref={addButton}
            type="button"
            className="contract-button contract-button--secondary"
            disabled={disabled}
            aria-describedby={description}
            onClick={() => addInput.current.click()}
          >
            {files.length ? (
              <Plus size={16} aria-hidden="true" />
            ) : (
              <Paperclip size={16} aria-hidden="true" />
            )}
            {files.length ? "Thêm ảnh" : "Chọn tệp"}
          </button>
        )}
      </div>
      <p className="ct-file-picker__status" role="status">
        {files.length
          ? `Đã chọn ${files.length} tệp`
          : "Bạn có thể đính kèm tệp sau khi lưu bản nháp."}
      </p>
      <input
        ref={addInput}
        type="file"
        accept={files.length ? imageAccept : CONTRACT_DOCUMENT_ACCEPT}
        multiple
        hidden
        disabled={disabled}
        onChange={(event) => selectFiles(event)}
      />
      <input
        ref={replaceInput}
        type="file"
        accept={files.length > 1 ? imageAccept : CONTRACT_DOCUMENT_ACCEPT}
        hidden
        disabled={disabled}
        onChange={(event) => selectFiles(event, replaceIndex.current)}
      />
      {error && (
        <p id={`${id}-error`} className="ct-file-picker__error" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {files.length > 0 && (
        <ul className="ct-file-picker__list" aria-label="Tệp hợp đồng đã chọn">
          {files.map((file, index) => (
            <li className="ct-file-picker__row" key={index}>
              <SelectedFilePreview
                file={file}
                detail={`${file.type === pdfType ? "PDF" : "Ảnh"} · ${formatFileSize(file.size)}`}
              />
              <div className="ct-file-picker__actions">
                <button
                  ref={index === 0 ? firstReplaceButton : null}
                  type="button"
                  className="contract-button contract-button--ghost"
                  disabled={disabled}
                  aria-label={`Đổi tệp ${file.name}`}
                  aria-describedby={description}
                  onClick={() => {
                    replaceIndex.current = index;
                    replaceInput.current.click();
                  }}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  Đổi tệp
                </button>
                <button
                  type="button"
                  className="contract-button contract-button--danger"
                  disabled={disabled}
                  aria-label={`Xóa tệp ${file.name}`}
                  onClick={() => removeFile(index)}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  Xóa
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { billingApi } from "../../../services/api/billingApi";
import {
  computeInvoicePreviewTotal,
  formatDateVN,
  formatMoney,
} from "./earlyExitHelpers";

function formatQty(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(
    num,
  );
}

export default function PriorPeriodReviewModal({
  propertyId,
  contract,
  period,
  existingDraft,
  busy,
  onClose,
  onSaveDraft,
  onIssue,
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [detail, setDetail] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!period) return;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [period, busy, onClose]);

  useEffect(() => {
    if (!period) return;
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setPreview(null);
    setDetail(null);

    const task = existingDraft?.id
      ? billingApi.invoice(existingDraft.id, controller.signal).then((res) => {
          if (active) setDetail(res);
        })
      : billingApi
          .preview(propertyId, {
            contractId: contract.id,
            year: period.year,
            month: period.month,
          })
          .then((res) => {
            if (active) setPreview(res);
          });

    task
      .catch((cause) => {
        if (!active || cause.name === "AbortError") return;
        setError(
          cause.message ||
            `Không tải được bảng kê hóa đơn tháng ${period.month}/${period.year}.`,
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    propertyId,
    contract?.id,
    period?.year,
    period?.month,
    existingDraft?.id,
    reloadTick,
  ]);

  if (!period) return null;

  const isDraft = Boolean(existingDraft?.id);
  const items = detail?.items || preview?.items || [];
  const totalAmount = computeInvoicePreviewTotal({ detail, preview });
  const dueDate = detail?.summary?.dueDate || preview?.dueDate;
  const invoiceCode = detail?.summary?.code || existingDraft?.code;
  const ready =
    !loading && !error && (isDraft ? Boolean(detail) : Boolean(preview));
  const meterMonth = `${period.year}-${String(period.month).padStart(2, "0")}`;
  const readings = [
    ["Điện", preview?.electricityReading, "kWh"],
    ["Nước", preview?.waterReading, "m³"],
  ].filter(([, reading]) => Boolean(reading));

  async function handleSaveDraft() {
    if (!preview || busy) return;
    await onSaveDraft({ period, previewVersion: preview.version });
  }

  async function handleConfirmIssue() {
    if (!ready || busy) return;
    const ok = isDraft
      ? await onIssue({
          period,
          draftId: existingDraft.id,
          reviewVersion: detail?.reviewVersion,
        })
      : await onIssue({ period, previewVersion: preview?.version });
    if (ok) onClose();
  }

  return (
    <div
      className="ee-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="ee-dialog ee-dialog--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ee-prior-review-title"
      >
        <header className="ee-dialog__header">
          <div>
            <h2 id="ee-prior-review-title">
              Rà soát hóa đơn tháng {period.month}/{period.year}
            </h2>
            <p className="ee-dialog__sub">
              Phòng {contract.roomNumber} · HĐ {contract.contractCode}
            </p>
          </div>
          <button
            type="button"
            className="contract-icon-button"
            onClick={onClose}
            disabled={busy}
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </header>

        <div className="ee-dialog__body">
          {loading && (
            <p role="status" className="ee-text-muted">
              Đang tải bảng kê hóa đơn tháng {period.month}/{period.year}…
            </p>
          )}

          {error && (
            <div
              className="ee-alert ee-alert--danger ee-alert--compact"
              role="alert"
            >
              <div>
                <p style={{ margin: 0 }}>{error}</p>
                <p className="ee-inline-note" style={{ marginTop: 6 }}>
                  Kiểm tra lại{" "}
                  <a
                    href={`#/landlord/utilities/${propertyId}/meters/${meterMonth}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    chỉ số điện nước kỳ {period.month}/{period.year}
                  </a>{" "}
                  hoặc{" "}
                  <a
                    href={`#/landlord/billing/rooms/${propertyId}/${contract.roomId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    trang hóa đơn của phòng
                  </a>
                  .
                </p>
              </div>
              <button
                type="button"
                className="contract-button contract-button--ghost ee-btn-compact"
                disabled={busy}
                onClick={() => setReloadTick((v) => v + 1)}
              >
                Thử lại
              </button>
            </div>
          )}

          {ready && (
            <>
              <div className="ee-receipt">
                <div className="ee-receipt__head">
                  <div className="ee-receipt__meta">
                    <strong>
                      {invoiceCode
                        ? `Hóa đơn ${invoiceCode}`
                        : `Xem trước hóa đơn tháng ${period.month}/${period.year}`}
                    </strong>
                    {dueDate && (
                      <span>Hạn thanh toán: {formatDateVN(dueDate)}</span>
                    )}
                  </div>
                  <span className="ee-invoice__tag ee-invoice__tag--draft">
                    {isDraft ? "Bản nháp" : "Chưa lưu nháp"}
                  </span>
                </div>

                {readings.length > 0 && (
                  <div className="ee-review-meters">
                    {readings.map(([label, reading, unit]) => (
                      <div key={label} className="ee-review-meters__item">
                        <span>{label}:</span>{" "}
                        <strong>
                          {formatQty(reading.previousValue)} →{" "}
                          {formatQty(reading.currentValue)}
                        </strong>{" "}
                        <span className="ee-text-muted">
                          (
                          {formatQty(
                            reading.usage ??
                              Number(reading.currentValue) -
                                Number(reading.previousValue),
                          )}{" "}
                          {unit})
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <table className="ee-receipt__table">
                  <thead>
                    <tr>
                      <th>Khoản mục</th>
                      <th className="is-num">SL</th>
                      <th className="is-num">Đơn giá</th>
                      <th className="is-num">Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.length > 0 ? (
                      items.map((row, idx) => (
                        <tr key={row.id || `${row.type}-${idx}`}>
                          <td>{row.description}</td>
                          <td className="is-num">
                            {formatQty(row.quantity ?? 1)}
                          </td>
                          <td className="is-num">
                            {row.unitPrice != null
                              ? formatMoney(row.unitPrice)
                              : "—"}
                          </td>
                          <td className="is-num">
                            <strong>{formatMoney(row.amount)}</strong>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="ee-text-muted">
                          Không có khoản mục nào trong kỳ này.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>

                <div className="ee-receipt__foot">
                  <span>
                    Tổng hóa đơn tháng {period.month}/{period.year}
                  </span>
                  <span>{formatMoney(totalAmount)}</span>
                </div>
              </div>

              <div className="ee-review-links">
                {isDraft ? (
                  <a
                    href={`#/landlord/billing/${existingDraft.id}`}
                    className="ee-text-link ee-review-link"
                    onClick={onClose}
                  >
                    Mở trang chi tiết hóa đơn để chỉnh sửa khoản mục
                  </a>
                ) : (
                  <a
                    href={`#/landlord/billing/rooms/${propertyId}/${contract.roomId}`}
                    className="ee-text-link ee-review-link"
                    onClick={onClose}
                  >
                    Mở trang hóa đơn của phòng
                  </a>
                )}
              </div>
            </>
          )}

          <div className="ee-dialog__actions">
            <button
              type="button"
              className="contract-button contract-button--ghost"
              disabled={busy}
              onClick={onClose}
            >
              Đóng
            </button>
            {ready && !isDraft && (
              <button
                type="button"
                className="contract-button contract-button--secondary"
                disabled={busy}
                onClick={handleSaveDraft}
              >
                Lưu nháp
              </button>
            )}
            <button
              type="button"
              className="contract-button contract-button--primary"
              disabled={busy || !ready}
              onClick={handleConfirmIssue}
            >
              {busy
                ? "Đang xử lý…"
                : isDraft
                  ? "Phát hành hóa đơn"
                  : "Xác nhận phát hành"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

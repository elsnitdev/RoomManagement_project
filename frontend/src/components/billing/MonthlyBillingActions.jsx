import { useState } from "react";
import { billingApi } from "../../services/api/billingApi";
import { useConfirmDialog } from "../common/ConfirmDialog";

const money = (value) => new Intl.NumberFormat("vi-VN", {
  style: "currency", currency: "VND", maximumFractionDigits: 2,
}).format(value);

export default function MonthlyBillingActions({
  propertyId,
  month,
  work,
  loading,
  onChanged,
  onOpenInvoice,
}) {
  const { confirm, confirmDialog } = useConfirmDialog();
  const [busy, setBusy] = useState(false);
  const [reviews, setReviews] = useState({});
  const [selected, setSelected] = useState([]);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const drafts = work.filter((item) => item.status === "Draft" && item.invoiceId);
  const reviewed = drafts.filter((item) => reviews[item.invoiceId]?.reviewVersion);
  const approved = reviewed.filter((item) => selected.includes(item.invoiceId));
  const [year, billingMonth] = month.split("-").map(Number);
  const period = { year, month: billingMonth };

  async function run(request, onSuccess) {
    setBusy(true);
    setError("");
    try {
      onSuccess(await request());
    } catch (cause) {
      setError(cause.message || "Không thể xử lý hóa đơn. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  function showResults(results, successStatus, successLabel) {
    const byContract = new Map(work.map((item) => [item.contractId, item]));
    const byInvoice = new Map(work.map((item) => [item.invoiceId, item]));
    const created = results.filter((item) => item.status === successStatus).length;
    const existing = results.filter((item) => item.status === "AlreadyExists").length;
    const issues = results.filter((item) => item.status === "NeedsReview" || item.status === "Retry");
    setReport({
      summary: [`${successLabel} ${created} hóa đơn`, existing ? `${existing} đã có hóa đơn` : "",
        issues.length ? `${issues.length} cần xử lý` : ""].filter(Boolean).join(" · "),
      issues: issues.map((item) => ({
        id: item.invoiceId || item.contractId,
        room: (byInvoice.get(item.invoiceId) || byContract.get(item.contractId))?.roomNumber,
        message: item.message,
      })),
    });
    onChanged();
  }

  async function issue() {
    const ok = await confirm({
      title: "Phát hành hóa đơn hàng loạt",
      message: `Phát hành ${approved.length} hóa đơn đã chọn? Người thuê sẽ nhận được thông báo.`,
      confirmLabel: "Phát hành",
      tone: "primary",
    });
    if (!ok) return;
    const invoices = approved.map(({ invoiceId }) => ({ invoiceId, version: reviews[invoiceId].reviewVersion }));
    run(() => billingApi.issueMonth(propertyId, { ...period, invoices }), (results) => {
      setSelected([]);
      setReviews({});
      showResults(results, "Issued", "Đã phát hành");
    });
  }

  async function closeMonthAndCreateDrafts() {
    const ok = await confirm({
      title: "Chốt kỳ và tạo hóa đơn nháp",
      message: `Chốt kỳ tháng ${billingMonth}/${year} và tạo hóa đơn nháp cho các phòng chưa có hóa đơn?`,
      confirmLabel: "Chốt kỳ & tạo nháp",
      tone: "primary",
    });
    if (!ok) return;
    run(() => billingApi.closeMonth(propertyId, period),
      (results) => showResults(results, "DraftCreated", "Đã tạo nháp"));
  }

  async function loadReviews() {
    await run(async () => {
      const pending = drafts.filter((item) => !reviews[item.invoiceId]);
      const loaded = {};
      let failed = 0;
      for (let index = 0; index < pending.length; index += 8) {
        const batch = pending.slice(index, index + 8);
        const results = await Promise.allSettled(batch.map(({ invoiceId }) => billingApi.invoice(invoiceId)));
        results.forEach((result, offset) => {
          if (result.status === "fulfilled" && result.value.reviewVersion) {
            loaded[batch[offset].invoiceId] = result.value;
          } else {
            failed += 1;
          }
        });
      }
      return { loaded, failed };
    }, ({ loaded, failed }) => {
      setReviews((current) => ({ ...current, ...loaded }));
      if (failed) {
        setError(`Không tải được ${failed} hóa đơn nháp. Hãy thử lại.`);
        onChanged();
      }
    });
  }

  return (
    <div>
      <div className="bill-actions">
        <button type="button" className="bill-button bill-button--primary"
          disabled={busy || loading || !month || !work.some((item) => !item.invoiceId)}
          onClick={closeMonthAndCreateDrafts}>
          Chốt kỳ và tạo nháp
        </button>
      </div>
      {error && <p className="bill-error" role="alert">{error}</p>}
      {report && (
        <div className="bill-draft-report" role="status">
          <p className="bill-draft-report__summary">{report.summary}</p>
          {!!report.issues.length && (
            <ul className="bill-draft-report__issues">
              {report.issues.map((item) => (
                <li key={item.id}>
                  {item.room ? <strong>Phòng {item.room}: </strong> : null}
                  {item.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!!drafts.length && (
        <details className="bill-secondary-work bill-draft-review">
          <summary className="bill-draft-review__summary">
            <span>{drafts.length} hóa đơn nháp chờ duyệt</span>
            {approved.length > 0 && (
              <span className="bill-pill-badge">
                Đã chọn {approved.length}/{drafts.length}
              </span>
            )}
          </summary>

          <div className="bill-draft-review__body">
            <div className="bill-actions bill-draft-review__toolbar">
              {reviewed.length < drafts.length && (
                <button
                  type="button"
                  className="bill-button bill-button--secondary bill-btn-compact"
                  disabled={busy}
                  onClick={loadReviews}
                >
                  Tải các khoản tiền để duyệt
                </button>
              )}
              {!!reviewed.length && (
                <button
                  type="button"
                  className="bill-button bill-button--secondary bill-btn-compact"
                  disabled={busy}
                  onClick={() =>
                    setSelected(
                      approved.length === Math.min(reviewed.length, 100)
                        ? []
                        : reviewed.slice(0, 100).map(({ invoiceId }) => invoiceId),
                    )
                  }
                >
                  {approved.length === Math.min(reviewed.length, 100)
                    ? "Bỏ chọn tất cả"
                    : reviewed.length > 100
                      ? "Chọn 100 hóa đơn đầu tiên"
                      : "Chọn tất cả đã tải"}
                </button>
              )}
            </div>

            <ul className="bill-action-list bill-draft-list">
              {drafts.map(({ invoiceId, roomNumber, contractCode }) => {
                const review = reviews[invoiceId];
                const isSelected = selected.includes(invoiceId);
                return (
                  <li
                    key={invoiceId}
                    className={`bill-card bill-draft-card${isSelected ? " is-selected" : ""}${onOpenInvoice ? " bill-draft-card--clickable" : ""}`}
                    onClick={(event) => {
                      if (!onOpenInvoice) return;
                      if (event.target.closest("button, input, label, a")) return;
                      onOpenInvoice(invoiceId);
                    }}
                  >
                    <div className="bill-draft-card__head">
                      <div className="bill-draft-card__title">
                        {onOpenInvoice ? (
                          <button
                            type="button"
                            className="bill-draft-card__title-btn"
                            onClick={() => onOpenInvoice(invoiceId)}
                            title={`Mở chi tiết hóa đơn phòng ${roomNumber}`}
                          >
                            Phòng {roomNumber}
                          </button>
                        ) : (
                          <strong>Phòng {roomNumber}</strong>
                        )}
                        {contractCode && (
                          <span className="bill-draft-card__code">
                            {contractCode}
                          </span>
                        )}
                      </div>
                      {review ? (
                        <div className="bill-draft-card__summary">
                          <strong className="bill-amount-tabular">
                            {money(review.summary.baseTotal)}
                          </strong>
                          <small>Hạn {review.summary.dueDate}</small>
                        </div>
                      ) : (
                        <div className="bill-draft-card__head-actions">
                          <button
                            type="button"
                            className="bill-button bill-button--ghost bill-btn-compact"
                            disabled={busy}
                            onClick={() =>
                              run(
                                () => billingApi.invoice(invoiceId),
                                (detail) => {
                                  if (!detail.reviewVersion) {
                                    setError(
                                      "Hóa đơn đã đổi trạng thái. Danh sách đang được cập nhật.",
                                    );
                                    onChanged();
                                    return;
                                  }
                                  setReviews((current) => ({
                                    ...current,
                                    [invoiceId]: detail,
                                  }));
                                },
                              )
                            }
                          >
                            Xem các khoản tiền
                          </button>
                          {onOpenInvoice && (
                            <button
                              type="button"
                              className="bill-draft-card__open-link"
                              onClick={() => onOpenInvoice(invoiceId)}
                            >
                              Mở hóa đơn →
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {review && (
                      <>
                        <ul className="bill-draft-card__items">
                          {review.items.map((item) => (
                            <li key={item.id}>
                              <span>{item.description}</span>
                              <strong className="bill-amount-tabular">
                                {money(item.amount)}
                              </strong>
                            </li>
                          ))}
                        </ul>

                        <div className="bill-draft-card__foot">
                          <label className="bill-draft-card__check">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              disabled={
                                busy || (!isSelected && approved.length >= 100)
                              }
                              onChange={(event) =>
                                setSelected(
                                  event.target.checked
                                    ? [...selected, invoiceId]
                                    : selected.filter((id) => id !== invoiceId),
                                )
                              }
                            />
                            <span>Chọn phát hành hóa đơn phòng {roomNumber}</span>
                          </label>
                          {onOpenInvoice && (
                            <button
                              type="button"
                              className="bill-draft-card__open-link"
                              onClick={() => onOpenInvoice(invoiceId)}
                            >
                              Mở hóa đơn →
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="bill-draft-review__footer">
              <span className="bill-draft-review__count">
                Đã chọn <strong>{approved.length}</strong> / {drafts.length} hóa đơn nháp
              </span>
              <button
                type="button"
                className="bill-button bill-button--primary"
                disabled={busy || loading || !approved.length}
                onClick={issue}
              >
                Phát hành {approved.length || ""} hóa đơn đã chọn
              </button>
            </div>
          </div>
        </details>
      )}
      {confirmDialog}
    </div>
  );
}

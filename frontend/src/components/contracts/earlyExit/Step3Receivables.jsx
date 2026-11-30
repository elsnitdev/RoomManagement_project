import { useState } from "react";
import { EvidenceSelector } from "../../billing/PaymentEvidence";
import { formatMoney, formatSignedMoney } from "./earlyExitHelpers";

const WAIVE_REASONS = [
  "Thỏa thuận miễn phần còn lại khi trả phòng sớm",
  "Khách không thanh toán — chốt xóa nợ để đóng hợp đồng",
];

export default function Step3Receivables({
  propertyId,
  contract,
  overview,
  invoices,
  invoiceDetails,
  held,
  outstanding,
  missingMonthlyPeriods,
  allowed,
  busy,
  pendingPaymentUpload,
  onRetryPaymentUpload,
  onAutoApplyDeposit,
  onApplyDeposit,
  onRecordPayment,
  onAddAdjustment,
  onWaiveAllRemaining,
  onPauseWaiting,
  onProceedCloseWithDebt,
  onBack,
  onNext,
  onRefresh,
  onOpenInvoice,
}) {
  const [openAction, setOpenAction] = useState(null);
  const [depAmount, setDepAmount] = useState("");
  const [depReason, setDepReason] = useState(
    "Cấn trừ cọc khi tất toán hợp đồng",
  );
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("BankTransfer");
  const [payTxCode, setPayTxCode] = useState("");
  const [payEvidence, setPayEvidence] = useState(null);
  const [adjType, setAdjType] = useState("Discount");
  const [adjAmount, setAdjAmount] = useState("");
  const [adjReason, setAdjReason] = useState("");

  const [showWaive, setShowWaive] = useState(false);
  const [waiveReason, setWaiveReason] = useState(WAIVE_REASONS[0]);

  const activeInvoices = invoices.filter(
    (row) =>
      ["Draft", "Issued"].includes(row.status) &&
      (row.type !== "Deposit" ||
        (row.status === "Issued" && Number(row.amountDue) > 0)),
  );
  const allCleared = allowed("CompleteSettlement");
  const canDefer = allowed("CompleteSettlementWithDebt");
  const financialBlockers = overview?.financialBlockers || [];

  function toggleAction(inv, kind) {
    if (openAction?.invoiceId === inv.id && openAction?.kind === kind) {
      setOpenAction(null);
      return;
    }
    const due = Number(inv.amountDue || 0);
    setOpenAction({ invoiceId: inv.id, kind });
    if (kind === "deposit") {
      setDepAmount(String(Math.max(0, Math.min(held, due))));
      setDepReason("Cấn trừ cọc khi tất toán hợp đồng");
    } else if (kind === "payment") {
      setPayAmount(String(due));
      setPayMethod("BankTransfer");
      setPayTxCode("");
      setPayEvidence(null);
    } else if (kind === "adjust") {
      setAdjType("Discount");
      setAdjAmount(inv.type === "Deposit" ? String(due) : "");
      setAdjReason(
        inv.type === "Deposit"
          ? "Miễn trừ tiền cọc chưa thu khi tất toán hợp đồng"
          : "",
      );
    }
  }

  async function handleDepositSubmit(event, inv) {
    event.preventDefault();
    const ok = await onApplyDeposit(
      inv.id,
      Number(depAmount),
      depReason.trim(),
    );
    if (ok) setOpenAction(null);
  }

  async function handlePaymentSubmit(event, inv) {
    event.preventDefault();
    const ok = await onRecordPayment(inv, {
      amount: Number(payAmount),
      method: payMethod,
      transactionCode:
        payMethod === "BankTransfer" ? payTxCode.trim() || null : null,
      evidence: payEvidence,
    });
    if (ok) {
      setPayEvidence(null);
      setOpenAction(null);
    }
  }

  async function handleAdjustSubmit(event, inv) {
    event.preventDefault();
    const ok = await onAddAdjustment(inv, {
      type: adjType,
      amount: Number(adjAmount),
      reason: adjReason.trim(),
    });
    if (ok) setOpenAction(null);
  }

  async function handleWaiveSubmit(event) {
    event.preventDefault();
    if (!waiveReason.trim()) return;
    const ok = await onWaiveAllRemaining(waiveReason.trim());
    if (ok) setShowWaive(false);
  }

  return (
    <div className="ee-card">
      <div className="ee-card__head">
        <div>
          <h3>3. Thu công nợ và cấn trừ tiền cọc</h3>
          <p>
            Đối soát từng hóa đơn còn phải thu bằng cách cấn trừ tiền cọc hoặc
            ghi nhận thanh toán.
          </p>
        </div>
        {outstanding > 0 && held > 0 && allowed("ApplyDeposit") && (
          <button
            type="button"
            className="contract-button contract-button--secondary"
            disabled={busy}
            onClick={onAutoApplyDeposit}
          >
            Cấn trừ cọc tự động
          </button>
        )}
      </div>

      <p>
        Còn phải thu <strong>{formatMoney(outstanding)}</strong> · Tiền dư phải
        hoàn <strong>{formatMoney(overview?.creditToRefund ?? 0)}</strong> · Chờ
        duyệt <strong>{overview?.pendingPaymentCount ?? 0} khoản</strong>
      </p>
      {financialBlockers.length > 0 && (
        <div className="ee-alert ee-alert--danger">
          <div>
            <strong>
              Xử lý hoàn tiền dư và duyệt các khoản thanh toán trước khi đóng
              hợp đồng.
            </strong>
            <ul>
              {financialBlockers.map((blocker) => (
                <li key={blocker.invoiceId}>
                  <button
                    type="button"
                    className="ee-link-btn"
                    onClick={() => onOpenInvoice(blocker.invoiceId)}
                  >
                    {blocker.invoiceCode}
                  </button>
                  {blocker.creditToRefund > 0 &&
                    ` · Phải hoàn ${formatMoney(blocker.creditToRefund)}`}
                  {blocker.pendingPaymentCount > 0 &&
                    ` · ${blocker.pendingPaymentCount} khoản chờ duyệt`}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {allCleared && (
        <div className="ee-alert ee-alert--success">
          <span>
            <strong>Công nợ đã thanh toán đủ (0 ₫).</strong> Tiền cọc còn giữ:{" "}
            <strong className="ee-num">{formatMoney(held)}</strong>.
          </span>
          <button
            type="button"
            className="contract-button contract-button--primary"
            onClick={onNext}
          >
            Sang bước chốt hợp đồng
          </button>
        </div>
      )}

      {missingMonthlyPeriods.length > 0 && (
        <div className="ee-alert ee-alert--danger">
          <span>
            <strong>Còn kỳ chưa phát hành hóa đơn:</strong>{" "}
            {missingMonthlyPeriods.join(", ")}. Quay lại bước 2 hoặc mở{" "}
            <a
              href={`#/landlord/billing/rooms/${propertyId}/${contract.roomId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="ee-text-link"
            >
              trang hóa đơn của phòng
            </a>
            .
          </span>
          <button
            type="button"
            className="contract-button contract-button--ghost"
            onClick={onBack}
          >
            Về bước 2
          </button>
        </div>
      )}

      {pendingPaymentUpload && (
        <div className="ee-alert ee-alert--warn">
          <span>
            Thanh toán đã được lưu nhưng ảnh chứng từ chưa tải lên. Hãy thử tải
            lại ảnh.
          </span>
          <button
            type="button"
            className="contract-button contract-button--secondary"
            disabled={busy}
            onClick={onRetryPaymentUpload}
          >
            Tải lại ảnh chứng từ
          </button>
        </div>
      )}

      {activeInvoices.length === 0 ? (
        <p className="ee-text-muted">
          Chưa có hóa đơn nào trong hồ sơ tất toán.
        </p>
      ) : (
        <div className="ee-invoice-list">
          {activeInvoices.map((inv) => {
            const eff = Number(inv.effectiveTotal ?? inv.baseTotal ?? 0);
            const paid =
              Number(inv.totalPaid || 0) - Number(inv.totalRefunded || 0);
            const depApplied = Number(inv.totalDepositApplied || 0);
            const due =
              inv.status === "Draft"
                ? Number(inv.baseTotal || 0)
                : Number(inv.amountDue || 0);
            const cleared = inv.status === "Issued" && due <= 0;
            const isEligibleDeposit =
              inv.status === "Issued" &&
              ["Monthly", "Damage", "Other"].includes(inv.type) &&
              due > 0;
            const maxDep = Math.max(0, Math.min(held, due));
            const detail = invoiceDetails?.[inv.id];
            const adjustments = detail?.adjustments || [];
            const isOpen = openAction?.invoiceId === inv.id;
            const title =
              inv.type === "Monthly"
                ? `Hóa đơn tháng ${String(inv.billingMonth).padStart(2, "0")}/${inv.billingYear}`
                : inv.type === "Deposit"
                  ? "Hóa đơn tiền đặt cọc (chưa thu đủ)"
                  : inv.type === "Damage"
                    ? "Hóa đơn sửa chữa / hư hỏng"
                    : "Hóa đơn phát sinh khác";

            return (
              <article
                key={inv.id}
                className={`ee-invoice ${cleared ? "ee-invoice--cleared" : ""}`}
              >
                <div className="ee-invoice__head">
                  <div>
                    <div className="ee-invoice__title-row">
                      <strong>{inv.code}</strong>
                      <span className="ee-invoice__type">· {title}</span>
                      <a
                        href={`#/landlord/billing/${inv.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ee-invoice__link"
                      >
                        Xem chi tiết
                      </a>
                    </div>
                    {adjustments.length > 0 && (
                      <p className="ee-invoice__adj">
                        Điều chỉnh:{" "}
                        {adjustments
                          .map(
                            (a) =>
                              `${a.reason} (${formatSignedMoney((a.type === "AdditionalCharge" ? 1 : -1) * Number(a.amount))})`,
                          )
                          .join("; ")}
                      </p>
                    )}
                  </div>
                  <span
                    className={`ee-invoice__tag ${cleared ? "ee-invoice__tag--ok" : inv.status === "Draft" ? "ee-invoice__tag--draft" : "ee-invoice__tag--due"}`}
                  >
                    {cleared
                      ? "Đã thanh toán đủ"
                      : inv.status === "Draft"
                        ? "Bản nháp"
                        : `Còn nợ ${formatMoney(due)}`}
                  </span>
                </div>

                <div className="ee-invoice__metrics">
                  <div className="ee-metric">
                    <span className="ee-metric__label">Thành tiền</span>
                    <span className="ee-metric__value">{formatMoney(eff)}</span>
                  </div>
                  <div className="ee-metric">
                    <span className="ee-metric__label">Đã thu</span>
                    <span
                      className={`ee-metric__value ${paid > 0 ? "ee-text-positive" : ""}`}
                    >
                      {formatMoney(paid)}
                    </span>
                  </div>
                  <div className="ee-metric">
                    <span className="ee-metric__label">Cấn trừ cọc</span>
                    <span
                      className={`ee-metric__value ${depApplied > 0 ? "ee-text-primary" : ""}`}
                    >
                      {formatMoney(depApplied)}
                    </span>
                  </div>
                  <div className="ee-metric">
                    <span className="ee-metric__label">Còn phải thu</span>
                    <span
                      className={`ee-metric__value ${due > 0 ? "ee-text-debt" : "ee-text-positive"}`}
                    >
                      {formatMoney(due)}
                    </span>
                  </div>
                </div>

                {!cleared && inv.status === "Issued" && (
                  <div className="ee-invoice__actions">
                    {allowed("RecordPayment") && (
                      <button
                        type="button"
                        className="contract-button contract-button--primary"
                        disabled={busy || Boolean(pendingPaymentUpload)}
                        onClick={() => toggleAction(inv, "payment")}
                      >
                        Ghi nhận thanh toán
                      </button>
                    )}
                    {isEligibleDeposit && (
                      <button
                        type="button"
                        className="contract-button contract-button--secondary"
                        disabled={busy || held <= 0 || !allowed("ApplyDeposit")}
                        onClick={() => toggleAction(inv, "deposit")}
                      >
                        Cấn trừ cọc{" "}
                        {held > 0
                          ? `(tối đa ${formatMoney(maxDep)})`
                          : "(hết cọc)"}
                      </button>
                    )}
                    <button
                      type="button"
                      className={
                        inv.type === "Deposit"
                          ? "contract-button contract-button--secondary"
                          : "contract-button contract-button--ghost"
                      }
                      disabled={busy}
                      onClick={() => toggleAction(inv, "adjust")}
                    >
                      {inv.type === "Deposit"
                        ? "Miễn trừ nợ cọc"
                        : "Phụ thu / Giảm trừ"}
                    </button>
                  </div>
                )}

                {isOpen && openAction.kind === "deposit" && (
                  <form
                    className="ee-inline-form"
                    onSubmit={(e) => handleDepositSubmit(e, inv)}
                  >
                    <p className="ee-inline-form__title">
                      Cấn trừ tiền cọc vào {inv.code}
                    </p>
                    <div className="ee-form-2">
                      <label>
                        Số tiền cấn trừ (tối đa {formatMoney(maxDep)})
                        <input
                          type="number"
                          min="0.01"
                          max={maxDep}
                          step="0.01"
                          required
                          value={depAmount}
                          onChange={(e) => setDepAmount(e.target.value)}
                        />
                      </label>
                      <label>
                        Lý do cấn trừ
                        <input
                          maxLength="500"
                          required
                          value={depReason}
                          onChange={(e) => setDepReason(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="ee-inline-form__actions">
                      <button
                        type="button"
                        className="contract-button contract-button--ghost"
                        onClick={() => setOpenAction(null)}
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        className="contract-button contract-button--primary"
                        disabled={busy}
                      >
                        Xác nhận cấn trừ
                      </button>
                    </div>
                  </form>
                )}

                {isOpen && openAction.kind === "payment" && (
                  <form
                    className="ee-inline-form"
                    onSubmit={(e) => handlePaymentSubmit(e, inv)}
                  >
                    <p className="ee-inline-form__title">
                      Ghi nhận thanh toán cho {inv.code}
                    </p>
                    <div className="ee-form-2">
                      <label>
                        Số tiền đã nhận (₫)
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          required
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                        />
                      </label>
                      <label>
                        Phương thức thanh toán
                        <select
                          value={payMethod}
                          onChange={(e) => setPayMethod(e.target.value)}
                        >
                          <option value="BankTransfer">Chuyển khoản</option>
                          <option value="Cash">Tiền mặt</option>
                        </select>
                      </label>
                      {payMethod === "BankTransfer" && (
                        <label className="ee-form-span">
                          Mã giao dịch (nếu có)
                          <input
                            maxLength="150"
                            value={payTxCode}
                            onChange={(e) => setPayTxCode(e.target.value)}
                            placeholder="VD: FT26..."
                          />
                        </label>
                      )}
                    </div>
                    <EvidenceSelector
                      selection={payEvidence}
                      onChange={setPayEvidence}
                      disabled={busy}
                    />
                    <div className="ee-inline-form__actions">
                      <button
                        type="button"
                        className="contract-button contract-button--ghost"
                        onClick={() => setOpenAction(null)}
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        className="contract-button contract-button--primary"
                        disabled={busy}
                      >
                        Lưu thanh toán
                      </button>
                    </div>
                  </form>
                )}

                {isOpen && openAction.kind === "adjust" && (
                  <form
                    className="ee-inline-form"
                    onSubmit={(e) => handleAdjustSubmit(e, inv)}
                  >
                    <p className="ee-inline-form__title">
                      {inv.type === "Deposit"
                        ? `Miễn trừ nợ cọc cho ${inv.code}`
                        : `Điều chỉnh hóa đơn ${inv.code}`}
                    </p>
                    <div className="ee-form-2">
                      <label>
                        Loại điều chỉnh
                        <select
                          value={inv.type === "Deposit" ? "Discount" : adjType}
                          disabled={inv.type === "Deposit"}
                          onChange={(e) => setAdjType(e.target.value)}
                        >
                          <option value="Discount">
                            {inv.type === "Deposit"
                              ? "Miễn trừ nợ cọc"
                              : "Giảm trừ"}
                          </option>
                          {inv.type !== "Deposit" && (
                            <option value="AdditionalCharge">Phụ thu</option>
                          )}
                        </select>
                      </label>
                      <label>
                        Số tiền (₫)
                        <input
                          type="number"
                          min="0.01"
                          max={adjType === "Discount" ? due : undefined}
                          step="0.01"
                          required
                          value={adjAmount}
                          onChange={(e) => setAdjAmount(e.target.value)}
                        />
                      </label>
                      <label className="ee-form-span">
                        Lý do điều chỉnh
                        <input
                          maxLength="255"
                          required
                          value={adjReason}
                          onChange={(e) => setAdjReason(e.target.value)}
                          placeholder="VD: Làm tròn hoặc giảm trừ thỏa thuận..."
                        />
                      </label>
                    </div>
                    <div className="ee-inline-form__actions">
                      <button
                        type="button"
                        className="contract-button contract-button--ghost"
                        onClick={() => setOpenAction(null)}
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        className="contract-button contract-button--primary"
                        disabled={busy}
                      >
                        Lưu điều chỉnh
                      </button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}

      {canDefer && (
        <div className="ee-section">
          <div className="ee-section__head">
            <div>
              <h4 className="ee-section__title">
                Trường hợp khách chưa thanh toán ngay
              </h4>
              <p className="ee-section__sub">
                Chọn hướng xử lý phù hợp với phần công nợ còn lại (
                {formatMoney(outstanding)}).
              </p>
            </div>
          </div>

          <div className="ee-defer-list">
            {/* <div className="ee-defer-row">
              <div className="ee-defer-row__info">
                <strong>Tạm lưu chờ thanh toán</strong>
                <p>Giữ hồ sơ ở trạng thái Chờ tất toán; phòng vẫn tạo được hợp đồng mới sau ngày bàn giao.</p>
              </div>
              <button type="button" className="contract-button contract-button--ghost" disabled={busy} onClick={onPauseWaiting}>
                Chờ khách trả sau
              </button>
            </div> */}

            <div className="ee-defer-row">
              <div className="ee-defer-row__info">
                <strong>
                  Miễn giảm phần nợ còn lại ({formatMoney(outstanding)})
                </strong>
                <p>
                  Ghi nhận giảm trừ kèm lý do để đưa công nợ về 0 ₫ và đóng hợp
                  đồng ngay.
                </p>
              </div>
              <button
                type="button"
                className="contract-button contract-button--secondary"
                disabled={busy}
                onClick={() => setShowWaive((v) => !v)}
              >
                {showWaive ? "Đóng" : "Miễn / Xóa nợ"}
              </button>
            </div>

            <div className="ee-defer-row">
              <div className="ee-defer-row__info">
                <strong>Đóng hợp đồng và giữ nợ treo</strong>
                <p>
                  Chốt tiền cọc và đóng hợp đồng ngay, nhưng vẫn giữ hóa đơn{" "}
                  {formatMoney(outstanding)} để thu hồi về sau.
                </p>
              </div>
              <button
                type="button"
                className="contract-button contract-button--ghost"
                disabled={busy || !allowed("CompleteSettlementWithDebt")}
                onClick={onProceedCloseWithDebt}
              >
                Đóng HĐ kèm nợ treo
              </button>
            </div>
          </div>

          {showWaive && (
            <form className="ee-inline-form" onSubmit={handleWaiveSubmit}>
              <p className="ee-inline-form__title">
                Xác nhận miễn giảm {formatMoney(outstanding)}
              </p>
              <div className="ee-chips">
                {WAIVE_REASONS.map((text) => (
                  <button
                    key={text}
                    type="button"
                    className={`ee-chip ${waiveReason === text ? "is-active" : ""}`}
                    onClick={() => setWaiveReason(text)}
                  >
                    {text}
                  </button>
                ))}
              </div>
              <label>
                Lý do giảm trừ
                <input
                  maxLength="255"
                  required
                  value={waiveReason}
                  onChange={(e) => setWaiveReason(e.target.value)}
                />
              </label>
              <div className="ee-inline-form__actions">
                <button
                  type="button"
                  className="contract-button contract-button--ghost"
                  onClick={() => setShowWaive(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="contract-button contract-button--primary"
                  disabled={busy}
                >
                  Áp dụng giảm trừ
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <div className="ee-actions-bar">
        <div className="ee-actions-group">
          <button
            type="button"
            className="contract-button contract-button--ghost"
            onClick={onBack}
          >
            Quay lại bước 2
          </button>
          <button
            type="button"
            className="contract-button contract-button--ghost"
            disabled={busy}
            onClick={onRefresh}
          >
            Làm mới
          </button>
        </div>
        <button
          type="button"
          className="contract-button contract-button--primary"
          disabled={!allCleared}
          onClick={onNext}
        >
          Tiếp tục sang Chốt hợp đồng
        </button>
      </div>
    </div>
  );
}

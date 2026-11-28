import { useEffect, useState } from 'react'
import { EvidenceSelector } from '../../billing/PaymentEvidence'
import { formatMoney } from './earlyExitHelpers'

export default function Step4DepositClose({
  contract, invoices, held, outstanding, closeWithDebtMode,
  allowed, busy, pendingRefundUpload, onRetryRefundUpload,
  onCancelCloseWithDebt, onCompleteSettlement, onBack,
}) {
  const withDebt = closeWithDebtMode && outstanding > 0
  const [refundMode, setRefundMode] = useState(withDebt && held > 0 ? 'none' : '')
  const [refundInput, setRefundInput] = useState('')
  const [note, setNote] = useState(
    withDebt ? 'Đóng hợp đồng kèm công nợ treo; khách chưa thanh toán kỳ cuối khi bàn giao.' : '',
  )
  const [refundSelection, setRefundSelection] = useState(null)

  useEffect(() => {
    if (withDebt && held > 0 && !refundMode) {
      setRefundMode('none')
    }
  }, [withDebt, held, refundMode])

  const totalApplied = invoices.reduce((sum, row) => sum + Number(row.totalDepositApplied || 0), 0)
  const refundAmount = held <= 0 ? 0 : refundMode === 'full' ? held : refundMode === 'partial' ? Number(refundInput || 0) : 0
  const retainedAmount = Math.max(0, held - refundAmount)
  const needReason = withDebt || (held > 0 && ['partial', 'none'].includes(refundMode))
  const refundValid = held <= 0
    || refundMode === 'full'
    || (refundMode === 'none' && Boolean(note.trim()))
    || (refundMode === 'partial' && /^\d+(?:\.\d{1,2})?$/.test(refundInput) && refundAmount > 0 && refundAmount < held && Boolean(note.trim()))
  const canSubmit = refundValid
    && (!needReason || Boolean(note.trim()))
    && (withDebt ? allowed('CompleteSettlementWithDebt') : allowed('CompleteSettlement'))

  function handleSubmit(event) {
    event.preventDefault()
    if (!canSubmit) return
    const disposition = held > 0
      ? (refundMode === 'full' ? 'Refunded' : refundMode === 'partial' ? 'PartialRefund' : 'Forfeited')
      : (totalApplied > 0 ? 'Offset' : 'NoDeposit')

    onCompleteSettlement({
      depositDisposition: disposition,
      refundAmount: held > 0 ? refundAmount : 0,
      note: note.trim() || null,
      allowUnpaidClose: withDebt,
      refundSelection: held > 0 && refundAmount > 0 ? refundSelection : null,
    })
  }

  return (
    <form className="ee-card" onSubmit={handleSubmit}>
      <div className="ee-card__head">
        <div>
          <h3>4. Quyết toán tiền cọc và đóng hợp đồng</h3>
          <p>Xác nhận số tiền hoàn hoặc giữ lại để lưu bản ghi tất toán cuối cùng.</p>
        </div>
        <span className={`ee-invoice__tag ${withDebt ? 'ee-invoice__tag--due' : 'ee-invoice__tag--ok'}`}>
          {withDebt ? `Kèm nợ treo ${formatMoney(outstanding)}` : 'Đủ điều kiện đóng HĐ'}
        </span>
      </div>

      {withDebt && (
        <div className="ee-alert ee-alert--warn">
          <span>
            <strong>Đang đóng hợp đồng kèm công nợ treo ({formatMoney(outstanding)}).</strong>{' '}
            Hóa đơn còn nợ vẫn giữ trạng thái đã phát hành để tiếp tục theo dõi thu hồi sau khi đóng hợp đồng.
          </span>
          <button type="button" className="contract-button contract-button--ghost" onClick={onCancelCloseWithDebt}>
            Quay lại bước 3
          </button>
        </div>
      )}

      <div className="ee-summary-strip">
        <div className="ee-summary-strip__cell">
          <span className="ee-summary-strip__label">Tiền cọc ban đầu</span>
          <span className="ee-summary-strip__value">{formatMoney(contract.depositAmount)}</span>
        </div>
        <div className="ee-summary-strip__cell">
          <span className="ee-summary-strip__label">Đã cấn trừ hóa đơn</span>
          <span className="ee-summary-strip__value">{formatMoney(totalApplied)}</span>
        </div>
        <div className="ee-summary-strip__cell">
          <span className="ee-summary-strip__label">Cọc còn giữ hiện tại</span>
          <span className="ee-summary-strip__value ee-text-primary">{formatMoney(held)}</span>
        </div>
      </div>

      {held > 0 ? (
        <>
          <div className="ee-field-group">
            <span className="ee-field-group__label">
              Phương án xử lý tiền cọc còn giữ ({formatMoney(held)})
            </span>
            <div className="ee-radio-list">
              <label className={`ee-radio-option ${refundMode === 'full' ? 'is-selected' : ''}`}>
                <input
                  type="radio"
                  name="refundMode"
                  checked={refundMode === 'full'}
                  onChange={() => { setRefundMode('full'); setRefundInput(String(held)) }}
                />
                <span className="ee-radio-option__content">
                  <span className="ee-radio-option__title">Hoàn toàn bộ ({formatMoney(held)})</span>
                  <span className="ee-radio-option__desc">Hoàn đủ số tiền cọc còn lại cho người thuê.</span>
                </span>
              </label>

              <label className={`ee-radio-option ${refundMode === 'partial' ? 'is-selected' : ''}`}>
                <input
                  type="radio"
                  name="refundMode"
                  checked={refundMode === 'partial'}
                  onChange={() => { setRefundMode('partial'); setRefundInput('') }}
                />
                <span className="ee-radio-option__content">
                  <span className="ee-radio-option__title">Hoàn một phần</span>
                  <span className="ee-radio-option__desc">Hoàn một phần và giữ lại phần chênh lệch (cần ghi rõ lý do).</span>
                </span>
              </label>

              <label className={`ee-radio-option ${refundMode === 'none' ? 'is-selected' : ''}`}>
                <input
                  type="radio"
                  name="refundMode"
                  checked={refundMode === 'none'}
                  onChange={() => { setRefundMode('none'); setRefundInput('0'); setRefundSelection(null) }}
                />
                <span className="ee-radio-option__content">
                  <span className="ee-radio-option__title">Giữ toàn bộ tiền cọc</span>
                  <span className="ee-radio-option__desc">Không hoàn cọc theo điều khoản hợp đồng (cần ghi rõ lý do).</span>
                </span>
              </label>
            </div>
          </div>

          {refundMode === 'partial' && (
            <div className="ee-field-group">
              <div className="ee-form-2">
                <label>
                  Số tiền hoàn lại cho khách (₫)
                  <input
                    type="number"
                    min="0.01"
                    max={held - 0.01}
                    step="0.01"
                    required
                    value={refundInput}
                    onChange={e => setRefundInput(e.target.value)}
                  />
                </label>
                <label>
                  Số tiền giữ lại
                  <input type="text" readOnly value={formatMoney(retainedAmount)} />
                </label>
              </div>
            </div>
          )}

          {refundMode && refundAmount > 0 && (
            <div className="ee-evidence-block">
              <p className="ee-evidence-block__hint">
                Chứng từ chuyển khoản hoàn cọc (không bắt buộc ngay, có thể bổ sung sau khi đóng hợp đồng):
              </p>
              <EvidenceSelector selection={refundSelection} onChange={setRefundSelection} disabled={busy} />
            </div>
          )}
        </>
      ) : (
        <div className="ee-alert ee-alert--info">
          <span>
            Tiền cọc còn giữ bằng 0 ₫ — hệ thống tự ghi nhận phương án{' '}
            <strong>{totalApplied > 0 ? 'Đã cấn trừ hết cọc (Offset)' : 'Không có tiền cọc (NoDeposit)'}</strong>.
          </span>
        </div>
      )}

      <label>
        {needReason ? 'Lý do giữ cọc / đóng kèm nợ treo *' : 'Ghi chú (tùy chọn)'}
        <textarea
          rows={3}
          maxLength={1000}
          required={needReason}
          placeholder={needReason ? 'Nhập lý do cụ thể để lưu đối chiếu...' : 'VD: Đã bàn giao đủ chìa khóa và hoàn tất chuyển khoản...'}
          value={note}
          onChange={e => setNote(e.target.value)}
        />
      </label>

      {pendingRefundUpload && (
        <div className="ee-alert ee-alert--warn ee-alert--spaced">
          <span>Hợp đồng đã đóng nhưng ảnh hoàn cọc chưa tải lên được. Hãy thử tải lại ảnh.</span>
          <button type="button" className="contract-button contract-button--secondary" disabled={busy} onClick={onRetryRefundUpload}>
            Tải lại ảnh hoàn cọc
          </button>
        </div>
      )}

      <div className="ee-actions-bar">
        <button type="button" className="contract-button contract-button--ghost" onClick={onBack}>Quay lại bước 3</button>
        <button type="submit" className="contract-button contract-button--primary" disabled={busy || !canSubmit}>
          {busy
            ? 'Đang lưu…'
            : withDebt
              ? `Xác nhận đóng HĐ (kèm nợ ${formatMoney(outstanding)})`
              : 'Xác nhận tất toán và đóng hợp đồng'}
        </button>
      </div>
    </form>
  )
}

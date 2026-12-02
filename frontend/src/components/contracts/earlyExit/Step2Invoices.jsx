import { useState } from 'react'
import PriorPeriodReviewModal from './PriorPeriodReviewModal'
import { EDITABLE_ITEM_TYPES, computeInvoicePreviewTotal, formatDateVN, formatMoney, formatSignedMoney, listContractPeriods, todayVN } from './earlyExitHelpers'

const EXTRA_TYPE_LABELS = {
  Damage: 'Phí sửa chữa / hư hỏng',
  Other: 'Khoản thu khác',
  Discount: 'Giảm trừ',
}

export default function Step2Invoices({
  propertyId, contract, period, handoverOn, invoices = [], missingMonthlyPeriods,
  monthly, currentDetail, currentPreview, previewLoading, previewError,
  oneOffs, allowed, busy,
  onCreateDraft, onAddMonthlyItem, onRemoveMonthlyItem, onCreateOneOff, onCancelOneOff, onIssueDrafts,
  onSavePriorPeriodDraft, onIssuePriorPeriod,
  onBack, onNext, onRefresh,
}) {
  const [showExtra, setShowExtra] = useState(false)
  const [extraMode, setExtraMode] = useState('monthly')
  const [extraType, setExtraType] = useState('Damage')
  const [extraDesc, setExtraDesc] = useState('')
  const [extraAmount, setExtraAmount] = useState('')
  const [oneOffDueDate, setOneOffDueDate] = useState(todayVN)
  const [confirmExtra, setConfirmExtra] = useState(false)
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState(null)
  const [confirmDeleteOneOffId, setConfirmDeleteOneOffId] = useState(null)
  const [reviewingPeriod, setReviewingPeriod] = useState(null)

  const allPeriods = listContractPeriods(contract.startDate, period)
  const finalKey = `${String(period.month).padStart(2, '0')}/${period.year}`
  const missingSet = new Set(missingMonthlyPeriods)
  const findPriorDraft = p => invoices.find(
    r => r.contractId === contract.id && r.type === 'Monthly' && r.billingYear === p.year && r.billingMonth === p.month && r.status === 'Draft',
  )
  const finalIssued = monthly?.status === 'Issued'
  const items = currentDetail?.items || currentPreview?.items || []
  const finalTotal = computeInvoicePreviewTotal({ detail: currentDetail, preview: currentPreview })
  const draftOneOffs = oneOffs.filter(r => r.status === 'Draft')

  const parsedAmount = Number(extraAmount)
  const validExtra = Boolean(extraDesc.trim()) && Number.isFinite(parsedAmount) && parsedAmount > 0
  const signedExtra = extraType === 'Discount' ? -parsedAmount : parsedAmount
  const projectedFinalTotal = validExtra && extraMode === 'monthly' ? finalTotal + signedExtra : finalTotal
  const discountExceedsTotal = validExtra && extraMode === 'monthly' && extraType === 'Discount' && parsedAmount > finalTotal
  const canDeleteMonthlyItems = !finalIssued && Boolean(monthly?.id) && items.some(r => EDITABLE_ITEM_TYPES.includes(r.type))

  function resetExtraForm() {
    setExtraDesc('')
    setExtraAmount('')
    setConfirmExtra(false)
    setShowExtra(false)
  }

  async function handleSubmitExtra(event) {
    event.preventDefault()
    if (!validExtra || discountExceedsTotal) return
    if (!confirmExtra) {
      setConfirmExtra(true)
      return
    }
    const ok = extraMode === 'monthly'
      ? await onAddMonthlyItem({ type: extraType, description: extraDesc.trim(), amount: parsedAmount })
      : await onCreateOneOff({
          type: extraType === 'Damage' ? 'Damage' : 'Other',
          description: extraDesc.trim(),
          amount: parsedAmount,
          dueDate: oneOffDueDate,
        })
    if (ok) {
      resetExtraForm()
    } else {
      setConfirmExtra(false)
    }
  }

  async function handleConfirmRemoveItem(row) {
    const ok = await onRemoveMonthlyItem(row)
    if (ok) setConfirmDeleteItemId(null)
  }

  async function handleConfirmCancelOneOff(row) {
    const ok = await onCancelOneOff(row)
    if (ok) setConfirmDeleteOneOffId(null)
  }

  return (
    <div className="ee-card">
      <div className="ee-card__head">
        <div>
          <h3>2. Rà soát và phát hành hóa đơn cuối</h3>
          <p>Đảm bảo mọi kỳ thuê đều đã lập hóa đơn và chốt khoản mục cho tháng bàn giao.</p>
        </div>
        {!finalIssued && (
          <button
            type="button"
            className="contract-button contract-button--secondary"
            disabled={busy}
            onClick={() => setShowExtra(v => !v)}
          >
            {showExtra ? 'Đóng khung thêm khoản' : 'Thêm phát sinh / giảm trừ'}
          </button>
        )}
      </div>

      <div>
        <div className="ee-section__head">
          <div>
            <h4 className="ee-section__title">Các kỳ hóa đơn hợp đồng</h4>
            <p className="ee-section__sub">Mỗi tháng từ khi bắt đầu thuê đến tháng bàn giao cần có hóa đơn đã phát hành.</p>
          </div>
        </div>
        <div className="ee-periods">
          {allPeriods.map(p => {
            const isFinal = p.key === finalKey
            const isMissing = missingSet.has(p.key)
            const priorDraft = !isFinal && isMissing ? findPriorDraft(p) : null
            const tagCls = isFinal
              ? (finalIssued ? '' : 'ee-period-tag--current')
              : (priorDraft ? 'ee-period-tag--draft' : isMissing ? 'ee-period-tag--missing' : '')
            const dotCls = isFinal
              ? (finalIssued ? 'ee-period-dot--ok' : 'ee-period-dot--current')
              : (priorDraft ? 'ee-period-dot--draft' : isMissing ? 'ee-period-dot--missing' : 'ee-period-dot--ok')
            const statusText = isFinal
              ? (finalIssued ? 'Đã phát hành' : 'Kỳ cuối')
              : (priorDraft ? 'Bản nháp' : isMissing ? 'Thiếu hóa đơn' : 'Đã phát hành')
            return (
              <div key={p.key} className={`ee-period-tag ${tagCls}`}>
                <span className={`ee-period-dot ${dotCls}`} aria-hidden="true" />
                <span>Tháng {p.month}/{p.year}</span>
                <span className="ee-period-status">· {statusText}</span>
                {!isFinal && isMissing && (
                  <button
                    type="button"
                    className="contract-button contract-button--secondary ee-btn-compact"
                    disabled={busy}
                    onClick={() => setReviewingPeriod(p)}
                  >
                    Rà soát &amp; phát hành
                  </button>
                )}
              </div>
            )
          })}
        </div>
        {missingMonthlyPeriods.some(k => k !== finalKey) && (
          <p className="ee-inline-note">
            Nếu kỳ cũ cần kiểm tra thêm dịch vụ hoặc đơn giá, mở{' '}
            <a href={`#/landlord/billing/rooms/${propertyId}/${contract.roomId}`} target="_blank" rel="noopener noreferrer">
              trang hóa đơn của phòng
            </a>.
          </p>
        )}
      </div>

      <div className="ee-section">
        <div className="ee-section__head">
          <div>
            <h4 className="ee-section__title">Bảng kê hóa đơn tháng cuối ({period.month}/{period.year})</h4>
            <p className="ee-section__sub">Tiền phòng theo ngày ở thực tế, điện nước đã chốt và các khoản phát sinh.</p>
          </div>
        </div>

        {previewLoading && <p role="status" className="ee-text-muted">Đang tính hóa đơn tháng cuối…</p>}
        {previewError && (
          <div className="ee-alert ee-alert--danger">
            <span>{previewError}</span>
            <div style={{ display: 'flex', gap: '8px' }}>
              {onBack && (
                <button type="button" className="contract-button contract-button--secondary" onClick={onBack}>
                  Nhập chỉ số điện nước
                </button>
              )}
              <button type="button" className="contract-button contract-button--ghost" onClick={onRefresh}>Thử lại</button>
            </div>
          </div>
        )}

        <div className="ee-receipt">
          <div className="ee-receipt__head">
            <div className="ee-receipt__meta">
              <strong>{monthly ? `Hóa đơn ${monthly.code}` : 'Xem trước hóa đơn cuối'}</strong>
              <span>Ngày bàn giao: {formatDateVN(handoverOn)}</span>
            </div>
            <span className={`ee-invoice__tag ${finalIssued ? 'ee-invoice__tag--ok' : 'ee-invoice__tag--draft'}`}>
              {finalIssued ? 'Đã phát hành' : monthly ? 'Bản nháp' : 'Chưa lưu nháp'}
            </span>
          </div>
          <table className="ee-receipt__table">
            <thead>
              <tr>
                <th>Khoản mục</th>
                <th className="is-num">Thành tiền</th>
                {canDeleteMonthlyItems && <th className="is-num">Thao tác</th>}
              </tr>
            </thead>
            <tbody>
              {items.length ? items.map((row, i) => {
                const editable = !finalIssued && Boolean(monthly?.id) && EDITABLE_ITEM_TYPES.includes(row.type)
                const confirmingDelete = confirmDeleteItemId === row.id
                return (
                  <tr key={row.id || i}>
                    <td>{row.description}</td>
                    <td className="is-num"><strong>{formatMoney(row.amount)}</strong></td>
                    {canDeleteMonthlyItems && (
                      <td className="is-num">
                        {editable ? (
                          confirmingDelete ? (
                            <span className="ee-inline-confirm">
                              <button
                                type="button"
                                className="contract-button contract-button--danger ee-btn-compact"
                                disabled={busy}
                                onClick={() => handleConfirmRemoveItem(row)}
                              >
                                Xác nhận xóa
                              </button>
                              <button
                                type="button"
                                className="contract-button contract-button--ghost ee-btn-compact"
                                disabled={busy}
                                onClick={() => setConfirmDeleteItemId(null)}
                              >
                                Hủy
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="contract-button contract-button--ghost ee-btn-compact ee-btn-danger-text"
                              disabled={busy}
                              onClick={() => setConfirmDeleteItemId(row.id)}
                            >
                              Xóa
                            </button>
                          )
                        ) : '—'}
                      </td>
                    )}
                  </tr>
                )
              }) : (
                <tr>
                  <td colSpan={canDeleteMonthlyItems ? 3 : 2} className="ee-text-muted">Chưa có dữ liệu hóa đơn.</td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="ee-receipt__foot">
            <span>Tổng hóa đơn tháng cuối</span>
            <span>{formatMoney(finalTotal)}</span>
          </div>
        </div>

        {showExtra && !finalIssued && (
          <form className="ee-inline-form" onSubmit={handleSubmitExtra}>
            <p className="ee-inline-form__title">Thêm khoản phát sinh hoặc giảm trừ</p>
            <div className="ee-form-2">
              <label>
                Hình thức ghi nhận
                <select
                  value={extraMode}
                  onChange={e => {
                    setExtraMode(e.target.value)
                    setConfirmExtra(false)
                    if (e.target.value === 'separate' && extraType === 'Discount') setExtraType('Damage')
                  }}
                >
                  <option value="monthly">Gộp vào hóa đơn tháng cuối</option>
                  <option value="separate">Tạo hóa đơn riêng</option>
                </select>
              </label>
              <label>
                Loại khoản
                <select value={extraType} onChange={e => { setExtraType(e.target.value); setConfirmExtra(false) }}>
                  <option value="Damage">Phí sửa chữa / hư hỏng</option>
                  <option value="Other">Khoản thu khác</option>
                  {extraMode === 'monthly' && <option value="Discount">Giảm trừ</option>}
                </select>
              </label>
              <label>
                Số tiền (₫)
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={extraAmount}
                  onChange={e => { setExtraAmount(e.target.value); setConfirmExtra(false) }}
                />
              </label>
              {extraMode === 'separate' ? (
                <label>
                  Hạn thanh toán
                  <input type="date" required value={oneOffDueDate} onChange={e => { setOneOffDueDate(e.target.value); setConfirmExtra(false) }} />
                </label>
              ) : (
                <label>
                  Mô tả khoản mục
                  <input
                    maxLength="255"
                    required
                    value={extraDesc}
                    onChange={e => { setExtraDesc(e.target.value); setConfirmExtra(false) }}
                    placeholder="VD: Thay ổ khóa, vệ sinh phòng..."
                  />
                </label>
              )}
              {extraMode === 'separate' && (
                <label className="ee-form-span">
                  Mô tả khoản mục
                  <input
                    maxLength="255"
                    required
                    value={extraDesc}
                    onChange={e => { setExtraDesc(e.target.value); setConfirmExtra(false) }}
                    placeholder="VD: Thay ổ khóa, vệ sinh phòng..."
                  />
                </label>
              )}
            </div>

            {validExtra && (
              <div className={`ee-extra-preview ${discountExceedsTotal ? 'ee-extra-preview--error' : ''}`}>
                <div className="ee-extra-preview__head">
                  <strong>Xem trước khoản sẽ thêm</strong>
                  <span>{extraMode === 'monthly' ? 'Gộp vào hóa đơn tháng cuối' : 'Hóa đơn phát sinh riêng (Nháp)'}</span>
                </div>
                <div className="ee-extra-preview__row">
                  <span>{EXTRA_TYPE_LABELS[extraType]} · {extraDesc.trim()}</span>
                  <strong className={extraType === 'Discount' ? 'ee-text-positive' : ''}>
                    {formatSignedMoney(signedExtra)}
                  </strong>
                </div>
                {extraMode === 'monthly' ? (
                  <div className="ee-extra-preview__total">
                    <span>Tổng hóa đơn tháng cuối dự kiến ({formatMoney(finalTotal)} {formatSignedMoney(signedExtra)})</span>
                    <strong>{formatMoney(Math.max(0, projectedFinalTotal))}</strong>
                  </div>
                ) : (
                  <div className="ee-extra-preview__total">
                    <span>Hạn thanh toán: {formatDateVN(oneOffDueDate)}</span>
                    <strong>{formatMoney(parsedAmount)}</strong>
                  </div>
                )}
                {discountExceedsTotal && (
                  <p className="ee-extra-preview__warn">
                    Số tiền giảm trừ ({formatMoney(parsedAmount)}) vượt quá tổng hóa đơn tháng cuối ({formatMoney(finalTotal)}).
                  </p>
                )}
              </div>
            )}

            <div className="ee-inline-form__actions">
              {confirmExtra ? (
                <>
                  <span className="ee-inline-confirm__label">Xác nhận thêm khoản này vào hồ sơ tất toán?</span>
                  <button type="button" className="contract-button contract-button--ghost" disabled={busy} onClick={() => setConfirmExtra(false)}>
                    Quay lại sửa
                  </button>
                  <button type="submit" className="contract-button contract-button--primary" disabled={busy || discountExceedsTotal}>
                    Xác nhận lưu
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="contract-button contract-button--ghost" onClick={resetExtraForm}>Hủy</button>
                  <button type="submit" className="contract-button contract-button--primary" disabled={busy || !validExtra || discountExceedsTotal}>
                    Lưu khoản này
                  </button>
                </>
              )}
            </div>
          </form>
        )}

        {oneOffs.length > 0 && (
          <div className="ee-sublist">
            <div className="ee-sublist__head">Hóa đơn phát sinh riêng ({oneOffs.length})</div>
            {oneOffs.map(row => {
              const isDraft = row.status === 'Draft'
              const confirmingDelete = confirmDeleteOneOffId === row.id
              return (
                <div key={row.id} className="ee-sublist__row">
                  <span>
                    <strong>{row.code}</strong> · {row.type === 'Damage' ? 'Sửa chữa' : 'Thu khác'}{' '}
                    <span className="ee-text-muted">({isDraft ? 'Nháp' : 'Đã phát hành'})</span>
                  </span>
                  <div className="ee-sublist__right">
                    <strong>{formatMoney(isDraft ? row.baseTotal : (row.effectiveTotal ?? row.baseTotal))}</strong>
                    {isDraft && (
                      confirmingDelete ? (
                        <span className="ee-inline-confirm">
                          <button
                            type="button"
                            className="contract-button contract-button--danger ee-btn-compact"
                            disabled={busy}
                            onClick={() => handleConfirmCancelOneOff(row)}
                          >
                            Xác nhận xóa
                          </button>
                          <button
                            type="button"
                            className="contract-button contract-button--ghost ee-btn-compact"
                            disabled={busy}
                            onClick={() => setConfirmDeleteOneOffId(null)}
                          >
                            Hủy
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="contract-button contract-button--ghost ee-btn-compact ee-btn-danger-text"
                          disabled={busy}
                          onClick={() => setConfirmDeleteOneOffId(row.id)}
                        >
                          Xóa nháp
                        </button>
                      )
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="ee-actions-bar">
        <button type="button" className="contract-button contract-button--ghost" onClick={onBack}>Quay lại bước 1</button>
        <div className="ee-actions-group">
          {!finalIssued && !monthly && currentPreview && allowed('CreateMonthlyInvoice') && (
            <button type="button" className="contract-button contract-button--ghost" disabled={busy} onClick={onCreateDraft}>
              Lưu nháp
            </button>
          )}
          {(!finalIssued || draftOneOffs.length > 0) ? (
            <button
              type="button"
              className="contract-button contract-button--primary"
              disabled={busy || (!monthly && !currentPreview)}
              onClick={onIssueDrafts}
            >
              Phát hành {draftOneOffs.length > 0 ? `(${(finalIssued ? 0 : 1) + draftOneOffs.length} hóa đơn)` : 'hóa đơn cuối'}
            </button>
          ) : (
            <button type="button" className="contract-button contract-button--primary" onClick={onNext}>
              Tiếp tục sang Thu tiền &amp; cọc
            </button>
          )}
        </div>
      </div>
      <PriorPeriodReviewModal
        propertyId={propertyId}
        contract={contract}
        period={reviewingPeriod}
        existingDraft={reviewingPeriod ? findPriorDraft(reviewingPeriod) : null}
        busy={busy}
        onClose={() => setReviewingPeriod(null)}
        onSaveDraft={onSavePriorPeriodDraft}
        onIssue={onIssuePriorPeriod}
      />
    </div>
  )
}

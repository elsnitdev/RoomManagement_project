import { useState } from 'react'
import { formatDateVN, formatMoney, listContractPeriods, todayVN } from './earlyExitHelpers'

export default function Step2Invoices({
  propertyId, contract, period, handoverOn, missingMonthlyPeriods,
  monthly, currentDetail, currentPreview, previewLoading, previewError,
  oneOffs, allowed, busy,
  onCreateDraft, onAddMonthlyItem, onCreateOneOff, onIssueDrafts, onQuickIssuePriorPeriod,
  onBack, onNext, onRefresh,
}) {
  const [showExtra, setShowExtra] = useState(false)
  const [extraMode, setExtraMode] = useState('monthly')
  const [extraType, setExtraType] = useState('Damage')
  const [extraDesc, setExtraDesc] = useState('')
  const [extraAmount, setExtraAmount] = useState('')
  const [oneOffDueDate, setOneOffDueDate] = useState(todayVN)

  const allPeriods = listContractPeriods(contract.startDate, period)
  const finalKey = `${String(period.month).padStart(2, '0')}/${period.year}`
  const missingSet = new Set(missingMonthlyPeriods)
  const finalIssued = monthly?.status === 'Issued'
  const items = currentDetail?.items || currentPreview?.items || []
  const finalTotal = Number(
    currentDetail?.summary?.effectiveTotal ??
    currentDetail?.summary?.baseTotal ??
    currentPreview?.totalAmount ?? 0,
  )
  const draftOneOffs = oneOffs.filter(r => r.status === 'Draft')

  async function handleSubmitExtra(event) {
    event.preventDefault()
    const amount = Number(extraAmount)
    if (!extraDesc.trim() || !Number.isFinite(amount) || amount <= 0) return
    const ok = extraMode === 'monthly'
      ? await onAddMonthlyItem({ type: extraType, description: extraDesc.trim(), amount })
      : await onCreateOneOff({
          type: extraType === 'Damage' ? 'Damage' : 'Other',
          description: extraDesc.trim(),
          amount,
          dueDate: oneOffDueDate,
        })
    if (ok) {
      setExtraDesc('')
      setExtraAmount('')
      setShowExtra(false)
    }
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
            const tagCls = isFinal
              ? (finalIssued ? '' : 'ee-period-tag--current')
              : (isMissing ? 'ee-period-tag--missing' : '')
            const dotCls = isFinal
              ? (finalIssued ? 'ee-period-dot--ok' : 'ee-period-dot--current')
              : (isMissing ? 'ee-period-dot--missing' : 'ee-period-dot--ok')
            const statusText = isFinal
              ? (finalIssued ? 'Đã phát hành' : 'Kỳ cuối')
              : (isMissing ? 'Thiếu hóa đơn' : 'Đã phát hành')
            return (
              <div key={p.key} className={`ee-period-tag ${tagCls}`}>
                <span className={`ee-period-dot ${dotCls}`} aria-hidden="true" />
                <span>Tháng {p.month}/{p.year}</span>
                <span className="ee-period-status">· {statusText}</span>
                {!isFinal && isMissing && (
                  <button
                    type="button"
                    className="contract-button contract-button--primary ee-btn-compact"
                    disabled={busy}
                    onClick={() => onQuickIssuePriorPeriod(p)}
                  >
                    Lập &amp; phát hành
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
            <button type="button" className="contract-button contract-button--ghost" onClick={onRefresh}>Thử lại</button>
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
              </tr>
            </thead>
            <tbody>
              {items.length ? items.map((row, i) => (
                <tr key={row.id || i}>
                  <td>{row.description}</td>
                  <td className="is-num"><strong>{formatMoney(row.amount)}</strong></td>
                </tr>
              )) : (
                <tr>
                  <td colSpan={2} className="ee-text-muted">Chưa có dữ liệu hóa đơn.</td>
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
                    if (e.target.value === 'separate' && extraType === 'Discount') setExtraType('Damage')
                  }}
                >
                  <option value="monthly">Gộp vào hóa đơn tháng cuối</option>
                  <option value="separate">Tạo hóa đơn riêng</option>
                </select>
              </label>
              <label>
                Loại khoản
                <select value={extraType} onChange={e => setExtraType(e.target.value)}>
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
                  onChange={e => setExtraAmount(e.target.value)}
                />
              </label>
              {extraMode === 'separate' ? (
                <label>
                  Hạn thanh toán
                  <input type="date" required value={oneOffDueDate} onChange={e => setOneOffDueDate(e.target.value)} />
                </label>
              ) : (
                <label>
                  Mô tả khoản mục
                  <input
                    maxLength="255"
                    required
                    value={extraDesc}
                    onChange={e => setExtraDesc(e.target.value)}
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
                    onChange={e => setExtraDesc(e.target.value)}
                    placeholder="VD: Thay ổ khóa, vệ sinh phòng..."
                  />
                </label>
              )}
            </div>
            <div className="ee-inline-form__actions">
              <button type="button" className="contract-button contract-button--ghost" onClick={() => setShowExtra(false)}>Hủy</button>
              <button type="submit" className="contract-button contract-button--primary" disabled={busy}>Lưu khoản này</button>
            </div>
          </form>
        )}

        {oneOffs.length > 0 && (
          <div className="ee-sublist">
            <div className="ee-sublist__head">Hóa đơn phát sinh riêng ({oneOffs.length})</div>
            {oneOffs.map(row => (
              <div key={row.id} className="ee-sublist__row">
                <span>
                  <strong>{row.code}</strong> · {row.type === 'Damage' ? 'Sửa chữa' : 'Thu khác'}{' '}
                  <span className="ee-text-muted">({row.status === 'Draft' ? 'Nháp' : 'Đã phát hành'})</span>
                </span>
                <strong>{formatMoney(row.effectiveTotal ?? row.baseTotal)}</strong>
              </div>
            ))}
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
    </div>
  )
}

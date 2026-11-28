import { useState } from 'react'
import { X } from 'lucide-react'
import './earlyExit.css'

const QUICK_REASONS = [
  'Người thuê chuyển nơi làm việc',
  'Trả phòng sớm theo thỏa thuận',
  'Vi phạm nội quy khu trọ',
]

export default function StartEarlyExitModal({ open, busy, contractCode, onClose, onConfirm }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  if (!open) return null

  async function handleSubmit(event) {
    event.preventDefault()
    if (!reason.trim()) {
      setError('Vui lòng nhập lý do kết thúc sớm.')
      return
    }
    setError('')
    const ok = await onConfirm(reason.trim())
    if (ok !== false) setReason('')
  }

  return (
    <div className="ee-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="ee-dialog" role="dialog" aria-modal="true" aria-labelledby="ee-start-title">
        <header className="ee-dialog__header">
          <h2 id="ee-start-title">Kết thúc sớm hợp đồng {contractCode}</h2>
          <button type="button" className="contract-icon-button" onClick={onClose} disabled={busy} aria-label="Đóng">
            <X size={18} />
          </button>
        </header>
        <form className="ee-dialog__body" onSubmit={handleSubmit}>
          <div className="ee-alert ee-alert--info ee-alert--compact">
            <span>Hợp đồng sẽ chuyển sang <strong>Chờ bàn giao</strong> và gửi thông báo cho người thuê. Phòng vẫn gắn với hợp đồng cho tới khi xác nhận ngày bàn giao.</span>
          </div>
          <div>
            <div className="ee-dialog__label">Chọn nhanh lý do:</div>
            <div className="ee-chips">
              {QUICK_REASONS.map(item => (
                <button
                  key={item}
                  type="button"
                  className={`ee-chip ${reason === item ? 'is-active' : ''}`}
                  onClick={() => { setReason(item); setError('') }}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
          <label>
            Lý do kết thúc sớm
            <textarea
              rows={3}
              maxLength={1000}
              required
              placeholder="Nhập lý do cụ thể..."
              value={reason}
              onChange={e => { setReason(e.target.value); setError('') }}
            />
          </label>
          {error && <p className="contract-message contract-message--error" role="alert">{error}</p>}
          <div className="ee-dialog__actions">
            <button type="button" className="contract-button contract-button--ghost" onClick={onClose} disabled={busy}>Hủy</button>
            <button type="submit" className="contract-button contract-button--primary" disabled={busy}>
              {busy ? 'Đang xử lý…' : 'Xác nhận và mở trang bàn giao'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

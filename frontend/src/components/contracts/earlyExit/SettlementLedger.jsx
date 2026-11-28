import { Check } from 'lucide-react'
import { formatDateVN, formatMoney } from './earlyExitHelpers'

export default function SettlementLedger({ contract, handoverOn, metrics, checklist }) {
  const {
    initialDeposit,
    depositHeld,
    totalReceivable,
    totalPaid,
    totalDepositApplied,
    totalDue,
    projectedNet,
  } = metrics

  let netClass = ''
  let netLabel = 'Chênh lệch dự kiến'
  let netAmount = formatMoney(0)
  let netHint = 'Không phát sinh thu thêm hay hoàn cọc.'

  if (projectedNet > 0) {
    netClass = 'ee-ledger__net--refund'
    netLabel = totalDue <= 0 ? 'Tiền cọc còn lại' : 'Dự kiến hoàn cọc'
    netAmount = formatMoney(projectedNet)
    netHint = totalDue <= 0 ? 'Đã hết công nợ, sẵn sàng chốt cọc.' : 'Sau khi cấn trừ phần còn phải thu.'
  } else if (projectedNet < 0) {
    netClass = 'ee-ledger__net--collect'
    netLabel = 'Khách cần đóng thêm'
    netAmount = formatMoney(Math.abs(projectedNet))
    netHint = 'Công nợ hiện cao hơn tiền cọc đang giữ.'
  }

  return (
    <aside className="ee-ledger" aria-label="Tóm tắt tất toán">
      <div className="ee-ledger__panel">
        <div className="ee-ledger__head">
          <div className="ee-ledger__title">Tóm tắt đối soát</div>
          <div className="ee-ledger__sub">
            Phòng {contract.roomNumber} · Bàn giao {formatDateVN(handoverOn)}
          </div>
        </div>
        <div className="ee-ledger__body">
          <div className="ee-ledger__row">
            <span>Tiền cọc ban đầu</span>
            <strong>{formatMoney(initialDeposit)}</strong>
          </div>
          <div className="ee-ledger__row">
            <span>Cọc đang giữ</span>
            <strong className="ee-text-primary">{formatMoney(depositHeld)}</strong>
          </div>
          <hr className="ee-ledger__divider" />
          <div className="ee-ledger__row">
            <span>Tổng hóa đơn</span>
            <strong>{formatMoney(totalReceivable)}</strong>
          </div>
          <div className="ee-ledger__row">
            <span>Đã thanh toán</span>
            <strong className="ee-text-positive">−{formatMoney(totalPaid)}</strong>
          </div>
          <div className="ee-ledger__row">
            <span>Đã cấn trừ cọc</span>
            <strong className="ee-text-positive">−{formatMoney(totalDepositApplied)}</strong>
          </div>
          <div className="ee-ledger__row ee-ledger__row--total">
            <span>Còn phải thu</span>
            <strong className={totalDue > 0 ? 'ee-text-debt' : 'ee-text-positive'}>
              {formatMoney(totalDue)}
            </strong>
          </div>
          <div className={`ee-ledger__net ${netClass}`}>
            <span className="ee-ledger__net-label">{netLabel}</span>
            <span className="ee-ledger__net-amount">{netAmount}</span>
            <span className="ee-ledger__net-hint">{netHint}</span>
          </div>
        </div>
      </div>

      <div className="ee-checklist-panel">
        <div className="ee-checklist-panel__title">Điều kiện đóng hợp đồng</div>
        <ul className="ee-checklist">
          {checklist.map(item => (
            <li key={item.label}>
              <span className={`ee-dot ${item.done ? 'ee-dot--ok' : item.warn ? 'ee-dot--warn' : 'ee-dot--idle'}`}>
                {item.done ? <Check size={12} /> : item.warn ? '!' : '·'}
              </span>
              <span className={item.done ? 'ee-checklist__text--done' : undefined}>{item.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  )
}

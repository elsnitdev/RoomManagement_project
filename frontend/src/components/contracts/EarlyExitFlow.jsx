import { useEffect, useState } from 'react'
import { ArrowRight, ZoomIn } from 'lucide-react'
import { contractApi } from '../../services/api/contractApi'
import { EvidenceSelector } from '../billing/PaymentEvidence'
import ImageLightbox from '../common/ImageLightbox'
import { formatDateVN, formatMoney } from './earlyExit/earlyExitHelpers'
import './earlyExit/earlyExit.css'

export function SettlementRefundEvidencePanel({ propertyId, contractId }) {
  const [visible, setVisible] = useState(false)
  const [eligible, setEligible] = useState(false)
  const [evidence, setEvidence] = useState(null)
  const [selection, setSelection] = useState(null)
  const [imageUrl, setImageUrl] = useState('')
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    contractApi.settlementRefundEvidence(propertyId, contractId, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setVisible(true)
          setEligible(true)
          setEvidence(result)
          setError('')
        }
      })
      .catch(cause => {
        if (controller.signal.aborted || cause.name === 'AbortError') return
        if (cause.status === 409 && cause.details?.code === 'SETTLEMENT_NO_REFUND') {
          setVisible(false)
          setEligible(false)
        } else {
          setVisible(true)
          setEligible(false)
          setError(cause.message || 'Không tải được chứng từ hoàn cọc.')
        }
      })
    return () => controller.abort()
  }, [propertyId, contractId, revision])

  useEffect(() => {
    if (!evidence?.id) { setImageUrl(''); return }
    const controller = new AbortController()
    let objectUrl = ''
    contractApi.settlementRefundEvidenceContent(propertyId, contractId, evidence.id, controller.signal)
      .then(blob => {
        if (!controller.signal.aborted) {
          objectUrl = URL.createObjectURL(blob)
          setImageUrl(objectUrl)
        }
      })
      .catch(cause => {
        if (!controller.signal.aborted && cause.name !== 'AbortError') {
          setError(cause.message || 'Không mở được ảnh hoàn cọc.')
        }
      })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [propertyId, contractId, evidence?.id])

  async function upload(event) {
    event.preventDefault()
    if (!selection || evidence) return
    setBusy(true); setError('')
    try {
      const uploaded = await contractApi.uploadSettlementRefundEvidence(propertyId, contractId, selection)
      setEvidence(uploaded); setSelection(null); setRevision(value => value + 1)
    } catch (cause) {
      setError(`Chưa tải được ảnh hoàn cọc: ${cause.message}. Có thể thử lại với cùng ảnh.`)
    } finally {
      setBusy(false)
    }
  }

  if (!visible) return null

  return (
    <section className="ct-card ct-refund-evidence-panel">
      <div className="ct-card-title">
        <h2>Chứng từ hoàn cọc</h2>
        <button type="button" className="contract-button contract-button--ghost" onClick={() => setRevision(value => value + 1)} disabled={busy}>
          Làm mới
        </button>
      </div>
      {error && <p className="contract-message contract-message--error" role="alert">{error}</p>}
      {eligible && (evidence ? (
        <div className="ct-refund-evidence-panel__saved">
          {imageUrl ? (
            <div className="ct-refund-evidence-grid">
              <button
                type="button"
                className="ct-refund-evidence-card"
                aria-label={`Xem phóng to chứng từ ${evidence.fileName}`}
                onClick={() => setLightboxOpen(true)}
              >
                <div className="ct-refund-evidence-card__thumb">
                  <img src={imageUrl} alt={`Chứng từ hoàn cọc ${evidence.fileName}`} />
                  <span className="ct-refund-evidence-card__zoom" aria-hidden="true"><ZoomIn size={18} /></span>
                </div>
                <span className="ct-refund-evidence-card__name" title={evidence.fileName}>{evidence.fileName}</span>
              </button>
            </div>
          ) : <p role="status">Đang tải ảnh chứng từ…</p>}
        </div>
      ) : (
        <form onSubmit={upload}>
          <p>Hợp đồng đã tất toán và có khoản hoàn cọc. Tải ảnh chứng từ tại đây nếu lần tải trước chưa thành công.</p>
          <EvidenceSelector selection={selection} onChange={setSelection} disabled={busy} />
          <div className="ct-refund-evidence-panel__actions">
            <button type="submit" className="contract-button contract-button--secondary" disabled={busy || !selection}>
              {busy ? 'Đang tải ảnh…' : 'Lưu ảnh hoàn cọc'}
            </button>
          </div>
        </form>
      ))}
      <ImageLightbox
        items={lightboxOpen && imageUrl && evidence ? [{ src: imageUrl, title: evidence.fileName, downloadName: evidence.fileName }] : []}
        index={lightboxOpen ? 0 : -1}
        onClose={() => setLightboxOpen(false)}
      />
    </section>
  )
}

export default function EarlyExitFlow({ propertyId, contract, navigate }) {
  const isPendingSettlement = contract.status === 'PendingSettlement'
  const outstanding = Number(contract.outstandingAmount || 0)

  return (
    <section className={`ct-card ee-launch-card ${isPendingSettlement && outstanding > 0 ? 'ee-launch-card--debt' : ''}`}>
      <div className="ee-launch-card__body">
        <h2>
          {isPendingSettlement && outstanding > 0
            ? `Đang chờ tất toán · Còn nợ ${formatMoney(outstanding)}`
            : 'Quy trình bàn giao và tất toán'}
        </h2>
        <p>
          {isPendingSettlement
            ? `Đã xác nhận bàn giao ngày ${formatDateVN(contract.handoverOn)}. Phòng đã có thể ký hợp đồng mới từ ngày kế tiếp; mở trang tất toán để đối soát công nợ và quyết toán cọc.`
            : 'Chốt chỉ số điện nước, phát hành hóa đơn cuối và xử lý tiền cọc theo 4 bước.'}
        </p>
      </div>
      <button
        type="button"
        className="contract-button contract-button--primary"
        onClick={() => navigate?.(`landlord/contracts/${propertyId}/${contract.id}/settlement`)}
      >
        {isPendingSettlement ? 'Mở trang tất toán' : 'Mở trang bàn giao & tất toán'}
        <ArrowRight size={15} />
      </button>
    </section>
  )
}

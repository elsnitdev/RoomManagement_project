import { useEffect, useState } from 'react'
import { AlertCircle, ArrowLeft, Check, Printer } from 'lucide-react'
import { billingApi } from '../../../services/api/billingApi'
import { contractApi } from '../../../services/api/contractApi'
import { SettlementRefundEvidencePanel } from '../EarlyExitFlow'
import SettlementLedger from './SettlementLedger'
import Step1Handover from './Step1Handover'
import Step2Invoices from './Step2Invoices'
import Step3Receivables from './Step3Receivables'
import Step4DepositClose from './Step4DepositClose'
import {
  EDITABLE_ITEM_TYPES,
  buildSettlementChecklist,
  clearPendingOneOffKey,
  computeLedgerMetrics,
  dayBefore,
  formatDateVN,
  formatMoney,
  idempotencyKeyForOneOff,
  periodOf,
  todayVN,
} from './earlyExitHelpers'
import './earlyExit.css'

const STATUS_META = {
  Active: ['ee-status--active', 'Đang hiệu lực'],
  PendingMoveOut: ['ee-status--moveout', 'Chờ bàn giao'],
  PendingSettlement: ['ee-status--settlement', 'Chờ tất toán'],
  Expired: ['ee-status--terminated', 'Hết hạn'],
  Terminated: ['ee-status--terminated', 'Đã kết thúc'],
}

const STEPS = [
  { n: 1, title: 'Bàn giao phòng', desc: 'Ngày trả & điện nước' },
  { n: 2, title: 'Hóa đơn cuối', desc: 'Rà soát & phát hành' },
  { n: 3, title: 'Thu tiền & cọc', desc: 'Cấn trừ hoặc thanh toán' },
  { n: 4, title: 'Chốt hợp đồng', desc: 'Quyết toán tiền cọc' },
]

export default function EarlyExitSettlementPage({ propertyId, contractId, navigate, notify }) {
  const [contract, setContract] = useState(null)
  const [overview, setOverview] = useState(null)
  const [readings, setReadings] = useState([])
  const [rates, setRates] = useState(null)
  const [rateError, setRateError] = useState('')
  const [rateInputs, setRateInputs] = useState({ Electricity: { price: '', unit: '' }, Water: { price: '', unit: '' } })

  const [step, setStep] = useState(0)
  const [handoverOn, setHandoverOn] = useState(todayVN)
  const [prerequisites, setPrerequisites] = useState(null)
  const [entryPrerequisites, setEntryPrerequisites] = useState(null)
  const [monthlyDetail, setMonthlyDetail] = useState(null)
  const [preview, setPreview] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [invoiceDetails, setInvoiceDetails] = useState({})

  const [closeWithDebtMode, setCloseWithDebtMode] = useState(false)
  const [pendingPaymentUpload, setPendingPaymentUpload] = useState(null)
  const [pendingRefundUpload, setPendingRefundUpload] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [toast, setToast] = useState(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 4000)
    return () => window.clearTimeout(timer)
  }, [toast])

  const backToDetail = () => navigate(`landlord/contracts/${propertyId}/${contractId}`)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setRateError('')
    Promise.allSettled([
      contractApi.detail(propertyId, contractId, controller.signal),
      contractApi.settlementOverview(propertyId, contractId, controller.signal),
      contractApi.readings(propertyId, contractId, controller.signal),
      billingApi.rates(propertyId, controller.signal),
    ]).then(([detailRes, overviewRes, readingRes, rateRes]) => {
      if (controller.signal.aborted) return
      if (detailRes.status === 'fulfilled') {
        setContract(detailRes.value)
        if (detailRes.value?.handoverOn) setHandoverOn(detailRes.value.handoverOn)
      } else {
        setError(detailRes.reason?.message || 'Không tải được chi tiết hợp đồng.')
      }
      if (overviewRes.status === 'fulfilled') {
        const ov = overviewRes.value
        setOverview(ov)
        const loadedReadings = readingRes.status === 'fulfilled' ? (readingRes.value || []) : []
        const needsFinalReadings = ov.phase === 'PrepareInvoice' && ov.periodYear && ov.periodMonth && (
          !loadedReadings.some(r => r.type === 'Electricity' && r.year === ov.periodYear && r.month === ov.periodMonth) ||
          !loadedReadings.some(r => r.type === 'Water' && r.year === ov.periodYear && r.month === ov.periodMonth)
        )
        setStep(current => {
          if (ov.contractStatus === 'Terminated' || ov.contractStatus === 'Expired' || ov.phase === 'Closed') return 5
          if (current === 4 && ov.financialBlockers?.length) return 3
          if (ov.phase === 'Handover') return 1
          if (ov.phase === 'PrepareInvoice') {
            if (current === 0) return needsFinalReadings ? 1 : 2
            return current === 1 && !needsFinalReadings ? 2 : current
          }
          if (ov.phase === 'Complete') return current === 0 ? 4 : current
          return current === 0 ? 3 : current
        })
      } else {
        setError(overviewRes.reason?.message || 'Không tải được trạng thái tất toán.')
      }
      if (readingRes.status === 'fulfilled') setReadings(readingRes.value || [])
      if (rateRes.status === 'fulfilled') setRates(rateRes.value || [])
      else setRateError(rateRes.reason?.message || 'Không tải được đơn giá điện nước.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [propertyId, contractId, revision])

  const invoices = overview?.invoices || []
  const contractStatus = overview?.contractStatus || contract?.status
  const pendingMoveOut = contractStatus === 'PendingMoveOut'
  const fallbackPeriod = periodOf((contractStatus === 'PendingSettlement' ? contract?.handoverOn : handoverOn) || todayVN())
  const period = overview?.periodYear && overview?.periodMonth
    ? { year: overview.periodYear, month: overview.periodMonth }
    : fallbackPeriod
  const periodStart = `${period.year}-${String(period.month).padStart(2, '0')}-01`
  const missingMonthlyPeriods = overview?.missingMonthlyPeriods || []
  const outstanding = Number(overview?.outstandingAmount || 0)
  const held = Number(overview?.depositHeld ?? contract?.depositHeld ?? 0)
  const allowed = action => Boolean(overview?.allowedActions?.includes(action))

  const monthly = invoices.find(r => r.id === overview?.finalInvoiceId)
    || invoices.find(r => r.contractId === contractId && r.type === 'Monthly' && r.billingYear === period.year && r.billingMonth === period.month && r.status !== 'Cancelled')
  const oneOffs = invoices.filter(r => ['Damage', 'Other'].includes(r.type) && ['Draft', 'Issued'].includes(r.status))
  const readingFor = type => readings.find(r => r.type === type && r.year === period.year && r.month === period.month)
  const rateFor = type => rates?.find(r => r.type === type && r.effectiveFrom <= periodStart && (!r.effectiveTo || r.effectiveTo >= periodStart))
  const rateEndFor = type => {
    const nextStart = rates?.filter(r => r.type === type && r.effectiveFrom > periodStart).map(r => r.effectiveFrom).sort()[0]
    return nextStart ? dayBefore(nextStart) : null
  }
  const missingRates = rates ? ['Electricity', 'Water'].filter(t => !rateFor(t)) : []

  useEffect(() => {
    if (!contractId || !period.year || !period.month) return
    const controller = new AbortController()
    contractApi.readingPrerequisites(propertyId, contractId, period, controller.signal)
      .then(value => { if (!controller.signal.aborted) setPrerequisites({ value }) })
      .catch(cause => { if (!controller.signal.aborted && cause.name !== 'AbortError') setPrerequisites({ error: cause.message }) })
    return () => controller.abort()
  }, [propertyId, contractId, period.year, period.month, revision])

  const readingPeriod = prerequisites?.value?.missingPeriods?.[0] || period

  useEffect(() => {
    if (!prerequisites?.value) return
    const controller = new AbortController()
    contractApi.readingPrerequisites(propertyId, contractId, readingPeriod, controller.signal)
      .then(value => { if (!controller.signal.aborted) setEntryPrerequisites({ value }) })
      .catch(cause => { if (!controller.signal.aborted && cause.name !== 'AbortError') setEntryPrerequisites({ error: cause.message }) })
    return () => controller.abort()
  }, [propertyId, contractId, readingPeriod.year, readingPeriod.month, prerequisites, revision])

  useEffect(() => {
    if (!monthly?.id) { setMonthlyDetail(null); return }
    const controller = new AbortController()
    billingApi.invoice(monthly.id, controller.signal)
      .then(value => { if (!controller.signal.aborted) setMonthlyDetail(value) })
      .catch(cause => { if (!controller.signal.aborted && cause.name !== 'AbortError') setError(cause.message) })
    return () => controller.abort()
  }, [monthly?.id, revision])

  useEffect(() => {
    setPreview(null)
    setPreviewError('')
    if (step !== 2 || pendingMoveOut || monthly) { setPreviewLoading(false); return }
    if (!readingFor('Electricity') || !readingFor('Water')) {
      setPreviewError('Kỳ này còn thiếu chỉ số điện hoặc nước. Quay lại bước 1 để bổ sung.')
      setPreviewLoading(false)
      return
    }
    if (!rates || missingRates.length) {
      setPreviewError(missingRates.length ? `Thiếu đơn giá điện/nước có hiệu lực ngày ${periodStart}.` : rateError)
      setPreviewLoading(false)
      return
    }
    let active = true
    setPreviewLoading(true)
    billingApi.preview(propertyId, { contractId, ...period })
      .then(value => { if (active) setPreview(value) })
      .catch(cause => { if (active) setPreviewError(cause.message || 'Không thể xem trước hóa đơn cuối.') })
      .finally(() => { if (active) setPreviewLoading(false) })
    return () => { active = false }
  }, [step, pendingMoveOut, monthly?.id, propertyId, contractId, period.year, period.month, readings, rates, rateError])

  useEffect(() => {
    const issuedOrDraft = invoices.filter(r => r.type !== 'Deposit' && ['Draft', 'Issued'].includes(r.status))
    if (!issuedOrDraft.length) { setInvoiceDetails({}); return }
    const controller = new AbortController()
    Promise.allSettled(issuedOrDraft.map(r => billingApi.invoice(r.id, controller.signal)))
      .then(results => {
        if (controller.signal.aborted) return
        const map = {}
        results.forEach((res, idx) => {
          if (res.status === 'fulfilled') map[issuedOrDraft[idx].id] = res.value
        })
        setInvoiceDetails(map)
      })
    return () => controller.abort()
  }, [invoices, revision])

  async function runAction(task, okMessage) {
    setBusy(true); setError(''); setSuccess('')
    try {
      const result = await task()
      if (okMessage) {
        setSuccess(okMessage)
        setToast({ tone: 'success', text: okMessage })
        notify?.(okMessage)
      }
      setRevision(v => v + 1)
      return result ?? true
    } catch (cause) {
      const errMsg = cause.message || 'Không thể hoàn tất thao tác.'
      setError(errMsg)
      setToast({ tone: 'danger', text: errMsg })
      setRevision(v => v + 1)
      return null
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveMissingRate(event, type) {
    event.preventDefault()
    const { price, unit } = rateInputs[type]
    const saved = await runAction(
      () => billingApi.createRate(propertyId, {
        type, unitPrice: Number(price), unit: unit.trim(),
        effectiveFrom: periodStart, effectiveTo: rateEndFor(type),
      }),
      `Đã lưu đơn giá ${type === 'Electricity' ? 'điện' : 'nước'}.`,
    )
    if (saved) setRateInputs(cur => ({ ...cur, [type]: { price: '', unit: '' } }))
  }

  async function handleSavePeriodReadings({ period: targetPeriod, electricity, water }) {
    await runAction(async () => {
      let latestPrereq = entryPrerequisites?.value
      if (electricity) {
        await contractApi.addReading(propertyId, contractId, {
          type: 'Electricity',
          year: targetPeriod.year,
          month: targetPeriod.month,
          previousValue: electricity.previousValue,
          currentValue: electricity.currentValue,
          expectedVersion: latestPrereq?.version,
        })
        if (water) {
          latestPrereq = await contractApi.readingPrerequisites(propertyId, contractId, targetPeriod)
        }
      }
      if (water) {
        await contractApi.addReading(propertyId, contractId, {
          type: 'Water',
          year: targetPeriod.year,
          month: targetPeriod.month,
          previousValue: water.previousValue,
          currentValue: water.currentValue,
          expectedVersion: latestPrereq?.version,
        })
      }
    }, `Đã lưu chỉ số điện nước tháng ${targetPeriod.month}/${targetPeriod.year}.`)
  }

  async function handleConfirmHandover() {
    const ok = await runAction(
      () => contractApi.handover(propertyId, contractId, handoverOn),
      `Đã xác nhận bàn giao ngày ${formatDateVN(handoverOn)}.`,
    )
    if (ok) setStep(2)
  }

  async function handleCreateDraft() {
    return runAction(
      () => billingApi.createMonthly(propertyId, { contractId, ...period, previewVersion: preview?.version }),
      'Đã lưu hóa đơn tháng cuối dạng nháp.',
    )
  }

  async function handleAddMonthlyItem({ type, description, amount }) {
    return Boolean(await runAction(async () => {
      let targetId = monthly?.id
      if (!targetId) {
        const created = await billingApi.createMonthly(propertyId, { contractId, ...period, previewVersion: preview?.version })
        targetId = created.id
      }
      const detail = await billingApi.invoice(targetId)
      const original = detail.items
        .filter(r => EDITABLE_ITEM_TYPES.includes(r.type))
        .map(r => ({ id: r.id, type: r.type, description: r.description, quantity: r.quantity, unitPrice: r.unitPrice }))
      await billingApi.saveDraftItems(targetId, {
        items: [...original, { type, description, quantity: 1, unitPrice: amount }],
      })
    }, 'Đã thêm khoản vào hóa đơn tháng cuối.'))
  }

  async function handleRemoveMonthlyItem(item) {
    if (!monthly?.id) return false
    return Boolean(await runAction(async () => {
      const detail = await billingApi.invoice(monthly.id)
      const remaining = detail.items
        .filter(r => EDITABLE_ITEM_TYPES.includes(r.type) && r.id !== item.id)
        .map(r => ({ id: r.id, type: r.type, description: r.description, quantity: r.quantity, unitPrice: r.unitPrice }))
      await billingApi.saveDraftItems(monthly.id, { items: remaining })
    }, `Đã xóa khoản "${item.description}" khỏi hóa đơn tháng cuối.`))
  }

  async function handleCreateOneOff({ type, description, amount, dueDate }) {
    return Boolean(await runAction(async () => {
      const body = {
        contractId,
        type,
        dueDate,
        note: 'Khoản phát sinh khi bàn giao',
        items: [{ type, description, quantity: 1, unitPrice: amount }],
        source: 'EarlyExitSettlement',
      }
      const key = await idempotencyKeyForOneOff(contractId, body, crypto.randomUUID())
      await billingApi.createOneOff(propertyId, { ...body, idempotencyKey: key })
      clearPendingOneOffKey(contractId)
    }, 'Đã tạo hóa đơn phát sinh riêng dạng nháp.'))
  }

  async function handleCancelOneOff(row) {
    return Boolean(await runAction(
      () => billingApi.cancel(row.id),
      `Đã xóa hóa đơn phát sinh nháp ${row.code}.`,
    ))
  }

  async function handleIssueDrafts() {
    const ok = await runAction(async () => {
      let finalId = monthly?.id
      let finalStatus = monthly?.status
      if (!finalId) {
        const created = await billingApi.createMonthly(propertyId, { contractId, ...period, previewVersion: preview?.version })
        finalId = created.id
        finalStatus = 'Draft'
      }
      if (finalStatus === 'Draft') {
        const fresh = await billingApi.invoice(finalId)
        await billingApi.issue(finalId, fresh.reviewVersion)
      }
      for (const row of oneOffs.filter(r => r.status === 'Draft')) {
        const freshOneOff = await billingApi.invoice(row.id)
        await billingApi.issue(row.id, freshOneOff.reviewVersion)
      }
    }, 'Đã phát hành hóa đơn.')
    if (ok) setStep(3)
  }

  async function handleSavePriorPeriodDraft({ period: targetPeriod, previewVersion }) {
    return Boolean(await runAction(
      () => billingApi.createMonthly(propertyId, {
        contractId, year: targetPeriod.year, month: targetPeriod.month, previewVersion,
      }),
      `Đã lưu bản nháp hóa đơn tháng ${targetPeriod.month}/${targetPeriod.year}.`,
    ))
  }

  async function handleIssuePriorPeriod({ period: targetPeriod, draftId, reviewVersion, previewVersion }) {
    return Boolean(await runAction(async () => {
      if (draftId) {
        const version = reviewVersion || (await billingApi.invoice(draftId)).reviewVersion
        await billingApi.issue(draftId, version)
        return
      }
      const version = previewVersion || (await billingApi.preview(propertyId, {
        contractId, year: targetPeriod.year, month: targetPeriod.month,
      })).version
      const created = await billingApi.createMonthly(propertyId, {
        contractId, year: targetPeriod.year, month: targetPeriod.month, previewVersion: version,
      })
      const fresh = await billingApi.invoice(created.id)
      await billingApi.issue(created.id, fresh.reviewVersion)
    }, draftId
      ? `Đã phát hành hóa đơn tháng ${targetPeriod.month}/${targetPeriod.year}.`
      : `Đã lập và phát hành hóa đơn tháng ${targetPeriod.month}/${targetPeriod.year}.`))
  }

  async function handleApplyDeposit(invoiceId, amount, reason) {
    return Boolean(await runAction(
      () => contractApi.applyDeposit(propertyId, contractId, {
        invoiceId, amount, reason, idempotencyKey: crypto.randomUUID(),
      }),
      'Đã cấn trừ tiền cọc.',
    ))
  }

  async function handleAutoApplyDeposit() {
    await runAction(async () => {
      let remainingHeld = held
      const eligible = invoices.filter(
        r => r.status === 'Issued' && ['Monthly', 'Damage', 'Other'].includes(r.type) && Number(r.amountDue) > 0,
      )
      for (const inv of eligible) {
        if (remainingHeld <= 0) break
        const take = Math.min(remainingHeld, Number(inv.amountDue))
        if (take <= 0) continue
        await contractApi.applyDeposit(propertyId, contractId, {
          invoiceId: inv.id,
          amount: take,
          reason: 'Cấn trừ cọc khi tất toán hợp đồng',
          idempotencyKey: crypto.randomUUID(),
        })
        remainingHeld -= take
      }
    }, 'Đã cấn trừ tiền cọc vào công nợ.')
  }

  async function handleRecordPayment(inv, { amount, method, transactionCode, evidence }) {
    if (amount > Number(inv.amountDue) && !window.confirm('Số tiền nhận vượt số còn phải thu. Tiếp tục ghi nhận?')) {
      return false
    }
    const created = await runAction(
      () => billingApi.recordReceived(inv.id, {
        amount, method, transactionCode, idempotencyKey: crypto.randomUUID(),
      }),
      'Đã ghi nhận khoản thanh toán.',
    )
    if (!created) return false
    if (evidence && created.id) {
      await uploadPaymentEvidence(created.id, evidence)
    }
    return true
  }

  async function uploadPaymentEvidence(paymentId, selection) {
    setBusy(true); setError('')
    try {
      await billingApi.uploadPaymentEvidence(paymentId, selection)
      setPendingPaymentUpload(null)
      setSuccess('Đã lưu khoản thanh toán và ảnh chứng từ.')
    } catch (cause) {
      setPendingPaymentUpload({ paymentId, selection })
      setError(`Đã lưu thanh toán nhưng chưa tải được ảnh: ${cause.message}.`)
    } finally {
      setBusy(false)
    }
  }

  async function handleAddAdjustment(inv, { type, amount, reason }) {
    return Boolean(await runAction(
      () => billingApi.addAdjustment(inv.id, {
        type, amount, reason, idempotencyKey: crypto.randomUUID(), limitToRemainingAmount: type === 'Discount',
      }),
      type === 'Discount' ? 'Đã lưu giảm trừ.' : 'Đã lưu phụ thu.',
    ))
  }

  async function handleWaiveAllRemaining(reason) {
    return Boolean(await runAction(async () => {
      const openInvoices = invoices.filter(
        r => r.status === 'Issued' && ['Monthly', 'Damage', 'Other', 'Deposit'].includes(r.type) && Number(r.amountDue) > 0,
      )
      for (const inv of openInvoices) {
        await billingApi.addAdjustment(inv.id, {
          type: 'Discount',
          amount: Number(inv.amountDue),
          reason,
          idempotencyKey: crypto.randomUUID(),
          limitToRemainingAmount: true,
        })
      }
      setCloseWithDebtMode(false)
    }, 'Đã miễn giảm toàn bộ phần công nợ còn lại.'))
  }

  async function handleCompleteSettlement({ depositDisposition, refundAmount, note, allowUnpaidClose, refundSelection }) {
    setBusy(true); setError(''); setSuccess('')
    try {
      await contractApi.completeSettlement(propertyId, contractId, {
        depositDisposition, refundAmount, note, allowUnpaidClose,
      })
      if (refundSelection && refundAmount > 0) {
        try {
          await contractApi.uploadSettlementRefundEvidence(propertyId, contractId, refundSelection)
          setPendingRefundUpload(null)
          setSuccess('Đã đóng hợp đồng và lưu ảnh chứng từ hoàn cọc.')
        } catch (cause) {
          setPendingRefundUpload(refundSelection)
          setError(`Hợp đồng đã đóng nhưng chưa tải được ảnh hoàn cọc: ${cause.message}.`)
        }
      } else {
        const msg = allowUnpaidClose
          ? 'Đã đóng hợp đồng và giữ công nợ treo để theo dõi.'
          : 'Đã tất toán và đóng hợp đồng.'
        setSuccess(msg)
        notify?.(msg)
      }
      setStep(5)
      setRevision(v => v + 1)
    } catch (cause) {
      setError(cause.message || 'Không thể hoàn tất hợp đồng.')
      if (cause.status === 409) setRevision(v => v + 1)
    } finally {
      setBusy(false)
    }
  }

  async function handleRetryRefundUpload() {
    if (!pendingRefundUpload) return
    setBusy(true); setError('')
    try {
      await contractApi.uploadSettlementRefundEvidence(propertyId, contractId, pendingRefundUpload)
      setPendingRefundUpload(null)
      setSuccess('Đã lưu ảnh chứng từ hoàn cọc.')
      setRevision(v => v + 1)
    } catch (cause) {
      setError(`Chưa tải được ảnh hoàn cọc: ${cause.message}.`)
    } finally {
      setBusy(false)
    }
  }

  const metrics = computeLedgerMetrics({ overview, contract, preview, monthly })
  const checklist = buildSettlementChecklist({ overview, monthly, closeWithDebtMode })
  const [badgeCls, badgeLabel] = STATUS_META[contractStatus] || ['ee-status--terminated', contractStatus || 'Đang tải']
  const finalIssued = monthly?.status === 'Issued'
  const hasDraft = Boolean(overview?.hasDraftInvoices)
  const canClose = allowed('CompleteSettlement') ||
    (closeWithDebtMode && allowed('CompleteSettlementWithDebt'))
  const isClosed = contractStatus === 'Terminated' || contractStatus === 'Expired'
  const canStep = n => {
    if (n === 1) return true
    if (n === 2) return !pendingMoveOut
    if (n === 3) return !pendingMoveOut && finalIssued
    if (n === 4) return canClose
    return false
  }
  const doneStep = n => {
    if (n === 1) return !pendingMoveOut
    if (n === 2) return finalIssued && !hasDraft && missingMonthlyPeriods.length === 0
    if (n === 3) return canClose
    if (n === 4) return isClosed
    return false
  }

  const openPostDebtInvoices = invoices.filter(r => r.status === 'Issued' && Number(r.amountDue) > 0)

  return (
    <div className="contract-page ee-page">
      <header className="ee-header">
        <div className="ee-header__top">
          <div className="ee-breadcrumb">
            <button type="button" className="ee-link-btn" onClick={() => navigate('landlord/contracts')}>Hợp đồng</button>
            <span>/</span>
            <button type="button" className="ee-link-btn" onClick={backToDetail}>{contract?.contractCode || 'Chi tiết'}</button>
            <span>/</span>
            <span>Bàn giao &amp; tất toán</span>
          </div>
          <button type="button" className="contract-button contract-button--ghost" onClick={backToDetail}>
            <ArrowLeft size={15} /> Quay lại hợp đồng
          </button>
        </div>

        <div className="ee-header__title-row">
          <h1 className="ee-header__title">
            Phòng {contract?.roomNumber || '…'} — Bàn giao &amp; tất toán
          </h1>
          <span className={`ee-status ${badgeCls}`}>{badgeLabel}</span>
        </div>

        {contract && (
          <p className="ee-header__meta">
            <span>Mã HĐ: <strong>{contract.contractCode}</strong></span>
            <span>Thời hạn: <strong>{formatDateVN(contract.startDate)} – {formatDateVN(contract.endDate)}</strong></span>
            <span>Giá thuê: <strong>{formatMoney(contract.monthlyRent)}/tháng</strong></span>
            <span>Tiền cọc: <strong>{formatMoney(contract.depositAmount)}</strong></span>
          </p>
        )}
      </header>

      {loading && !overview && <div className="ee-card"><p role="status" className="ee-text-muted">Đang tải dữ liệu bàn giao và tất toán…</p></div>}
      {error && (
        <div className="ee-alert ee-alert--danger ee-alert--compact" role="alert">
          <span>{error}</span>
          <button type="button" className="contract-button contract-button--ghost" onClick={() => setRevision(v => v + 1)}>Tải lại</button>
        </div>
      )}
      {success && <div className="ee-alert ee-alert--success ee-alert--compact" role="status"><span>{success}</span></div>}

      {contract && overview && isClosed ? (
        <section className="ee-card ee-done-sheet">
          <div className="ee-done-head">
            <div className={`ee-done-icon ${outstanding > 0 ? 'ee-done-icon--warn' : ''}`}>
              {outstanding > 0 ? <AlertCircle size={18} /> : <Check size={18} />}
            </div>
            <div>
              <h2>
                Hợp đồng {contract.contractCode}{' '}
                {outstanding > 0 ? `đã đóng (còn nợ treo ${formatMoney(outstanding)})` : 'đã tất toán hoàn tất'}
              </h2>
              <p>
                Phòng {contract.roomNumber} đã bàn giao ngày {formatDateVN(contract.handoverOn)} và có thể tạo hợp đồng mới từ ngày kế tiếp.
              </p>
            </div>
          </div>

          <div className="ee-summary-strip">
            <div className="ee-summary-strip__cell">
              <span className="ee-summary-strip__label">Ngày bàn giao</span>
              <span className="ee-summary-strip__value">{formatDateVN(contract.handoverOn)}</span>
            </div>
            <div className="ee-summary-strip__cell">
              <span className="ee-summary-strip__label">Tiền cọc ban đầu</span>
              <span className="ee-summary-strip__value">{formatMoney(metrics.initialDeposit)}</span>
            </div>
            <div className="ee-summary-strip__cell">
              <span className="ee-summary-strip__label">Công nợ còn lại</span>
              <span className={`ee-summary-strip__value ${outstanding > 0 ? 'ee-text-debt' : 'ee-text-positive'}`}>
                {formatMoney(outstanding)}
              </span>
            </div>
          </div>

          {openPostDebtInvoices.length > 0 && (
            <div className="ee-section">
              <div className="ee-section__head">
                <div>
                  <h3 className="ee-section__title">Công nợ treo sau khi đóng hợp đồng</h3>
                  <p className="ee-section__sub">Tổng còn phải thu: {formatMoney(outstanding)}</p>
                </div>
              </div>
              <div className="ee-defer-list">
                {openPostDebtInvoices.map(inv => (
                  <div key={inv.id} className="ee-defer-row">
                    <div className="ee-defer-row__info">
                      <strong>
                        {inv.code} · Còn nợ <span className="ee-text-debt ee-num">{formatMoney(inv.amountDue)}</span>
                      </strong>
                      <p>
                        <a href={`#/landlord/billing/${inv.id}`} target="_blank" rel="noopener noreferrer" className="ee-text-link">
                          Xem chi tiết hóa đơn
                        </a>
                      </p>
                    </div>
                    <button
                      type="button"
                      className="contract-button contract-button--primary"
                      disabled={busy}
                      onClick={() => handleRecordPayment(inv, { amount: Number(inv.amountDue), method: 'BankTransfer', transactionCode: null, evidence: null })}
                    >
                      Ghi nhận đã thu đủ
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {pendingRefundUpload && (
            <div className="ee-alert ee-alert--warn ee-alert--spaced">
              <span>Hợp đồng đã đóng nhưng ảnh chứng từ hoàn cọc chưa tải xong.</span>
              <button type="button" className="contract-button contract-button--secondary" disabled={busy} onClick={handleRetryRefundUpload}>
                Tải lại ảnh hoàn cọc
              </button>
            </div>
          )}

          <div className="ee-done-evidence">
            <SettlementRefundEvidencePanel propertyId={propertyId} contractId={contractId} />
          </div>

          <div className="ee-actions-bar">
            <button type="button" className="contract-button contract-button--ghost" onClick={() => window.print()}>
              <Printer size={15} /> In biên bản tất toán
            </button>
            <button type="button" className="contract-button contract-button--primary" onClick={backToDetail}>
              Quay lại chi tiết hợp đồng
            </button>
          </div>
        </section>
      ) : contract && overview ? (
        <>
          <nav className="ee-stepper" aria-label="Các bước tất toán">
            {STEPS.map(s => {
              const active = step === s.n
              const done = doneStep(s.n) && !active
              return (
                <button
                  key={s.n}
                  type="button"
                  className={`ee-step ${active ? 'is-active' : ''} ${done ? 'is-done' : ''}`}
                  disabled={!canStep(s.n)}
                  onClick={() => setStep(s.n)}
                >
                  <span className="ee-step__num">{done ? <Check size={13} /> : s.n}</span>
                  <span className="ee-step__body">
                    <span className="ee-step__title">{s.title}</span>
                    <span className="ee-step__desc">{s.desc}</span>
                  </span>
                </button>
              )
            })}
          </nav>

          <div className="ee-workspace">
            <div className="ee-main">
              {step === 1 && (
                <Step1Handover
                  contract={contract}
                  pendingMoveOut={pendingMoveOut}
                  handoverOn={handoverOn}
                  onHandoverOnChange={setHandoverOn}
                  period={period}
                  periodStart={periodStart}
                  prerequisites={prerequisites}
                  readingPeriod={readingPeriod}
                  entryPrerequisites={entryPrerequisites}
                  missingRates={missingRates}
                  rateError={rateError}
                  rateInputs={rateInputs}
                  onRateInputChange={(t, field, val) => setRateInputs(cur => ({ ...cur, [t]: { ...cur[t], [field]: val } }))}
                  onSaveMissingRate={handleSaveMissingRate}
                  readingFor={readingFor}
                  onSavePeriodReadings={handleSavePeriodReadings}
                  onConfirmHandover={handleConfirmHandover}
                  onNextStep={() => setStep(2)}
                  onRefresh={() => setRevision(v => v + 1)}
                  navigate={navigate}
                  propertyId={propertyId}
                  busy={busy}
                />
              )}

              {step === 2 && (
                <Step2Invoices
                  propertyId={propertyId}
                  contract={contract}
                  period={period}
                  handoverOn={handoverOn}
                  invoices={invoices}
                  missingMonthlyPeriods={missingMonthlyPeriods}
                  monthly={monthly}
                  currentDetail={monthlyDetail}
                  currentPreview={preview}
                  previewLoading={previewLoading}
                  previewError={previewError}
                  oneOffs={oneOffs}
                  allowed={allowed}
                  busy={busy}
                  onCreateDraft={handleCreateDraft}
                  onAddMonthlyItem={handleAddMonthlyItem}
                  onRemoveMonthlyItem={handleRemoveMonthlyItem}
                  onCreateOneOff={handleCreateOneOff}
                  onCancelOneOff={handleCancelOneOff}
                  onIssueDrafts={handleIssueDrafts}
                  onSavePriorPeriodDraft={handleSavePriorPeriodDraft}
                  onIssuePriorPeriod={handleIssuePriorPeriod}
                  onBack={() => setStep(1)}
                  onNext={() => setStep(3)}
                  onRefresh={() => setRevision(v => v + 1)}
                />
              )}

              {step === 3 && (
                <Step3Receivables
                  propertyId={propertyId}
                  contract={contract}
                  overview={overview}
                  invoices={invoices}
                  invoiceDetails={invoiceDetails}
                  held={held}
                  outstanding={outstanding}
                  missingMonthlyPeriods={missingMonthlyPeriods}
                  allowed={allowed}
                  busy={busy}
                  pendingPaymentUpload={pendingPaymentUpload}
                  onRetryPaymentUpload={() => pendingPaymentUpload && uploadPaymentEvidence(pendingPaymentUpload.paymentId, pendingPaymentUpload.selection)}
                  onAutoApplyDeposit={handleAutoApplyDeposit}
                  onApplyDeposit={handleApplyDeposit}
                  onRecordPayment={handleRecordPayment}
                  onAddAdjustment={handleAddAdjustment}
                  onWaiveAllRemaining={handleWaiveAllRemaining}
                  onPauseWaiting={() => {
                    notify?.(`Đã lưu hồ sơ ở trạng thái Chờ tất toán. Phòng ${contract.roomNumber} có thể cho thuê mới sau ngày ${formatDateVN(handoverOn)}.`)
                    backToDetail()
                  }}
                  onProceedCloseWithDebt={() => { setCloseWithDebtMode(true); setStep(4) }}
                  onOpenInvoice={id => navigate(`landlord/billing/${id}`)}
                  onBack={() => setStep(2)}
                  onNext={() => { setCloseWithDebtMode(false); setStep(4) }}
                  onRefresh={() => setRevision(v => v + 1)}
                />
              )}

              {step === 4 && (
                <Step4DepositClose
                  contract={contract}
                  invoices={invoices}
                  held={held}
                  outstanding={outstanding}
                  closeWithDebtMode={closeWithDebtMode}
                  allowed={allowed}
                  busy={busy}
                  pendingRefundUpload={pendingRefundUpload}
                  onRetryRefundUpload={handleRetryRefundUpload}
                  onCancelCloseWithDebt={() => { setCloseWithDebtMode(false); setStep(3) }}
                  onCompleteSettlement={handleCompleteSettlement}
                  onBack={() => setStep(3)}
                />
              )}
            </div>

            <SettlementLedger
              contract={contract}
              handoverOn={handoverOn}
              metrics={metrics}
              checklist={checklist}
            />
          </div>
        </>
      ) : null}
      {toast && (
        <div className={`ee-toast ee-toast--${toast.tone}`} role="status" aria-live="polite">
          <span>{toast.text}</span>
          <button type="button" className="ee-toast__close" aria-label="Đóng thông báo" onClick={() => setToast(null)}>×</button>
        </div>
      )}
    </div>
  )
}

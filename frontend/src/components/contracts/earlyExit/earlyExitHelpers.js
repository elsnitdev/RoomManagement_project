export const EDITABLE_ITEM_TYPES = ['Service', 'Damage', 'Other', 'Discount']

export const todayVN = () =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

export const formatMoney = value =>
  new Intl.NumberFormat('vi-VN').format(Math.round(Number(value || 0))) + ' ₫'

export const formatSignedMoney = value =>
  `${Number(value) >= 0 ? '+' : '−'}${formatMoney(Math.abs(Number(value)))}`

export const formatDateVN = iso => {
  if (!iso || iso.length < 10) return '—'
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export const periodOf = date => ({
  year: Number(date.slice(0, 4)),
  month: Number(date.slice(5, 7)),
})

export const dayBefore = date =>
  new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

export const daysInMonth = (year, month) => new Date(year, month, 0).getDate()

export function listContractPeriods(startDate, period) {
  if (!startDate || !period?.year || !period?.month) return []
  const result = []
  let y = Number(startDate.slice(0, 4))
  let m = Number(startDate.slice(5, 7))
  while (y < period.year || (y === period.year && m <= period.month)) {
    result.push({ year: y, month: m, key: `${String(m).padStart(2, '0')}/${y}` })
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return result
}

export function calcProratedRent(monthlyRent, handoverDate) {
  if (!monthlyRent || !handoverDate) return { days: 0, totalDays: 30, amount: 0 }
  const { year, month } = periodOf(handoverDate)
  const day = Number(handoverDate.slice(8, 10))
  const totalDays = daysInMonth(year, month)
  return { days: day, totalDays, amount: Math.round((Number(monthlyRent) * day) / totalDays) }
}

export function computeInvoicePreviewTotal({ detail, preview } = {}) {
  const items = detail?.items || preview?.items || []
  const hasItems = Array.isArray(items) && items.length > 0
  const itemsTotal = hasItems
    ? items.reduce((sum, item) => sum + Number(item?.amount || 0), 0)
    : 0

  if (detail?.summary) {
    const status = detail.summary.status
    const baseTotal = Number(detail.summary.baseTotal || 0)
    if (status === 'Draft' || status === 'Cancelled') {
      return Math.max(0, hasItems ? itemsTotal : baseTotal)
    }
    return Number(detail.summary.effectiveTotal ?? baseTotal)
  }

  if (preview) {
    if (preview.totalAmount !== null && preview.totalAmount !== undefined && Number.isFinite(Number(preview.totalAmount))) {
      return Math.max(0, Number(preview.totalAmount))
    }
    return Math.max(0, itemsTotal)
  }

  return 0
}

export function computeLedgerMetrics({ overview, contract, preview, monthly }) {
  const invoices = (overview?.invoices || []).filter(
    row => row.type !== 'Deposit' && ['Draft', 'Issued'].includes(row.status),
  )
  const depositHeld = Number(overview?.depositHeld ?? contract?.depositHeld ?? 0)
  const initialDeposit = Number(contract?.depositAmount ?? depositHeld)

  let totalReceivable = invoices.reduce(
    (sum, row) => sum + Number(row.status === 'Draft' ? (row.baseTotal ?? 0) : (row.effectiveTotal ?? row.baseTotal ?? 0)),
    0,
  )
  const totalPaid = invoices.reduce(
    (sum, row) => sum + Number(row.totalPaid || 0) - Number(row.totalRefunded || 0),
    0,
  )
  const totalDepositApplied = invoices.reduce(
    (sum, row) => sum + Number(row.totalDepositApplied || 0),
    0,
  )
  let totalDue = invoices.reduce(
    (sum, row) => sum + Number(row.status === 'Draft' ? row.baseTotal : row.amountDue || 0),
    0,
  )

  if (!monthly && preview?.totalAmount != null) {
    totalReceivable += Number(preview.totalAmount)
    totalDue += Number(preview.totalAmount)
  }

  return {
    initialDeposit,
    depositHeld,
    totalReceivable,
    totalPaid,
    totalDepositApplied,
    totalDue,
    projectedNet: depositHeld - totalDue,
  }
}

export function buildSettlementChecklist({ overview, monthly, closeWithDebtMode }) {
  const status = overview?.contractStatus
  const isClosed = status === 'Terminated' || status === 'Expired'
  const handedOver = status === 'PendingSettlement' || isClosed
  const missingPeriods = overview?.missingMonthlyPeriods || []
  const finalIssued = monthly?.status === 'Issued'
  const hasDraft = Boolean(overview?.hasDraftInvoices)
  const outstanding = Number(overview?.outstandingAmount || 0)
  const hasFinancialBlockers = Number(overview?.creditToRefund || 0) > 0 || Number(overview?.pendingPaymentCount || 0) > 0

  return [
    {
      label: 'Chốt chỉ số & xác nhận bàn giao phòng',
      done: handedOver,
      warn: !handedOver,
    },
    {
      label: 'Đủ hóa đơn phát hành cho mọi kỳ thuê',
      done: handedOver && finalIssued && missingPeriods.length === 0,
      warn: handedOver && missingPeriods.length > 0,
    },
    {
      label: 'Không còn hóa đơn nháp chưa phát hành',
      done: handedOver && finalIssued && !hasDraft,
      warn: handedOver && hasDraft,
    },
    {
      label: hasFinancialBlockers
        ? 'Xử lý tiền dư và khoản chờ duyệt'
        : closeWithDebtMode && outstanding > 0
        ? `Đóng HĐ kèm nợ treo (${formatMoney(outstanding)})`
        : 'Công nợ toàn hợp đồng đã xử lý về 0 ₫',
      done: handedOver && finalIssued && !hasDraft && !hasFinancialBlockers && (outstanding <= 0 || closeWithDebtMode),
      warn: handedOver && finalIssued && (hasFinancialBlockers || (outstanding > 0 && !closeWithDebtMode)),
    },
    {
      label: 'Quyết toán tiền cọc & đóng hợp đồng',
      done: isClosed,
      warn: false,
    },
  ]
}

const pendingOneOffKey = contractId => `early-exit-one-off:${contractId}`

export async function idempotencyKeyForOneOff(contractId, body, fallback) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body)))
  const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
  try {
    const prior = JSON.parse(localStorage.getItem(pendingOneOffKey(contractId)) || 'null')
    if (prior?.fingerprint === fingerprint && prior?.key) return prior.key
    const key = crypto.randomUUID()
    localStorage.setItem(pendingOneOffKey(contractId), JSON.stringify({ fingerprint, key }))
    return key
  } catch {
    return fallback
  }
}

export function clearPendingOneOffKey(contractId) {
  try {
    localStorage.removeItem(pendingOneOffKey(contractId))
  } catch {
    /* Storage may be disabled. */
  }
}

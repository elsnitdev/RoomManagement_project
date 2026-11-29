export function paymentAppliedToInvoice(summary) {
  return Math.min(Math.max(0, Number(summary.totalPaid || 0)),
    Math.max(0, Number(summary.effectiveTotal || 0) - Number(summary.amountDue || 0) - Number(summary.totalDepositApplied || 0)))
}

export function invoiceDisplayMetrics(summary, items = []) {
  const status = summary?.status
  const isDraft = status === 'Draft'
  const isCancelled = status === 'Cancelled'
  const isIssued = status === 'Issued'

  const hasItems = Array.isArray(items) && items.length > 0
  const itemsTotal = hasItems
    ? items.reduce((sum, item) => sum + Number(item?.amount || 0), 0)
    : 0
  const baseTotal = Number(summary?.baseTotal || 0)
  const draftTotal = Math.max(0, hasItems ? itemsTotal : baseTotal)

  const effectiveTotal = isDraft || isCancelled
    ? draftTotal
    : Number(summary?.effectiveTotal || 0)
  const amountDue = isDraft
    ? draftTotal
    : isCancelled
      ? 0
      : Math.max(0, Number(summary?.amountDue || 0))
  const creditToRefund = isIssued
    ? Math.max(0, Number(summary?.creditToRefund || 0))
    : 0
  const totalPaid = isIssued ? Math.max(0, Number(summary?.totalPaid || 0)) : 0
  const totalRefunded = isIssued ? Math.max(0, Number(summary?.totalRefunded || 0)) : 0
  const totalDepositApplied = isIssued
    ? Math.max(0, Number(summary?.totalDepositApplied || 0))
    : 0
  const appliedPayment = isIssued ? paymentAppliedToInvoice(summary) : 0
  const totalSettled = appliedPayment + totalDepositApplied
  const progressPct = isIssued && effectiveTotal > 0
    ? Math.min(100, Math.round((totalSettled / effectiveTotal) * 100))
    : 0
  const adjustmentDelta = isIssued ? effectiveTotal - baseTotal : 0

  return {
    isDraft,
    isCancelled,
    isIssued,
    baseTotal,
    draftTotal,
    effectiveTotal,
    amountDue,
    creditToRefund,
    totalPaid,
    totalRefunded,
    totalDepositApplied,
    appliedPayment,
    totalSettled,
    progressPct,
    adjustmentDelta,
  }
}

export function endOfMonth(monthValue) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthValue)) {
    throw new RangeError('Tháng kết thúc không hợp lệ.')
  }

  const [year, month] = monthValue.split('-').map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month, 0)
  return `${monthValue}-${String(date.getUTCDate()).padStart(2, '0')}`
}

export function toCreateContractRequest(form) {
  return {
    roomId: form.roomId,
    contractCode: form.contractCode.trim(),
    startDate: form.startDate,
    endDate: endOfMonth(form.endMonth),
    monthlyRent: Number(form.monthlyRent),
    depositAmount: Number(form.depositAmount),
    paymentDueDay: form.paymentDueDay ? Number(form.paymentDueDay) : null,
    note: form.note.trim() || null,
  }
}

const NON_BLOCKING_STATUSES = new Set(['Cancelled', 'Expired', 'Terminated'])

export function unavailableTenantIds(contracts = [], startDate = null, endDate = null, currentDetail = null) {
  const unavailable = new Set()

  if (currentDetail?.tenants) {
    for (const member of currentDetail.tenants) {
      if (!member.leaveDate && (member.tenantId || member.id)) {
        unavailable.add(member.tenantId || member.id)
      }
    }
  }

  for (const contract of contracts || []) {
    if (!contract || NON_BLOCKING_STATUSES.has(contract.status)) continue
    if (currentDetail?.id && contract.id === currentDetail.id) continue
    const contractEnd = contract.handoverOn || contract.endDate || null

    for (const member of contract.tenants || []) {
      const tenantId = member.tenantId || member.id
      if (!tenantId) continue
      const memberStart = member.joinDate || contract.startDate || null
      const memberEnd = member.leaveDate || contractEnd
      const overlaps =
        (!memberEnd || !startDate || startDate <= memberEnd) &&
        (!endDate || !memberStart || memberStart <= endDate)
      if (overlaps) unavailable.add(tenantId)
    }
  }

  return unavailable
}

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

export function toCreateContractMembers(selectedMembers, familyMode) {
  return selectedMembers.map(({ userId }, index) => ({
    userId,
    isContactPerson: index === 0,
    role: index === 0 || !familyMode ? 'ContractParty' : 'AuthorizedOccupant',
  }))
}

export function occupiedRoomsByMember(contractsInProperty, selectedMembers, today) {
  const currentContracts = contractsInProperty.filter(contract =>
    ['Active', 'PendingMoveOut'].includes(contract.status) &&
    contract.startDate <= today && (!contract.endDate || contract.endDate >= today))

  return selectedMembers.flatMap(selected => {
    const rooms = new Map()
    for (const contract of currentContracts) {
      const isCurrentMember = contract.tenants?.some(member =>
        (member.tenantId === selected.id || (selected.userId && member.userId === selected.userId)) &&
        (member.joinDate || contract.startDate) <= today && (!member.leaveDate || member.leaveDate >= today) &&
        (contract.workflow !== 'Invitation' || member.invitationAcceptedOfferVersion === contract.offerVersion))
      if (isCurrentMember) rooms.set(contract.roomId, contract.roomNumber)
    }
    return rooms.size ? [{ name: selected.fullName, rooms: [...rooms.values()] }] : []
  })
}

export function isPendingInvitationMember(contract, member) {
  return Boolean(
    contract?.workflow === 'Invitation' &&
      member &&
      !member.leaveDate &&
      member.invitationAcceptedOfferVersion !== contract.offerVersion,
  )
}

export const PRE_ACTIVE_CONTRACT_STATUSES = [
  'Draft',
  'PendingTenantConfirmation',
  'PendingOperatorConfirmation',
  'PendingStart',
]

export function canEditContractTerms(contract) {
  if (!contract) return false
  if (typeof contract.canEditTerms === 'boolean') return contract.canEditTerms
  if (!['Draft', 'PendingTenantConfirmation'].includes(contract.status)) {
    return false
  }
  if (contract.tenantConfirmedAt) return false
  if (
    contract.workflow === 'Invitation' &&
    contract.offerVersion > 0 &&
    (contract.tenants || []).some(
      (t) => !t.leaveDate && t.invitationAcceptedOfferVersion === contract.offerVersion,
    )
  ) {
    return false
  }
  if (Number(contract.depositHeld || 0) > 0) {
    return false
  }
  return true
}

export function toUpdateContractOfferRequest(form) {
  return {
    startDate: form.startDate,
    endDate: endOfMonth(form.endMonth),
    monthlyRent: Number(form.monthlyRent),
    depositAmount: Number(form.depositAmount),
    paymentDueDay: form.paymentDueDay ? Number(form.paymentDueDay) : null,
    note: form.note?.trim() || null,
    tenancyMode: form.tenancyMode || 'CoTenancy',
  }
}

export function isSoleActiveMember(contract, member) {
  if (!contract || !member || member.leaveDate) return false
  const activeMembers = (contract.tenants || []).filter((t) => !t.leaveDate)
  return activeMembers.length === 1 && activeMembers[0].id === member.id
}

export function canCancelPendingMember(contract, member) {
  if (!contract || !member || member.leaveDate) return false
  if (PRE_ACTIVE_CONTRACT_STATUSES.includes(contract.status)) return true
  if (contract.status === 'Active' && contract.workflow === 'Invitation') {
    if (!isPendingInvitationMember(contract, member)) return false
    if (!member.isContactPerson) return true
    return Boolean(
      contract.tenants?.some(
        (other) =>
          other.id !== member.id &&
          !other.leaveDate &&
          other.role === 'ContractParty' &&
          !isPendingInvitationMember(contract, other),
      ),
    )
  }
  return false
}

export function summarizeContractMembers(contract) {
  const tenants = contract?.tenants || []
  let officialCount = 0
  let pendingCount = 0
  let leftCount = 0
  for (const item of tenants) {
    if (item.leaveDate) {
      leftCount += 1
    } else if (isPendingInvitationMember(contract, item)) {
      pendingCount += 1
    } else {
      officialCount += 1
    }
  }
  return {
    officialCount,
    pendingCount,
    leftCount,
    activeSlotCount: officialCount + pendingCount,
  }
}

export function buildAddContractMemberCall(detail, member, { joinDate, role }) {
  if (!member) {
    throw new Error('Vui lòng chọn người thuê cần thêm.')
  }
  const hasActiveMembers = Boolean(
    detail?.tenants?.some((tenant) => !tenant.leaveDate),
  )
  const isContactPerson = !hasActiveMembers
  const useUserEndpoint =
    Boolean(member.userId) &&
    (detail?.workflow === 'Invitation' || Boolean(member.isLookupAccount))

  if (useUserEndpoint) {
    return {
      method: 'addTenantByUser',
      body: {
        userId: member.userId,
        joinDate,
        isContactPerson,
        role,
      },
    }
  }

  return {
    method: 'addTenant',
    body: {
      tenantId: member.id,
      joinDate,
      isContactPerson,
      role,
    },
  }
}

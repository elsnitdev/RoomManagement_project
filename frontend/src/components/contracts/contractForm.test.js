import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildAddContractMemberCall,
  canCancelPendingMember,
  canEditContractTerms,
  endOfMonth,
  isPendingInvitationMember,
  isSoleActiveMember,
  occupiedRoomsByMember,
  summarizeContractMembers,
  toCreateContractMembers,
  toCreateContractRequest,
  toUpdateContractOfferRequest,
} from './contractForm.js'

test('endOfMonth handles short, leap, and year-end months', () => {
  assert.equal(endOfMonth('2026-02'), '2026-02-28')
  assert.equal(endOfMonth('2028-02'), '2028-02-29')
  assert.equal(endOfMonth('2026-11'), '2026-11-30')
  assert.equal(endOfMonth('2026-12'), '2026-12-31')
  assert.throws(() => endOfMonth('2026-13'), RangeError)
})

test('contract request sends the last day of the selected month', () => {
  assert.deepEqual(toCreateContractRequest({
    roomId: '11111111-1111-1111-1111-111111111111',
    contractCode: ' HD-A101-2026 ',
    startDate: '2026-11-06',
    endMonth: '2027-02',
    monthlyRent: '3000000',
    depositAmount: '3000000',
    paymentDueDay: '5',
    note: ' Hợp đồng 4 tháng ',
  }), {
    roomId: '11111111-1111-1111-1111-111111111111',
    contractCode: 'HD-A101-2026',
    startDate: '2026-11-06',
    endDate: '2027-02-28',
    monthlyRent: 3000000,
    depositAmount: 3000000,
    paymentDueDay: 5,
    note: 'Hợp đồng 4 tháng',
  })
})

test('create payload includes all selected users and preserves roles for both tenancy modes', () => {
  const users = [{ userId: 'representative' }, { userId: 'second-tenant', isLookupAccount: true }]
  const family = toCreateContractMembers(users, true)
  const coTenancy = toCreateContractMembers(users, false)
  assert.deepEqual(family, [
    { userId: 'representative', isContactPerson: true, role: 'ContractParty' },
    { userId: 'second-tenant', isContactPerson: false, role: 'AuthorizedOccupant' },
  ])
  assert.deepEqual(coTenancy, [family[0], { ...family[1], role: 'ContractParty' }])
  console.log(JSON.stringify({ input: users, output: { family, coTenancy } }))
})

test('rental warning lists only rooms the selected account currently rents in the fetched property', () => {
  const selected = [{ id: 'user:tenant-a', userId: 'tenant-a', fullName: 'Khách A' }]
  const member = { tenantId: 'profile-a', userId: 'tenant-a', joinDate: '2026-11-01', invitationAcceptedOfferVersion: 2 }
  const existing = { roomId: 'a01', roomNumber: 'A01', startDate: '2026-11-01', endDate: '2026-11-30',
    status: 'Active', workflow: 'Invitation', offerVersion: 2, tenants: [member] }
  const contracts = [existing, { ...existing },
    { ...existing, roomId: 'a02', roomNumber: 'A02', tenants: [{ ...member, leaveDate: '2026-11-26' }] },
    { ...existing, roomId: 'a03', roomNumber: 'A03', tenants: [{ ...member, invitationAcceptedOfferVersion: 1 }] },
    { ...existing, roomId: 'a04', roomNumber: 'A04', status: 'PendingStart' },
    { ...existing, roomId: 'a05', roomNumber: 'A05', status: 'PendingSettlement' },
  ]
  const warnings = occupiedRoomsByMember(contracts, selected, '2026-11-29')
  assert.deepEqual(warnings, [{ name: 'Khách A', rooms: ['A01'] }])
  assert.deepEqual(occupiedRoomsByMember([], selected, '2026-11-29'), [])
})

test('buildAddContractMemberCall routes Invitation and lookup accounts to addTenantByUser', () => {
  const activeInvitation = {
    status: 'Active',
    workflow: 'Invitation',
    offerVersion: 1,
    tenants: [{ id: 'link-1', leaveDate: null, isContactPerson: true }],
  }

  const lookupMember = {
    id: 'user:tenant-2-uid',
    userId: 'tenant-2-uid',
    isLookupAccount: true,
    fullName: 'Khách Tự Đăng Ký',
  }
  assert.deepEqual(
    buildAddContractMemberCall(activeInvitation, lookupMember, {
      joinDate: '2026-11-29',
      role: 'ContractParty',
    }),
    {
      method: 'addTenantByUser',
      body: {
        userId: 'tenant-2-uid',
        joinDate: '2026-11-29',
        isContactPerson: false,
        role: 'ContractParty',
      },
    },
  )

  const legacyContract = {
    status: 'Active',
    workflow: 'LegacyRules',
    tenants: [{ id: 'link-1', leaveDate: null, isContactPerson: true }],
  }
  const offlineProfile = {
    id: 'profile-guid-3',
    userId: null,
    fullName: 'Người Nhà',
  }
  assert.deepEqual(
    buildAddContractMemberCall(legacyContract, offlineProfile, {
      joinDate: '2026-11-29',
      role: 'AuthorizedOccupant',
    }),
    {
      method: 'addTenant',
      body: {
        tenantId: 'profile-guid-3',
        joinDate: '2026-11-29',
        isContactPerson: false,
        role: 'AuthorizedOccupant',
      },
    },
  )
})

test('pending invitation members can be cancelled until accepted and are tracked separately from official count', () => {
  const rep = {
    id: 'link-rep',
    isContactPerson: true,
    leaveDate: null,
    invitationAcceptedOfferVersion: 1,
  }
  const pending = {
    id: 'link-pending',
    isContactPerson: false,
    leaveDate: null,
    invitationAcceptedOfferVersion: null,
  }
  const contract = {
    status: 'Active',
    workflow: 'Invitation',
    offerVersion: 1,
    tenants: [rep, pending],
  }

  assert.equal(isPendingInvitationMember(contract, rep), false)
  assert.equal(isPendingInvitationMember(contract, pending), true)
  assert.equal(canCancelPendingMember(contract, rep), false)
  assert.equal(canCancelPendingMember(contract, pending), true)
  assert.deepEqual(summarizeContractMembers(contract), {
    officialCount: 1,
    pendingCount: 1,
    leftCount: 0,
    activeSlotCount: 2,
  })

  const acceptedMember = { ...pending, invitationAcceptedOfferVersion: 1 }
  const afterAccept = { ...contract, tenants: [rep, acceptedMember] }
  assert.equal(isPendingInvitationMember(afterAccept, acceptedMember), false)
  assert.equal(canCancelPendingMember(afterAccept, acceptedMember), false)
  assert.deepEqual(summarizeContractMembers(afterAccept), {
    officialCount: 2,
    pendingCount: 0,
    leftCount: 0,
    activeSlotCount: 2,
  })
})

test('any non-left tenant can be removed before contract is Active, and unaccepted representative can be cancelled on Active if another accepted party exists', () => {
  const rep = {
    id: 'link-rep',
    isContactPerson: true,
    role: 'ContractParty',
    leaveDate: null,
    invitationAcceptedOfferVersion: null,
  }
  const acceptedOther = {
    id: 'link-other',
    isContactPerson: false,
    role: 'ContractParty',
    leaveDate: null,
    invitationAcceptedOfferVersion: 1,
  }

  for (const status of ['Draft', 'PendingTenantConfirmation', 'PendingOperatorConfirmation', 'PendingStart']) {
    const preActive = { status, workflow: 'Invitation', offerVersion: 1, tenants: [rep, acceptedOther] }
    assert.equal(canCancelPendingMember(preActive, rep), true, `Expected rep removable in ${status}`)
    assert.equal(canCancelPendingMember(preActive, acceptedOther), true, `Expected member removable in ${status}`)
  }

  const activeByOther = { status: 'Active', workflow: 'Invitation', offerVersion: 1, tenants: [rep, acceptedOther] }
  assert.equal(canCancelPendingMember(activeByOther, rep), true)
  assert.equal(canCancelPendingMember(activeByOther, acceptedOther), false)

  const activeFamilyByOccupant = {
    status: 'Active',
    workflow: 'Invitation',
    offerVersion: 1,
    tenants: [
      rep,
      { ...acceptedOther, role: 'AuthorizedOccupant' },
    ],
  }
  assert.equal(canCancelPendingMember(activeFamilyByOccupant, rep), false)
})

test('canEditContractTerms allows unpaid Draft/PendingTenantConfirmation and blocks paid/partial, confirmed, Active or closed', () => {
  assert.equal(canEditContractTerms({ status: 'Draft', outstandingAmount: 2000000, depositHeld: 0 }), true)
  assert.equal(canEditContractTerms({ status: 'PendingTenantConfirmation', depositHeld: 0 }), true)
  assert.equal(canEditContractTerms({ status: 'Draft', canEditTerms: false }), false)
  assert.equal(canEditContractTerms({ status: 'Draft', depositHeld: 1000000 }), false)
  assert.equal(canEditContractTerms({ status: 'PendingTenantConfirmation', tenantConfirmedAt: '2026-12-01T10:00:00Z' }), false)
  for (const status of ['PendingOperatorConfirmation', 'PendingStart', 'Active', 'PendingMoveOut', 'PendingSettlement', 'PendingCancelSettlement', 'Expired', 'Terminated', 'Cancelled']) {
    assert.equal(canEditContractTerms({ status }), false, `Expected ${status} not editable`)
  }
  assert.equal(canEditContractTerms(null), false)
})

test('toUpdateContractOfferRequest formats endDate to month-end and normalizes fields', () => {
  assert.deepEqual(
    toUpdateContractOfferRequest({
      startDate: '2026-12-05',
      endMonth: '2027-02',
      monthlyRent: '3500000',
      depositAmount: '2000000',
      paymentDueDay: '10',
      tenancyMode: 'PrimaryTenantWithFamily',
      note: '  Điều chỉnh giá thuê  ',
    }),
    {
      startDate: '2026-12-05',
      endDate: '2027-02-28',
      monthlyRent: 3500000,
      depositAmount: 2000000,
      paymentDueDay: 10,
      note: 'Điều chỉnh giá thuê',
      tenancyMode: 'PrimaryTenantWithFamily',
    },
  )
})

test('isSoleActiveMember returns true only when target is the single non-left tenant', () => {
  const onlyTenant = { id: 't1', leaveDate: null }
  const leftTenant = { id: 't2', leaveDate: '2026-11-10' }
  const secondActive = { id: 't3', leaveDate: null }

  assert.equal(isSoleActiveMember({ tenants: [onlyTenant] }, onlyTenant), true)
  assert.equal(isSoleActiveMember({ tenants: [onlyTenant, leftTenant] }, onlyTenant), true)
  assert.equal(isSoleActiveMember({ tenants: [onlyTenant, secondActive] }, onlyTenant), false)
  assert.equal(isSoleActiveMember({ tenants: [leftTenant] }, leftTenant), false)
  assert.equal(isSoleActiveMember(null, onlyTenant), false)
})

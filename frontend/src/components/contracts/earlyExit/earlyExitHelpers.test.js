import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSettlementChecklist,
  calcProratedRent,
  computeInvoicePreviewTotal,
  computeLedgerMetrics,
  listContractPeriods,
} from './earlyExitHelpers.js'

test('calcProratedRent matches spec section 2.4 (18/30 days of 3,000,000)', () => {
  const result = calcProratedRent(3000000, '2026-11-18')
  assert.deepEqual(result, { days: 18, totalDays: 30, amount: 1800000 })
})

test('listContractPeriods spans across year boundary cleanly', () => {
  const periods = listContractPeriods('2026-11-01', { year: 2027, month: 1 })
  assert.deepEqual(periods.map(p => p.key), ['11/2026', '12/2026', '01/2027'])
})

test('computeLedgerMetrics calculates expected refund and over-deposit scenarios', () => {
  const standard = computeLedgerMetrics({
    contract: { depositAmount: 3000000, depositHeld: 3000000 },
    overview: {
      depositHeld: 3000000,
      invoices: [
        { id: '1', type: 'Monthly', status: 'Issued', effectiveTotal: 2010000, totalPaid: 0, totalDepositApplied: 0, totalRefunded: 0, amountDue: 2010000 },
      ],
    },
    monthly: { id: '1', status: 'Issued' },
  })
  assert.equal(standard.totalDue, 2010000)
  assert.equal(standard.projectedNet, 990000)

  const overDeposit = computeLedgerMetrics({
    contract: { depositAmount: 3000000, depositHeld: 3000000 },
    overview: {
      depositHeld: 0,
      invoices: [
        { id: '1', type: 'Monthly', status: 'Issued', effectiveTotal: 2500000, totalPaid: 0, totalDepositApplied: 2500000, totalRefunded: 0, amountDue: 0 },
        { id: '2', type: 'Damage', status: 'Issued', effectiveTotal: 1500000, totalPaid: 0, totalDepositApplied: 500000, totalRefunded: 0, amountDue: 1000000 },
      ],
    },
    monthly: { id: '1', status: 'Issued' },
  })
  assert.equal(overDeposit.totalDepositApplied, 3000000)
  assert.equal(overDeposit.totalDue, 1000000)
  assert.equal(overDeposit.projectedNet, -1000000)
})

test('buildSettlementChecklist reflects closeWithDebtMode cleanly', () => {
  const baseOverview = {
    contractStatus: 'PendingSettlement',
    missingMonthlyPeriods: [],
    hasDraftInvoices: false,
    outstandingAmount: 1980000,
  }
  const monthly = { status: 'Issued' }

  const normal = buildSettlementChecklist({ overview: baseOverview, monthly, closeWithDebtMode: false })
  assert.equal(normal[3].done, false)
  assert.equal(normal[3].warn, true)

  const withDebt = buildSettlementChecklist({ overview: baseOverview, monthly, closeWithDebtMode: true })
  assert.equal(withDebt[3].done, true)
  assert.equal(withDebt[3].warn, false)

  for (const blocker of [{ creditToRefund: 50_000 }, { pendingPaymentCount: 1 }]) {
    const blocked = buildSettlementChecklist({ overview: { ...baseOverview, ...blocker }, monthly, closeWithDebtMode: true })
    assert.equal(blocked[3].done, false)
    assert.equal(blocked[3].warn, true)
  }
})

test('computeLedgerMetrics adds preview total when monthly draft is not yet created', () => {
  const result = computeLedgerMetrics({
    contract: { depositAmount: 3000000, depositHeld: 3000000 },
    overview: {
      depositHeld: 3000000,
      invoices: [
        { id: 'old-1', type: 'Monthly', status: 'Issued', effectiveTotal: 500000, totalPaid: 0, totalDepositApplied: 0, totalRefunded: 0, amountDue: 500000 },
      ],
    },
    preview: { totalAmount: 2010000 },
    monthly: null,
  })
  assert.equal(result.totalReceivable, 2510000)
  assert.equal(result.totalDue, 2510000)
  assert.equal(result.projectedNet, 490000)
})

test('computeInvoicePreviewTotal handles draft effectiveTotal=0, preview items, and issued summary', () => {
  assert.equal(
    computeInvoicePreviewTotal({
      detail: {
        summary: { status: 'Draft', baseTotal: 3500000, effectiveTotal: 0 },
        items: [
          { amount: 3000000 },
          { amount: 500000 },
        ],
      },
    }),
    3500000,
  )

  assert.equal(
    computeInvoicePreviewTotal({
      detail: {
        summary: { status: 'Draft', baseTotal: 3200000, effectiveTotal: 0 },
        items: [],
      },
    }),
    3200000,
  )

  assert.equal(
    computeInvoicePreviewTotal({
      preview: {
        items: [
          { amount: 2500000 },
          { amount: 350000 },
          { amount: -100000 },
        ],
      },
    }),
    2750000,
  )

  assert.equal(
    computeInvoicePreviewTotal({
      preview: {
        totalAmount: 4100000,
        items: [{ amount: 4100000 }],
      },
    }),
    4100000,
  )

  assert.equal(
    computeInvoicePreviewTotal({
      detail: {
        summary: { status: 'Issued', baseTotal: 3500000, effectiveTotal: 3650000 },
        items: [{ amount: 3500000 }],
      },
    }),
    3650000,
  )
})

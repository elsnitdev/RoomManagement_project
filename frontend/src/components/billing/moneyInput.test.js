import test from 'node:test'
import assert from 'node:assert/strict'
import { formatMoneyInput, formatRawMoneyInput, parseMoneyInput } from './moneyFormat.js'

test('formatMoneyInput formats raw numeric values with Vietnamese thousand dots', () => {
  assert.equal(formatMoneyInput('2000'), '2.000')
  assert.equal(formatMoneyInput('20000'), '20.000')
  assert.equal(formatMoneyInput('3500000'), '3.500.000')
  assert.equal(formatMoneyInput('20000.5', { allowDecimal: true }), '20.000,5')
  assert.equal(formatMoneyInput(''), '')
})

test('formatRawMoneyInput strips thousand dots for clean editing on focus', () => {
  assert.equal(formatRawMoneyInput('20000'), '20000')
  assert.equal(formatRawMoneyInput('3500000'), '3500000')
  assert.equal(formatRawMoneyInput('20000.5', { allowDecimal: true }), '20000,5')
  assert.equal(formatRawMoneyInput('0'), '0')
})

test('parseMoneyInput parses raw digits, decimal comma/dot, and pasted formatted strings', () => {
  assert.equal(parseMoneyInput('20000'), '20000')
  assert.equal(parseMoneyInput('2.000.000'), '2000000')
  assert.equal(parseMoneyInput('20000,5', { allowDecimal: true }), '20000.5')
  assert.equal(parseMoneyInput('20000.5', { allowDecimal: true }), '20000.5')
  assert.equal(parseMoneyInput('2.000', { allowDecimal: true }), '2000')
  assert.equal(parseMoneyInput('2.000.000', { allowDecimal: true }), '2000000')
})

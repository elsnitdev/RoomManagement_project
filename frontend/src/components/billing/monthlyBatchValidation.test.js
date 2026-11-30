import test from "node:test";
import assert from "node:assert/strict";
import {
  chunkApprovals,
  describeMissingInput,
  validateBillingPeriod,
  validateDraftItemRows,
  validateIssueApprovals,
  validateQuickMeterField,
} from "./monthlyBatchValidation.js";

test("validateBillingPeriod rejects invalid format and open/future periods", () => {
  assert.equal(validateBillingPeriod("2026-10", "2026-10").valid, true);
  assert.equal(validateBillingPeriod("2026-09", "2026-10").valid, true);
  assert.equal(validateBillingPeriod("2026-11", "2026-10").valid, false);
  assert.equal(validateBillingPeriod("2026-13", "2026-10").valid, false);
  assert.equal(validateBillingPeriod("invalid", "2026-10").valid, false);
});

test("validateQuickMeterField enforces non-negative decimals and current >= previous", () => {
  const cell = { status: "Missing", previousValue: 120, currentValue: null, canEnterOpening: false };
  const ok = validateQuickMeterField({ cell, currentRaw: "135.5", openingRaw: "", label: "Điện" });
  assert.equal(ok.valid, true);
  assert.equal(ok.consumption, 15.5);
  assert.equal(ok.changed, true);

  const smaller = validateQuickMeterField({ cell, currentRaw: "110", openingRaw: "", label: "Điện" });
  assert.equal(smaller.valid, false);

  const badDecimals = validateQuickMeterField({ cell, currentRaw: "130.123", openingRaw: "", label: "Điện" });
  assert.equal(badDecimals.valid, false);

  const openingCell = { status: "Missing", previousValue: null, currentValue: null, canEnterOpening: true };
  const missingOpening = validateQuickMeterField({ cell: openingCell, currentRaw: "50", openingRaw: "", label: "Nước" });
  assert.equal(missingOpening.valid, false);

  const validOpening = validateQuickMeterField({ cell: openingCell, currentRaw: "50", openingRaw: "42", label: "Nước" });
  assert.equal(validOpening.valid, true);
  assert.equal(validOpening.consumption, 8);
});

test("validateDraftItemRows checks descriptions, numbers, service lock, and positive total", () => {
  const valid = validateDraftItemRows(
    [
      { key: "1", type: "Service", description: "Internet", quantity: "1", unitPrice: "150000" },
      { key: "2", type: "Discount", description: "Hỗ trợ sửa chữa", quantity: "1", unitPrice: "100000" },
    ],
    3_500_000,
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.proposedTotal, 3_550_000);

  const negativeTotal = validateDraftItemRows(
    [{ key: "1", type: "Discount", description: "Giảm quá tổng", quantity: "1", unitPrice: "4000000" }],
    3_500_000,
  );
  assert.equal(negativeTotal.valid, false);

  const changedService = validateDraftItemRows(
    [{ key: "1", id: "svc-1", originalType: "Service", type: "Other", description: "Rác", quantity: "1", unitPrice: "50000" }],
    3_000_000,
  );
  assert.equal(changedService.valid, false);
});

test("validateIssueApprovals enforces 64-hex version and chunkApprovals splits batches of 100", () => {
  const hex = "a".repeat(64);
  const bad = validateIssueApprovals([{ invoiceId: "inv-1", roomNumber: "101", reviewVersion: "short" }]);
  assert.equal(bad.valid, false);

  const items = Array.from({ length: 125 }, (_, i) => ({
    invoiceId: `inv-${i + 1}`,
    roomNumber: String(100 + i),
    reviewVersion: hex,
  }));
  const ok = validateIssueApprovals(items);
  assert.equal(ok.valid, true);
  const chunks = chunkApprovals(ok.approvals, 100);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].length, 100);
  assert.equal(chunks[1].length, 25);
  assert.match(describeMissingInput("ElectricityReading"), /điện/i);
});

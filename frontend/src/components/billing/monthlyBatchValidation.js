import { previousBillingMonth } from "./billingPeriod.js";

export const EDITABLE_DRAFT_ITEM_TYPES = ["Service", "Damage", "Other", "Discount"];
export const MAX_ISSUE_BATCH_SIZE = 100;
export const MAX_DRAFT_ITEMS = 100;
const MAX_MONEY = 9_999_999_999_999_999.99;
const MAX_METER_VALUE = 999_999_999.99;
const HEX_64_PATTERN = /^[0-9a-fA-F]{64}$/;

export const DRAFT_ITEM_TYPE_LABELS = {
  Service: "Dịch vụ",
  Damage: "Bồi thường / Sửa chữa",
  Other: "Phụ phí / Khoản khác",
  Discount: "Giảm trừ",
};

const MISSING_INPUT_LABELS = {
  ElectricityRate: "Chưa có đơn giá điện hiệu lực từ đầu kỳ",
  WaterRate: "Chưa có đơn giá nước hiệu lực từ đầu kỳ",
  ElectricityReading: "Chưa nhập chỉ số điện kỳ này",
  WaterReading: "Chưa nhập chỉ số nước kỳ này",
  CONTRACT_NOT_BILLABLE: "Hợp đồng chưa sẵn sàng hoặc đã ngoài kỳ lập hóa đơn",
  CONTRACT_OUTSIDE_PERIOD: "Hợp đồng không thuộc kỳ chốt này",
  INVOICE_DUE_DAY_MISSING: "Hợp đồng chưa cấu hình ngày đến hạn thanh toán",
  INVOICE_PARTIAL_METER_UNSUPPORTED:
    "Thuê lẻ tháng có tiêu thụ điện nước nhưng chưa gắn chỉ số bàn giao theo hợp đồng",
  INVOICE_SERVICE_PARTIAL_PERIOD:
    "Dịch vụ áp dụng một phần kỳ chưa có quy tắc phân bổ tiền",
  SERVICE_PRICE_MISSING: "Dịch vụ phòng chưa có đơn giá",
};

export function roundMoney(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

export function validateBillingPeriod(period, maxClosedPeriod = previousBillingMonth()) {
  if (!period || typeof period !== "string" || !/^\d{4}-\d{2}$/.test(period)) {
    return { valid: false, error: "Kỳ chốt phải có định dạng YYYY-MM." };
  }
  const [year, month] = period.split("-").map(Number);
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    return { valid: false, error: "Năm hoặc tháng của kỳ chốt không hợp lệ." };
  }
  if (maxClosedPeriod && period > maxClosedPeriod) {
    const [maxY, maxM] = maxClosedPeriod.split("-");
    return {
      valid: false,
      error: `Chỉ được tạo hóa đơn hàng loạt cho kỳ đã kết thúc (tối đa tháng ${maxM}/${maxY}).`,
    };
  }
  return { valid: true, error: "", year, month };
}

export function parseDecimalReading(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return { value: null, error: "" };
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(text)) {
    return { value: null, error: "Chỉ nhập số không âm, tối đa 2 chữ số thập phân." };
  }
  const normalized = text.replace(",", ".");
  const amount = Number(normalized);
  const [whole, fraction = ""] = normalized.split(".");
  const exact = `${whole.replace(/^0+(?=\d)/, "")}.${fraction.padEnd(2, "0")}`;
  if (!Number.isFinite(amount) || amount > MAX_METER_VALUE || amount.toFixed(2) !== exact) {
    return { value: null, error: "Chỉ số vượt giới hạn cho phép." };
  }
  return { value: amount, error: "" };
}

export function validateQuickMeterField({ cell, currentRaw, openingRaw, label }) {
  const canEdit = Boolean(
    cell && (cell.canEnterOpening || (cell.previousValue != null && cell.status !== "NeedsReview")),
  );
  if (!cell) {
    return { valid: false, error: `Không có dữ liệu ${label.toLowerCase()} cho phòng này.`, editable: false };
  }
  if (!canEdit) {
    return {
      valid: true,
      error: "",
      editable: false,
      changed: false,
      previousValue: cell.previousValue ?? null,
      currentValue: cell.currentValue ?? null,
      consumption: cell.consumption ?? null,
    };
  }

  const parsedCurrent = parseDecimalReading(currentRaw);
  if (parsedCurrent.error) {
    return { valid: false, error: `${label}: ${parsedCurrent.error}`, editable: true };
  }

  let previousValue = cell.previousValue;
  let openingValue = null;
  if (cell.canEnterOpening) {
    const parsedOpening = parseDecimalReading(openingRaw);
    if (parsedOpening.error) {
      return { valid: false, error: `Chỉ số đầu kỳ ${label.toLowerCase()}: ${parsedOpening.error}`, editable: true };
    }
    if (parsedCurrent.value !== null && parsedOpening.value === null) {
      return { valid: false, error: `Nhập chỉ số đầu kỳ ${label.toLowerCase()} trước khi nhập chỉ số mới.`, editable: true };
    }
    previousValue = parsedOpening.value;
    openingValue = parsedOpening.value;
  }

  if (parsedCurrent.value === null) {
    return {
      valid: true,
      error: "",
      editable: true,
      changed: false,
      previousValue,
      openingValue,
      currentValue: null,
      consumption: null,
    };
  }

  if (previousValue == null) {
    return { valid: false, error: `Thiếu chỉ số kỳ trước của ${label.toLowerCase()}.`, editable: true };
  }
  if (parsedCurrent.value < previousValue) {
    return {
      valid: false,
      error: `Chỉ số mới ${label.toLowerCase()} (${parsedCurrent.value}) không được nhỏ hơn chỉ số cũ (${previousValue}).`,
      editable: true,
    };
  }

  const recorded = ["AlreadyRecorded", "Saved"].includes(cell.status) ? cell.currentValue : null;
  const changed =
    parsedCurrent.value !== recorded ||
    (cell.canEnterOpening && openingValue !== cell.previousValue);

  return {
    valid: true,
    error: "",
    editable: true,
    changed,
    previousValue,
    openingValue,
    currentValue: parsedCurrent.value,
    consumption: roundMoney(parsedCurrent.value - previousValue),
  };
}

export function isValidDecimalNumber(raw, { allowZero = true } = {}) {
  const text = String(raw ?? "").trim();
  if (!text) return false;
  const num = Number(text);
  if (!Number.isFinite(num)) return false;
  if (allowZero ? num < 0 : num <= 0) return false;
  if (num > MAX_MONEY) return false;
  return Math.round(num * 100) === num * 100;
}

export function calculateDraftRowAmount(row) {
  const qty = Number(row.quantity || 0);
  const price = Number(row.unitPrice || 0);
  if (!Number.isFinite(qty) || !Number.isFinite(price)) return NaN;
  const sign = row.type === "Discount" ? -1 : 1;
  return sign * roundMoney(qty * price);
}

export function validateDraftItemRows(rows, fixedTotal = 0) {
  const errorsByKey = {};
  if (!Array.isArray(rows)) {
    return { valid: false, errorsByKey, formError: "Danh sách khoản tiền không hợp lệ.", proposedTotal: fixedTotal };
  }
  if (rows.length > MAX_DRAFT_ITEMS) {
    return {
      valid: false,
      errorsByKey,
      formError: `Mỗi hóa đơn nháp chỉ hỗ trợ tối đa ${MAX_DRAFT_ITEMS} dòng chỉnh sửa.`,
      proposedTotal: fixedTotal,
    };
  }

  let editableSum = 0;
  for (const row of rows) {
    const rowErrors = [];
    if (!EDITABLE_DRAFT_ITEM_TYPES.includes(row.type)) {
      rowErrors.push("Loại khoản không hợp lệ.");
    }
    if (row.id && row.originalType === "Service" && row.type !== "Service") {
      rowErrors.push("Không thể đổi loại của dịch vụ gốc.");
    }
    const desc = String(row.description ?? "").trim();
    if (!desc) {
      rowErrors.push("Vui lòng nhập mô tả khoản tiền.");
    } else if (desc.length > 255) {
      rowErrors.push("Mô tả tối đa 255 ký tự.");
    }
    if (!isValidDecimalNumber(row.quantity, { allowZero: false })) {
      rowErrors.push("Số lượng phải lớn hơn 0 (tối đa 2 chữ số thập phân).");
    }
    if (!isValidDecimalNumber(row.unitPrice, { allowZero: true })) {
      rowErrors.push("Đơn giá phải là số không âm (tối đa 2 chữ số thập phân).");
    }
    const amount = calculateDraftRowAmount(row);
    if (!Number.isFinite(amount) || Math.abs(amount) > MAX_MONEY) {
      rowErrors.push("Thành tiền vượt quá giới hạn cho phép.");
    } else if (rowErrors.length === 0) {
      editableSum = roundMoney(editableSum + amount);
    }
    if (rowErrors.length > 0) {
      errorsByKey[row.key] = rowErrors[0];
    }
  }

  const proposedTotal = roundMoney(Number(fixedTotal || 0) + editableSum);
  if (Object.keys(errorsByKey).length > 0) {
    return {
      valid: false,
      errorsByKey,
      formError: "Vui lòng kiểm tra lại các dòng khoản tiền đang báo lỗi.",
      proposedTotal,
    };
  }
  if (!Number.isFinite(proposedTotal) || proposedTotal <= 0) {
    return {
      valid: false,
      errorsByKey,
      formError: "Tổng tiền hóa đơn sau khi giảm trừ phải lớn hơn 0 ₫.",
      proposedTotal,
    };
  }
  if (proposedTotal > MAX_MONEY) {
    return {
      valid: false,
      errorsByKey,
      formError: "Tổng tiền hóa đơn vượt giới hạn cho phép.",
      proposedTotal,
    };
  }
  return { valid: true, errorsByKey: {}, formError: "", proposedTotal };
}

export function validateIssueApprovals(selectedItems) {
  if (!Array.isArray(selectedItems) || selectedItems.length === 0) {
    return { valid: false, error: "Chọn ít nhất 1 hóa đơn nháp để phát hành.", approvals: [] };
  }
  const seen = new Set();
  const approvals = [];
  for (const item of selectedItems) {
    if (!item?.invoiceId) {
      return { valid: false, error: `Phòng ${item?.roomNumber || "—"} chưa có mã hóa đơn nháp hợp lệ.`, approvals: [] };
    }
    if (seen.has(item.invoiceId)) {
      return { valid: false, error: "Danh sách chọn có hóa đơn bị trùng lặp.", approvals: [] };
    }
    if (typeof item.reviewVersion !== "string" || !HEX_64_PATTERN.test(item.reviewVersion)) {
      return {
        valid: false,
        error: `Phòng ${item.roomNumber || "—"} thiếu mã xác thực phiên bản duyệt. Hãy tải lại danh sách.`,
        approvals: [],
      };
    }
    seen.add(item.invoiceId);
    approvals.push({ invoiceId: item.invoiceId, version: item.reviewVersion });
  }
  return { valid: true, error: "", approvals };
}

export function chunkApprovals(approvals, chunkSize = MAX_ISSUE_BATCH_SIZE) {
  const chunks = [];
  for (let i = 0; i < approvals.length; i += chunkSize) {
    chunks.push(approvals.slice(i, i + chunkSize));
  }
  return chunks;
}

export function describeMissingInput(code) {
  return MISSING_INPUT_LABELS[code] || code;
}

export function describeWorkItemIssue(item) {
  if (!item) return "";
  if (item.errorMessage) return item.errorMessage;
  if (Array.isArray(item.missingInputs) && item.missingInputs.length > 0) {
    return item.missingInputs.map(describeMissingInput).join(" · ");
  }
  return "";
}

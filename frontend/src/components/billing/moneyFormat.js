function formatIntegerDots(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatMoneyInput(value, { allowDecimal = false } = {}) {
  if (value === null || value === undefined || value === "") return "";
  const str = String(value).trim();
  if (!str) return "";

  if (!allowDecimal) {
    const digits = str.replace(/\D/g, "");
    if (!digits) return "";
    const normalized = digits.replace(/^0+(?=\d)/, "");
    return formatIntegerDots(normalized);
  }

  const [rawInt = "", rawDec] = str.split(".");
  const intDigits = rawInt.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  const formattedInt = intDigits ? formatIntegerDots(intDigits) : rawDec !== undefined ? "0" : "";
  if (rawDec === undefined) return formattedInt;
  const decDigits = rawDec.replace(/\D/g, "").slice(0, 2);
  return decDigits ? `${formattedInt},${decDigits}` : `${formattedInt},`;
}

export function formatRawMoneyInput(value, { allowDecimal = false } = {}) {
  if (value === null || value === undefined || value === "") return "";
  const str = String(value).trim();
  if (!str) return "";

  if (!allowDecimal) {
    const digits = str.replace(/\D/g, "");
    return digits ? digits.replace(/^0+(?=\d)/, "") : "";
  }

  const [rawInt = "", rawDec] = str.split(".");
  const intDigits = rawInt.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  if (rawDec === undefined) return intDigits;
  const decDigits = rawDec.replace(/\D/g, "").slice(0, 2);
  return decDigits ? `${intDigits || "0"},${decDigits}` : `${intDigits || "0"},`;
}

export function parseMoneyInput(inputValue, { allowDecimal = false } = {}) {
  const str = String(inputValue ?? "");
  if (!str.trim()) return "";

  if (!allowDecimal) {
    const digits = str.replace(/\D/g, "");
    if (!digits) return "";
    return digits.replace(/^0+(?=\d)/, "");
  }

  const trimmed = str.trim();
  // Support typing a single decimal dot (e.g. "2000.5" or "2000.50") while still treating
  // thousands-grouped dots (e.g. "2.000" or "2.000.000") as thousands separators.
  const hasComma = trimmed.includes(",");
  const normalizedInput =
    !hasComma && /^\d+\.\d{0,2}$/.test(trimmed)
      ? trimmed.replace(".", ",")
      : trimmed;

  const cleaned = normalizedInput.replace(/\./g, "").replace(/[^0-9,]/g, "");
  if (!cleaned) return "";
  const commaIdx = cleaned.indexOf(",");
  if (commaIdx === -1) {
    return cleaned.replace(/^0+(?=\d)/, "");
  }
  const intPart = cleaned.slice(0, commaIdx).replace(/^0+(?=\d)/, "") || "0";
  const decPart = cleaned.slice(commaIdx + 1).replace(/,/g, "").slice(0, 2);
  return decPart ? `${intPart}.${decPart}` : `${intPart}.`;
}

import { useState } from "react";
import {
  formatMoneyInput,
  formatRawMoneyInput,
  parseMoneyInput,
} from "./moneyFormat";

export { formatMoneyInput, formatRawMoneyInput, parseMoneyInput };

export default function MoneyInput({
  value,
  onChange,
  onValueChange,
  onFocus,
  onBlur,
  allowDecimal = false,
  ...rest
}) {
  const [isFocused, setIsFocused] = useState(false);
  const [editingText, setEditingText] = useState("");

  // Biến 2 (hiển thị): tự động định dạng theo biến 1 (value)
  const displayValue = formatMoneyInput(value, { allowDecimal });

  function emitParsed(parsed, event) {
    if (onValueChange) {
      onValueChange(parsed);
    }
    if (onChange) {
      onChange({ ...event, target: { ...event.target, value: parsed } });
    }
  }

  function handleFocus(event) {
    setIsFocused(true);
    setEditingText(formatRawMoneyInput(value, { allowDecimal }));
    onFocus?.(event);
  }

  function handleChange(event) {
    const rawText = event.target.value;
    // Không tự chèn dấu '.' vào DOM khi đang gõ để tránh xung đột bộ gõ tiếng Việt (IME)
    setEditingText(rawText);
    const parsed = parseMoneyInput(rawText, { allowDecimal });
    emitParsed(parsed, event);
  }

  function handleBlur(event) {
    setIsFocused(false);
    const parsed = parseMoneyInput(editingText, { allowDecimal });
    const finalized = parsed.endsWith(".") ? parsed.slice(0, -1) : parsed;
    if (finalized !== String(value ?? "")) {
      emitParsed(finalized, event);
    }
    onBlur?.(event);
  }

  const showPreview =
    isFocused && Boolean(displayValue) && displayValue !== editingText.trim();

  return (
    <span className="bill-money-field">
      <input
        {...rest}
        type="text"
        inputMode={allowDecimal ? "decimal" : "numeric"}
        value={isFocused ? editingText : displayValue}
        onFocus={handleFocus}
        onChange={handleChange}
        onBlur={handleBlur}
      />
      {showPreview && (
        <span className="bill-money-preview" aria-live="polite">
          = {displayValue} ₫
        </span>
      )}
    </span>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Droplets,
  ExternalLink,
  FileSpreadsheet,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { billingApi } from "../services/api/billingApi";
import { previousBillingMonth } from "../components/billing/billingPeriod";
import InvoiceActionDialog from "../components/billing/InvoiceActionDialog";
import MoneyInput from "../components/billing/MoneyInput";
import {
  DRAFT_ITEM_TYPE_LABELS,
  EDITABLE_DRAFT_ITEM_TYPES,
  MAX_ISSUE_BATCH_SIZE,
  chunkApprovals,
  describeWorkItemIssue,
  validateBillingPeriod,
  validateDraftItemRows,
  validateIssueApprovals,
  validateQuickMeterField,
} from "../components/billing/monthlyBatchValidation";
import "../styles/billing-live.css";
import "../styles/monthly-batch-billing.css";

const money = (value) =>
  value == null
    ? "—"
    : `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value))} ₫`;

const numFmt = (value) =>
  value == null
    ? "—"
    : new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value));

const formatDate = (value) =>
  value && /^\d{4}-\d{2}-\d{2}/.test(value)
    ? value.slice(0, 10).split("-").reverse().join("/")
    : value || "—";

const formatMonthLabel = (period) =>
  period && /^\d{4}-\d{2}$/.test(period)
    ? `${period.slice(5, 7)}/${period.slice(0, 4)}`
    : "—";

const workPriority = {
  MissingInputs: 0,
  NeedsAttention: 1,
  ReadyToPreview: 2,
  Draft: 3,
  Issued: 4,
};

function statusBadge(status) {
  if (status === "Issued")
    return <span className="mbb-pill mbb-pill--success">Đã phát hành</span>;
  if (status === "Draft")
    return <span className="mbb-pill mbb-pill--primary">Bản nháp</span>;
  if (status === "ReadyToPreview")
    return <span className="mbb-pill mbb-pill--success">Sẵn sàng</span>;
  if (status === "MissingInputs")
    return <span className="mbb-pill mbb-pill--warning">Thiếu dữ liệu</span>;
  return <span className="mbb-pill mbb-pill--danger">Cần xử lý lỗi</span>;
}

/* =========================================================================
   Slide-over Drawer 1: Nhập chỉ số điện nước nhanh tại chỗ (Quick Meter Entry)
   ========================================================================= */
function QuickMeterDrawer({
  propertyId,
  period,
  item,
  rates,
  onClose,
  onSaved,
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [row, setRow] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [fields, setFields] = useState({
    electricityCurrent: "",
    electricityOpening: "",
    waterCurrent: "",
    waterOpening: "",
  });

  const [year, month] = period.split("-").map(Number);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    billingApi
      .meterImportReadings(propertyId, { year, month }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        const rows = result?.rows || [];
        const matched =
          rows.find(
            (r) =>
              r.roomId === item.roomId &&
              (r.contractId === item.contractId || !r.contractId),
          ) || rows.find((r) => r.roomId === item.roomId);
        if (!matched) {
          setLoadError("Không tìm thấy dòng nhập chỉ số cho phòng này trong kỳ.");
          return;
        }
        setRow(matched);
        setFields({
          electricityCurrent:
            matched.electricity?.currentValue != null
              ? String(matched.electricity.currentValue)
              : "",
          electricityOpening:
            matched.electricity?.previousValue != null
              ? String(matched.electricity.previousValue)
              : "",
          waterCurrent:
            matched.water?.currentValue != null
              ? String(matched.water.currentValue)
              : "",
          waterOpening:
            matched.water?.previousValue != null
              ? String(matched.water.previousValue)
              : "",
        });
      })
      .catch((cause) => {
        if (!controller.signal.aborted && cause.name !== "AbortError") {
          setLoadError(cause.message || "Không tải được chỉ số kỳ trước của phòng.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [propertyId, year, month, item.roomId, item.contractId]);

  const elecCheck = useMemo(
    () =>
      row
        ? validateQuickMeterField({
            cell: row.electricity,
            currentRaw: fields.electricityCurrent,
            openingRaw: fields.electricityOpening,
            label: "Điện",
          })
        : null,
    [row, fields.electricityCurrent, fields.electricityOpening],
  );

  const waterCheck = useMemo(
    () =>
      row
        ? validateQuickMeterField({
            cell: row.water,
            currentRaw: fields.waterCurrent,
            openingRaw: fields.waterOpening,
            label: "Nước",
          })
        : null,
    [row, fields.waterCurrent, fields.waterOpening],
  );

  const canSave = Boolean(
    row &&
      elecCheck?.valid &&
      waterCheck?.valid &&
      (elecCheck.changed || waterCheck.changed) &&
      !saving,
  );

  async function handleSave(event) {
    event.preventDefault();
    if (!row || !elecCheck?.valid || !waterCheck?.valid) return;
    if (!elecCheck.changed && !waterCheck.changed) {
      setSubmitError("Chưa có chỉ số mới nào thay đổi để lưu.");
      return;
    }

    const input = {
      roomId: row.roomId,
      contractId: row.contractId ?? null,
    };
    if (elecCheck.changed && elecCheck.currentValue !== null) {
      input.electricity = elecCheck.currentValue;
      input.expectedElectricityPrevious = row.electricity.canEnterOpening
        ? elecCheck.openingValue
        : row.electricity.previousValue;
      input.expectedElectricityCurrent = row.electricity.recordedValue ?? null;
      input.electricityManual = true;
      if (row.electricity.canEnterOpening) {
        input.initialElectricityPrevious = elecCheck.openingValue;
      }
    }
    if (waterCheck.changed && waterCheck.currentValue !== null) {
      input.water = waterCheck.currentValue;
      input.expectedWaterPrevious = row.water.canEnterOpening
        ? waterCheck.openingValue
        : row.water.previousValue;
      input.expectedWaterCurrent = row.water.recordedValue ?? null;
      input.waterManual = true;
      if (row.water.canEnterOpening) {
        input.initialWaterPrevious = waterCheck.openingValue;
      }
    }

    setSaving(true);
    setSubmitError("");
    try {
      const result = await billingApi.meterImportCommit(propertyId, {
        year,
        month,
        rows: [input],
      });
      const savedRow = result?.rows?.[0];
      const cellErrors = [
        savedRow?.electricity?.status === "Error" ||
        savedRow?.electricity?.status === "NeedsReview"
          ? `Điện: ${savedRow.electricity.message || "Không thể lưu chỉ số điện."}`
          : "",
        savedRow?.water?.status === "Error" ||
        savedRow?.water?.status === "NeedsReview"
          ? `Nước: ${savedRow.water.message || "Không thể lưu chỉ số nước."}`
          : "",
      ].filter(Boolean);
      if (cellErrors.length > 0) {
        setSubmitError(cellErrors.join(" · "));
        if (savedRow) setRow(savedRow);
        return;
      }
      onSaved(`Đã lưu chỉ số điện nước cho Phòng ${item.roomNumber}.`);
    } catch (cause) {
      setSubmitError(cause.message || "Không thể lưu chỉ số điện nước.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="mbb-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Nhập chỉ số phòng ${item.roomNumber}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form className="mbb-drawer" onSubmit={handleSave}>
        <div className="mbb-drawer__head">
          <div>
            <span className="mbb-sub">
              Nhập chỉ số kỳ {formatMonthLabel(period)}
            </span>
            <h2>
              Phòng {item.roomNumber} · {item.tenantName || item.contractCode}
            </h2>
          </div>
          <button
            type="button"
            className="bill-button bill-button--ghost bill-btn-compact"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mbb-drawer__body">
          {loading && <p role="status">Đang tải chỉ số kỳ trước…</p>}
          {loadError && (
            <p className="bill-error" role="alert">
              {loadError}
            </p>
          )}
          {submitError && (
            <p className="bill-error" role="alert">
              {submitError}
            </p>
          )}

          {!loading && row && (
            <>
              {/* Electricity */}
              <div className="mbb-box">
                <div className="mbb-row-between">
                  <strong>
                    <Zap size={14} style={{ verticalAlign: "-2px" }} /> Điện (
                    {rates.electric != null ? money(rates.electric) : "chưa có giá"}
                    /{rates.electricUnit || "kWh"})
                  </strong>
                  {row.electricity?.status === "AlreadyRecorded" && (
                    <span className="mbb-pill mbb-pill--success">Đã ghi nhận</span>
                  )}
                  {row.electricity?.status === "NeedsReview" && (
                    <span className="mbb-pill mbb-pill--danger">Cần kiểm tra</span>
                  )}
                </div>
                {row.electricity?.message && (
                  <p className="mbb-field-error" style={{ margin: 0 }}>
                    {row.electricity.message}
                  </p>
                )}
                <div className="mbb-field-grid">
                  <label className="mbb-field">
                    {row.electricity?.canEnterOpening
                      ? "Chỉ số đầu kỳ *"
                      : "Chỉ số cũ"}
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={!row.electricity?.canEnterOpening || saving}
                      value={fields.electricityOpening}
                      onChange={(e) =>
                        setFields((f) => ({
                          ...f,
                          electricityOpening: e.target.value,
                        }))
                      }
                      placeholder="0"
                    />
                  </label>
                  <label className="mbb-field">
                    Chỉ số mới
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={!elecCheck?.editable || saving}
                      value={fields.electricityCurrent}
                      onChange={(e) =>
                        setFields((f) => ({
                          ...f,
                          electricityCurrent: e.target.value,
                        }))
                      }
                      placeholder="Nhập chỉ số cuối kỳ"
                    />
                  </label>
                </div>
                {elecCheck?.error ? (
                  <span className="mbb-field-error">{elecCheck.error}</span>
                ) : elecCheck?.consumption != null ? (
                  <span className="mbb-sub mbb-tabular">
                    Tiêu thụ: <strong>{numFmt(elecCheck.consumption)} kWh</strong>
                    {rates.electric != null &&
                      ` · Tạm tính ${money(elecCheck.consumption * rates.electric)}`}
                  </span>
                ) : null}
              </div>

              {/* Water */}
              <div className="mbb-box">
                <div className="mbb-row-between">
                  <strong>
                    <Droplets size={14} style={{ verticalAlign: "-2px" }} /> Nước (
                    {rates.water != null ? money(rates.water) : "chưa có giá"}/
                    {rates.waterUnit || "m³"})
                  </strong>
                  {row.water?.status === "AlreadyRecorded" && (
                    <span className="mbb-pill mbb-pill--success">Đã ghi nhận</span>
                  )}
                  {row.water?.status === "NeedsReview" && (
                    <span className="mbb-pill mbb-pill--danger">Cần kiểm tra</span>
                  )}
                </div>
                {row.water?.message && (
                  <p className="mbb-field-error" style={{ margin: 0 }}>
                    {row.water.message}
                  </p>
                )}
                <div className="mbb-field-grid">
                  <label className="mbb-field">
                    {row.water?.canEnterOpening ? "Chỉ số đầu kỳ *" : "Chỉ số cũ"}
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={!row.water?.canEnterOpening || saving}
                      value={fields.waterOpening}
                      onChange={(e) =>
                        setFields((f) => ({ ...f, waterOpening: e.target.value }))
                      }
                      placeholder="0"
                    />
                  </label>
                  <label className="mbb-field">
                    Chỉ số mới
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={!waterCheck?.editable || saving}
                      value={fields.waterCurrent}
                      onChange={(e) =>
                        setFields((f) => ({ ...f, waterCurrent: e.target.value }))
                      }
                      placeholder="Nhập chỉ số cuối kỳ"
                    />
                  </label>
                </div>
                {waterCheck?.error ? (
                  <span className="mbb-field-error">{waterCheck.error}</span>
                ) : waterCheck?.consumption != null ? (
                  <span className="mbb-sub mbb-tabular">
                    Tiêu thụ: <strong>{numFmt(waterCheck.consumption)} m³</strong>
                    {rates.water != null &&
                      ` · Tạm tính ${money(waterCheck.consumption * rates.water)}`}
                  </span>
                ) : null}
              </div>
            </>
          )}
        </div>

        <div className="mbb-drawer__foot">
          <button
            type="button"
            className="bill-button bill-button--ghost bill-btn-compact"
            onClick={onClose}
            disabled={saving}
          >
            Hủy
          </button>
          <button
            type="submit"
            className="bill-button bill-button--primary bill-btn-compact"
            disabled={!canSave}
          >
            {saving ? "Đang lưu…" : "Lưu chỉ số & cập nhật"}
          </button>
        </div>
      </form>
    </div>
  );
}

/* =========================================================================
   Slide-over Drawer 2: Chi tiết & chỉnh sửa nhanh hóa đơn nháp (Draft Edit)
   ========================================================================= */
function DraftDetailDrawer({ item, onClose, onSaved, onOpenFullInvoice }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState(null);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    billingApi
      .invoice(item.invoiceId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setDetail(res);
        setRows(
          (res.items || [])
            .filter((x) => EDITABLE_DRAFT_ITEM_TYPES.includes(x.type))
            .map((x) => ({
              key: x.id || crypto.randomUUID(),
              id: x.id,
              originalType: x.type,
              type: x.type,
              description: x.description || "",
              quantity: String(x.quantity ?? "1"),
              unitPrice: String(x.unitPrice ?? "0"),
            })),
        );
      })
      .catch((cause) => {
        if (!controller.signal.aborted && cause.name !== "AbortError") {
          setError(cause.message || "Không tải được chi tiết hóa đơn nháp.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [item.invoiceId]);

  const fixedItems = useMemo(
    () =>
      (detail?.items || []).filter(
        (x) => !EDITABLE_DRAFT_ITEM_TYPES.includes(x.type),
      ),
    [detail],
  );
  const fixedTotal = useMemo(
    () => fixedItems.reduce((sum, x) => sum + Number(x.amount || 0), 0),
    [fixedItems],
  );
  const validation = useMemo(
    () => validateDraftItemRows(rows, fixedTotal),
    [rows, fixedTotal],
  );
  const isDraft = detail?.summary?.status === "Draft";

  function updateRow(key, field, value) {
    setRows((current) =>
      current.map((r) => (r.key === key ? { ...r, [field]: value } : r)),
    );
  }

  function addRow(defaultType = "Discount") {
    setRows((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        type: defaultType,
        description: "",
        quantity: "1",
        unitPrice: "",
      },
    ]);
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!isDraft || !validation.valid) return;
    setSaving(true);
    setError("");
    try {
      await billingApi.saveDraftItems(item.invoiceId, {
        items: rows.map((r) => ({
          ...(r.id ? { id: r.id } : {}),
          type: r.type,
          description: r.description.trim(),
          quantity: Number(r.quantity),
          unitPrice: Number(r.unitPrice),
        })),
      });
      onSaved(`Đã cập nhật các khoản của hóa đơn Phòng ${item.roomNumber}.`);
    } catch (cause) {
      setError(cause.message || "Không thể lưu thay đổi hóa đơn nháp.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="mbb-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Chi tiết hóa đơn phòng ${item.roomNumber}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form className="mbb-drawer" onSubmit={handleSave}>
        <div className="mbb-drawer__head">
          <div>
            <span className="mbb-sub">
              {detail?.summary?.code || item.invoiceCode || "Hóa đơn nháp"} · Hạn{" "}
              {formatDate(detail?.summary?.dueDate || item.dueDate)}
            </span>
            <h2>
              Phòng {item.roomNumber} · {item.tenantName || item.contractCode}
            </h2>
          </div>
          <button
            type="button"
            className="bill-button bill-button--ghost bill-btn-compact"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mbb-drawer__body">
          {loading && <p role="status">Đang tải chi tiết hóa đơn…</p>}
          {error && (
            <p className="bill-error" role="alert">
              {error}
            </p>
          )}

          {!loading && detail && (
            <>
              <div className="mbb-box mbb-tabular">
                <strong>Khoản cố định (tự động tính từ hợp đồng &amp; chỉ số)</strong>
                {fixedItems.map((line) => (
                  <div className="mbb-row-between" key={line.id}>
                    <span>
                      {line.description}
                      {line.type === "Electricity" && detail.electricityReading && (
                        <small className="mbb-sub">
                          {" "}
                          ({numFmt(detail.electricityReading.previousValue)}→
                          {numFmt(detail.electricityReading.currentValue)}:{" "}
                          {numFmt(detail.electricityReading.usage)} kWh)
                        </small>
                      )}
                      {line.type === "Water" && detail.waterReading && (
                        <small className="mbb-sub">
                          {" "}
                          ({numFmt(detail.waterReading.previousValue)}→
                          {numFmt(detail.waterReading.currentValue)}:{" "}
                          {numFmt(detail.waterReading.usage)} m³)
                        </small>
                      )}
                    </span>
                    <strong>{money(line.amount)}</strong>
                  </div>
                ))}
              </div>

              <div className="mbb-box">
                <div className="mbb-row-between">
                  <strong>Dịch vụ, phụ phí &amp; giảm trừ</strong>
                  {isDraft && (
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        type="button"
                        className="bill-button bill-button--ghost bill-btn-compact"
                        onClick={() => addRow("Discount")}
                      >
                        <Plus size={13} /> Giảm trừ
                      </button>
                      <button
                        type="button"
                        className="bill-button bill-button--ghost bill-btn-compact"
                        onClick={() => addRow("Other")}
                      >
                        <Plus size={13} /> Phụ phí
                      </button>
                    </div>
                  )}
                </div>

                {rows.length === 0 && (
                  <span className="mbb-sub">
                    Chưa có dịch vụ hoặc khoản điều chỉnh nào trên bản nháp này.
                  </span>
                )}

                {rows.map((r) => {
                  const rowErr = validation.errorsByKey[r.key];
                  return (
                    <div
                      key={r.key}
                      className={`mbb-draft-item-card${rowErr ? " has-error" : ""}`}
                    >
                      <div className="mbb-field-grid">
                        <label className="mbb-field">
                          Loại khoản
                          <select
                            value={r.type}
                            disabled={
                              !isDraft ||
                              saving ||
                              (Boolean(r.id) && r.originalType === "Service")
                            }
                            onChange={(e) =>
                              updateRow(r.key, "type", e.target.value)
                            }
                          >
                            {EDITABLE_DRAFT_ITEM_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {DRAFT_ITEM_TYPE_LABELS[t]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="mbb-field">
                          Mô tả *
                          <input
                            type="text"
                            maxLength={255}
                            disabled={!isDraft || saving}
                            value={r.description}
                            onChange={(e) =>
                              updateRow(r.key, "description", e.target.value)
                            }
                            placeholder="VD: Hỗ trợ sửa chữa, phí gửi xe…"
                          />
                        </label>
                      </div>
                      <div className="mbb-field-grid">
                        <label className="mbb-field">
                          Số lượng *
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            disabled={!isDraft || saving}
                            value={r.quantity}
                            onChange={(e) =>
                              updateRow(r.key, "quantity", e.target.value)
                            }
                          />
                        </label>
                        <label className="mbb-field">
                          Đơn giá (₫) *
                          <MoneyInput
                            allowDecimal
                            disabled={!isDraft || saving}
                            value={r.unitPrice}
                            onValueChange={(val) =>
                              updateRow(r.key, "unitPrice", val)
                            }
                            placeholder="0"
                          />
                        </label>
                      </div>
                      <div className="mbb-row-between">
                        {rowErr ? (
                          <span className="mbb-field-error">{rowErr}</span>
                        ) : (
                          <span className="mbb-sub">
                            {r.type === "Discount" ? "Trừ vào hóa đơn" : "Cộng vào hóa đơn"}
                          </span>
                        )}
                        {isDraft && (
                          <button
                            type="button"
                            className="bill-link"
                            disabled={saving}
                            onClick={() =>
                              setRows((cur) => cur.filter((x) => x.key !== r.key))
                            }
                          >
                            <Trash2 size={13} style={{ verticalAlign: "-2px" }} />{" "}
                            Bỏ dòng
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {validation.formError && (
                  <span className="mbb-field-error">{validation.formError}</span>
                )}

                <div
                  className="mbb-row-between mbb-tabular"
                  style={{
                    paddingTop: "10px",
                    borderTop: "1px solid #dce5ef",
                    fontSize: "15px",
                  }}
                >
                  <strong>Tổng tiền hóa đơn</strong>
                  <strong style={{ color: "#0058e1" }}>
                    {money(validation.proposedTotal)}
                  </strong>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="mbb-drawer__foot">
          <button
            type="button"
            className="bill-button bill-button--ghost bill-btn-compact"
            onClick={() => onOpenFullInvoice(item.invoiceId)}
          >
            <ExternalLink size={14} /> Mở trang chi tiết
          </button>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="bill-button bill-button--secondary bill-btn-compact"
              onClick={onClose}
              disabled={saving}
            >
              Đóng
            </button>
            {isDraft && (
              <button
                type="submit"
                className="bill-button bill-button--primary bill-btn-compact"
                disabled={saving || !validation.valid}
              >
                {saving ? "Đang lưu…" : "Lưu thay đổi"}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

/* =========================================================================
   Main Dedicated Page: Chốt kỳ & Tạo hóa đơn tháng hàng loạt
   ========================================================================= */
export default function MonthlyBatchBillingPage({
  initialPropertyId,
  initialPeriod,
  navigate,
  notify,
}) {
  const maxClosedMonth = useMemo(() => previousBillingMonth(), []);
  const [properties, setProperties] = useState([]);
  const [propertyId, setPropertyId] = useState(initialPropertyId || "");
  const [period, setPeriod] = useState(() => {
    if (initialPeriod && validateBillingPeriod(initialPeriod, maxClosedMonth).valid) {
      return initialPeriod;
    }
    return maxClosedMonth;
  });
  const [periodError, setPeriodError] = useState("");
  const [worklist, setWorklist] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [revision, setRevision] = useState(0);

  const [step, setStep] = useState(1);
  const autoPickedStepRef = useRef("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  // Selections for Step 1 (ready contracts to draft) & Step 2 (draft invoices to issue)
  const [selectedContractIds, setSelectedContractIds] = useState([]);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState([]);

  // Batch execution state
  const [busy, setBusy] = useState(false);
  const [issueProgress, setIssueProgress] = useState(null);
  const [actionError, setActionError] = useState("");
  const [batchReport, setBatchReport] = useState(null);
  const [confirmIssueOpen, setConfirmIssueOpen] = useState(false);

  // Drawers
  const [meterDrawerItem, setMeterDrawerItem] = useState(null);
  const [draftDrawerItem, setDraftDrawerItem] = useState(null);

  // Load landlord properties
  useEffect(() => {
    const controller = new AbortController();
    billingApi
      .properties(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const list = res?.data || [];
        setProperties(list);
        setPropertyId((current) => {
          if (current && list.some((p) => String(p.id) === String(current))) {
            return current;
          }
          return list[0]?.id || "";
        });
      })
      .catch((cause) => {
        if (!controller.signal.aborted && cause.name !== "AbortError") {
          setLoadError(cause.message || "Không tải được danh sách khu trọ.");
        }
      });
    return () => controller.abort();
  }, []);

  // Load monthly worklist whenever propertyId / period / revision changes
  useEffect(() => {
    const check = validateBillingPeriod(period, maxClosedMonth);
    if (!check.valid) {
      setPeriodError(check.error);
      setWorklist(null);
      return;
    }
    setPeriodError("");
    if (!propertyId) {
      setWorklist(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    billingApi
      .monthlyWorklist(propertyId, check.year, check.month, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setWorklist(result);
        const items = result?.items || [];
        const readyIds = items
          .filter((x) => x.status === "ReadyToPreview")
          .map((x) => x.contractId);
        const draftIds = items
          .filter((x) => x.status === "Draft" && x.invoiceId)
          .map((x) => x.invoiceId);
        setSelectedContractIds(readyIds);
        setSelectedInvoiceIds(draftIds);

        const scopeKey = `${propertyId}:${period}`;
        if (autoPickedStepRef.current !== scopeKey) {
          autoPickedStepRef.current = scopeKey;
          const hasInputWork = items.some((x) =>
            ["MissingInputs", "NeedsAttention", "ReadyToPreview"].includes(x.status),
          );
          if (hasInputWork) setStep(1);
          else if (draftIds.length > 0) setStep(2);
          else if (items.length > 0) setStep(3);
          else setStep(1);
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted && cause.name !== "AbortError") {
          setLoadError(cause.message || "Không tải được danh sách chốt kỳ.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [propertyId, period, revision, maxClosedMonth]);

  const items = useMemo(
    () =>
      [...(worklist?.items || [])].sort(
        (a, b) =>
          (workPriority[a.status] ?? 9) - (workPriority[b.status] ?? 9) ||
          String(a.roomNumber).localeCompare(String(b.roomNumber), "vi", {
            numeric: true,
          }),
      ),
    [worklist],
  );

  const blockedItems = useMemo(
    () =>
      items.filter(
        (x) => x.status === "MissingInputs" || x.status === "NeedsAttention",
      ),
    [items],
  );
  const readyItems = useMemo(
    () => items.filter((x) => x.status === "ReadyToPreview"),
    [items],
  );
  const draftItems = useMemo(
    () => items.filter((x) => x.status === "Draft" && x.invoiceId),
    [items],
  );
  const issuedItems = useMemo(
    () => items.filter((x) => x.status === "Issued"),
    [items],
  );

  const rates = useMemo(
    () => ({
      electric: worklist?.electricityUnitPrice ?? null,
      water: worklist?.waterUnitPrice ?? null,
      electricUnit: worklist?.electricityUnit || "kWh",
      waterUnit: worklist?.waterUnit || "m³",
    }),
    [worklist],
  );

  const missingRates = rates.electric == null || rates.water == null;

  const estimatedRevenue = useMemo(
    () => items.reduce((sum, x) => sum + Number(x.totalAmount || 0), 0),
    [items],
  );
  const issuedRevenue = useMemo(
    () => issuedItems.reduce((sum, x) => sum + Number(x.totalAmount || 0), 0),
    [issuedItems],
  );
  const inputReadyCount = items.length - blockedItems.length;
  const inputProgressPct = items.length
    ? Math.round((inputReadyCount / items.length) * 100)
    : 0;

  const selectedReadyItems = useMemo(
    () => readyItems.filter((x) => selectedContractIds.includes(x.contractId)),
    [readyItems, selectedContractIds],
  );
  const selectedDraftItems = useMemo(
    () => draftItems.filter((x) => selectedInvoiceIds.includes(x.invoiceId)),
    [draftItems, selectedInvoiceIds],
  );
  const selectedDraftSum = useMemo(
    () =>
      selectedDraftItems.reduce((sum, x) => sum + Number(x.totalAmount || 0), 0),
    [selectedDraftItems],
  );

  const filteredStep1 = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (
        filter === "blocked" &&
        item.status !== "MissingInputs" &&
        item.status !== "NeedsAttention"
      )
        return false;
      if (filter === "ready" && item.status !== "ReadyToPreview") return false;
      if (filter === "draft" && item.status !== "Draft") return false;
      if (filter === "issued" && item.status !== "Issued") return false;
      if (q) {
        const hay =
          `phòng ${item.roomNumber} ${item.tenantName || ""} ${item.contractCode || ""} ${item.invoiceCode || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filter, search]);

  const reload = useCallback(() => setRevision((v) => v + 1), []);

  function buildReport(results, successStatus, successLabel) {
    const byContract = new Map(items.map((x) => [x.contractId, x]));
    const byInvoice = new Map(
      items.filter((x) => x.invoiceId).map((x) => [x.invoiceId, x]),
    );
    const successCount = results.filter((r) => r.status === successStatus).length;
    const existingCount = results.filter((r) => r.status === "AlreadyExists").length;
    const issues = results
      .filter((r) => r.status === "NeedsReview" || r.status === "Retry")
      .map((r) => {
        const ref = byInvoice.get(r.invoiceId) || byContract.get(r.contractId);
        return {
          key: r.invoiceId || r.contractId || crypto.randomUUID(),
          roomNumber: ref?.roomNumber,
          status: r.status,
          code: r.code,
          message: r.message || "Cần kiểm tra lại.",
        };
      });
    return {
      successLabel,
      successCount,
      existingCount,
      issues,
    };
  }

  async function handleCreateDrafts(useAllReady = false) {
    const check = validateBillingPeriod(period, maxClosedMonth);
    if (!check.valid) {
      setActionError(check.error);
      return;
    }
    const targets = useAllReady ? readyItems : selectedReadyItems;
    if (targets.length === 0) {
      setActionError("Hãy chọn ít nhất 1 phòng sẵn sàng để tạo hóa đơn nháp.");
      return;
    }

    setBusy(true);
    setActionError("");
    setBatchReport(null);
    try {
      const payload = {
        year: check.year,
        month: check.month,
        contractIds:
          targets.length === readyItems.length
            ? null
            : targets.map((x) => x.contractId),
      };
      const results = await billingApi.closeMonth(propertyId, payload);
      const report = buildReport(results, "DraftCreated", "Đã tạo nháp");
      setBatchReport(report);
      if (report.successCount > 0) {
        notify?.(`Đã tạo nháp ${report.successCount} hóa đơn kỳ ${formatMonthLabel(period)}.`);
        setStep(2);
      }
      reload();
    } catch (cause) {
      setActionError(cause.message || "Không thể chốt kỳ và tạo hóa đơn nháp.");
    } finally {
      setBusy(false);
    }
  }

  function handleOpenIssueConfirm() {
    setActionError("");
    const check = validateBillingPeriod(period, maxClosedMonth);
    if (!check.valid) {
      setActionError(check.error);
      return;
    }
    const validation = validateIssueApprovals(selectedDraftItems);
    if (!validation.valid) {
      setActionError(validation.error);
      return;
    }
    setConfirmIssueOpen(true);
  }

  async function handleConfirmIssue() {
    const check = validateBillingPeriod(period, maxClosedMonth);
    const validation = validateIssueApprovals(selectedDraftItems);
    if (!check.valid || !validation.valid) {
      setActionError(check.error || validation.error);
      setConfirmIssueOpen(false);
      return;
    }

    setConfirmIssueOpen(false);
    setBusy(true);
    setActionError("");
    setBatchReport(null);
    const chunks = chunkApprovals(validation.approvals, MAX_ISSUE_BATCH_SIZE);
    const allResults = [];

    try {
      for (let i = 0; i < chunks.length; i += 1) {
        setIssueProgress({
          currentChunk: i + 1,
          totalChunks: chunks.length,
          processed: i * MAX_ISSUE_BATCH_SIZE,
          total: validation.approvals.length,
        });
        const chunkResults = await billingApi.issueMonth(propertyId, {
          year: check.year,
          month: check.month,
          invoices: chunks[i],
        });
        allResults.push(...(chunkResults || []));
      }
      const report = buildReport(allResults, "Issued", "Đã phát hành");
      setBatchReport(report);
      if (report.successCount > 0) {
        notify?.(
          `Đã phát hành ${report.successCount} hóa đơn và xếp hàng gửi thông báo cho người thuê.`,
        );
        setStep(3);
      }
      reload();
    } catch (cause) {
      setActionError(cause.message || "Có lỗi khi phát hành hóa đơn hàng loạt.");
      if (allResults.length > 0) {
        setBatchReport(buildReport(allResults, "Issued", "Đã phát hành"));
        reload();
      }
    } finally {
      setBusy(false);
      setIssueProgress(null);
    }
  }

  const allReadySelected =
    readyItems.length > 0 && selectedReadyItems.length === readyItems.length;
  const allDraftSelected =
    draftItems.length > 0 && selectedDraftItems.length === draftItems.length;

  return (
    <div className="mbb-page">
      {/* Header & Period Context */}
      <header className="mbb-header">
        <div className="mbb-header__left">
          <button
            type="button"
            className="mbb-back"
            onClick={() => navigate("landlord/billing")}
          >
            <ArrowLeft size={15} /> Quay lại danh sách hóa đơn
          </button>
          <h1>Chốt kỳ &amp; tạo hóa đơn hàng loạt</h1>
          <p>
            Không gian chốt hóa đơn tháng tập trung: Kiểm tra đầu vào → Rà soát
            bảng tính nháp → Phát hành &amp; gửi thông báo.
          </p>
        </div>

        <div className="mbb-context-bar">
          <div className="mbb-context-card">
            <label className="mbb-context-field">
              Khu trọ
              <select
                value={propertyId}
                onChange={(e) => {
                  setPropertyId(e.target.value);
                  setBatchReport(null);
                  setActionError("");
                }}
              >
                {properties.length === 0 && <option value="">Chưa có khu trọ</option>}
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="mbb-divider" />

            <label className="mbb-context-field">
              Kỳ chốt (đã kết thúc)
              <input
                type="month"
                value={period}
                min="2000-01"
                max={maxClosedMonth}
                onChange={(e) => {
                  setPeriod(e.target.value);
                  setBatchReport(null);
                  setActionError("");
                }}
              />
            </label>

            <div className="mbb-divider" />

            <div className="mbb-rates mbb-tabular">
              <span>Đơn giá kỳ {formatMonthLabel(period)}</span>
              <div className="mbb-rates__values">
                <span
                  className={`mbb-rate-item${rates.electric == null ? " mbb-rates__missing" : ""}`}
                >
                  <Zap size={13} />
                  {rates.electric != null
                    ? `${money(rates.electric)}/${rates.electricUnit}`
                    : "Chưa có giá điện"}
                </span>
                <span
                  className={`mbb-rate-item${rates.water == null ? " mbb-rates__missing" : ""}`}
                >
                  <Droplets size={13} />
                  {rates.water != null
                    ? `${money(rates.water)}/${rates.waterUnit}`
                    : "Chưa có giá nước"}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="bill-button bill-button--secondary bill-btn-compact"
            disabled={loading || busy}
            onClick={reload}
            title="Tải lại dữ liệu mới nhất"
          >
            <RefreshCw size={14} /> Làm mới
          </button>
        </div>
      </header>

      {periodError && (
        <div className="mbb-banner mbb-banner--danger" role="alert">
          <div>
            <h3>
              <AlertCircle size={16} /> Kỳ chốt không hợp lệ
            </h3>
            <p>{periodError}</p>
          </div>
          <button
            type="button"
            className="bill-button bill-button--secondary bill-btn-compact"
            onClick={() => setPeriod(maxClosedMonth)}
          >
            Chọn kỳ gần nhất ({formatMonthLabel(maxClosedMonth)})
          </button>
        </div>
      )}

      {loadError && (
        <div className="mbb-banner mbb-banner--danger" role="alert">
          <div>
            <h3>Không tải được dữ liệu chốt kỳ</h3>
            <p>{loadError}</p>
          </div>
          <button
            type="button"
            className="bill-button bill-button--secondary bill-btn-compact"
            onClick={reload}
          >
            Thử lại
          </button>
        </div>
      )}

      {actionError && (
        <div className="mbb-banner mbb-banner--danger" role="alert">
          <div>
            <h3>Chưa thể hoàn tất thao tác</h3>
            <p>{actionError}</p>
          </div>
          <button
            type="button"
            className="bill-button bill-button--ghost bill-btn-compact"
            onClick={() => setActionError("")}
          >
            Đóng
          </button>
        </div>
      )}

      {batchReport && (
        <div
          className={`mbb-banner ${
            batchReport.issues.length > 0
              ? "mbb-banner--warning"
              : "mbb-banner--success"
          }`}
          role="status"
        >
          <div>
            <h3>
              {batchReport.issues.length === 0 ? (
                <CheckCircle2 size={16} />
              ) : (
                <AlertCircle size={16} />
              )}
              {[
                `${batchReport.successLabel} ${batchReport.successCount} hóa đơn`,
                batchReport.existingCount > 0
                  ? `${batchReport.existingCount} đã tồn tại`
                  : "",
                batchReport.issues.length > 0
                  ? `${batchReport.issues.length} phòng cần kiểm tra`
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </h3>
            {batchReport.issues.length > 0 && (
              <ul className="mbb-report-issues">
                {batchReport.issues.map((issue) => (
                  <li key={issue.key}>
                    {issue.roomNumber ? <strong>Phòng {issue.roomNumber}: </strong> : null}
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            className="bill-button bill-button--ghost bill-btn-compact"
            onClick={() => setBatchReport(null)}
          >
            Ẩn thông báo
          </button>
        </div>
      )}

      {/* 3-Step Guided Stepper */}
      <nav className="mbb-stepper" aria-label="Tiến trình chốt kỳ">
        {[
          {
            n: 1,
            title: "1. Kiểm tra đầu vào",
            sub:
              blockedItems.length > 0
                ? `${blockedItems.length} phòng cần bổ sung · ${readyItems.length} sẵn sàng`
                : `Đủ dữ liệu (${inputReadyCount}/${items.length} phòng)`,
            done:
              items.length > 0 &&
              blockedItems.length === 0 &&
              readyItems.length === 0,
          },
          {
            n: 2,
            title: "2. Rà soát bảng tính nháp",
            sub:
              draftItems.length > 0
                ? `${draftItems.length} bản nháp chờ phát hành`
                : issuedItems.length > 0 && readyItems.length === 0
                  ? "Đã phát hành hết bản nháp"
                  : "Chưa có bản nháp",
            done:
              items.length > 0 &&
              draftItems.length === 0 &&
              issuedItems.length > 0,
          },
          {
            n: 3,
            title: "3. Phát hành & Thông báo",
            sub:
              issuedItems.length > 0
                ? `Đã phát hành ${issuedItems.length}/${items.length} hóa đơn`
                : "Chưa phát hành",
            done: items.length > 0 && issuedItems.length === items.length,
          },
        ].map((s) => (
          <button
            key={s.n}
            type="button"
            className={`mbb-step${step === s.n ? " is-active" : ""}${
              s.done && step !== s.n ? " is-done" : ""
            }`}
            onClick={() => setStep(s.n)}
          >
            <span className="mbb-step__num">
              {s.done && step !== s.n ? <Check size={15} /> : s.n}
            </span>
            <div>
              <div className="mbb-step__title">{s.title}</div>
              <div className="mbb-step__sub">{s.sub}</div>
            </div>
          </button>
        ))}
      </nav>

      {/* KPI Row */}
      <section className="mbb-kpis" aria-label="Tổng quan kỳ chốt">
        <div className="mbb-kpi">
          <div className="mbb-kpi__top">
            <span>Tiến độ đầu vào</span>
            <span className="mbb-tabular">{inputProgressPct}%</span>
          </div>
          <div className="mbb-kpi__val mbb-tabular">
            {loading ? "…" : `${inputReadyCount}/${items.length} phòng`}
          </div>
          <div className="mbb-progress">
            <div
              className="mbb-progress__fill"
              style={{ width: `${inputProgressPct}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          className="mbb-kpi"
          onClick={() => {
            setStep(1);
            setFilter(blockedItems.length > 0 ? "blocked" : "all");
          }}
        >
          <div className="mbb-kpi__top">
            <span>Cần bổ sung / chú ý</span>
          </div>
          <div
            className={`mbb-kpi__val mbb-tabular${
              blockedItems.length > 0 ? " mbb-kpi__val--warning" : " mbb-kpi__val--success"
            }`}
          >
            {loading ? "…" : `${blockedItems.length} phòng`}
          </div>
          <div className="mbb-kpi__foot">
            {blockedItems.length > 0
              ? "Nhấn để lọc các phòng cần xử lý"
              : "Tất cả phòng đã đủ dữ liệu"}
          </div>
        </button>

        <div className="mbb-kpi">
          <div className="mbb-kpi__top">
            <span>Tổng tiền dự kiến kỳ này</span>
          </div>
          <div className="mbb-kpi__val mbb-kpi__val--primary mbb-tabular">
            {loading ? "…" : money(estimatedRevenue)}
          </div>
          <div className="mbb-kpi__foot">
            {readyItems.length} sẵn sàng · {draftItems.length} bản nháp
          </div>
        </div>

        <button
          type="button"
          className="mbb-kpi"
          onClick={() => setStep(3)}
        >
          <div className="mbb-kpi__top">
            <span>Đã phát hành</span>
          </div>
          <div
            className={`mbb-kpi__val mbb-tabular${
              items.length > 0 && issuedItems.length === items.length
                ? " mbb-kpi__val--success"
                : ""
            }`}
          >
            {loading ? "…" : `${issuedItems.length}/${items.length} hóa đơn`}
          </div>
          <div className="mbb-kpi__foot mbb-tabular">
            {issuedItems.length > 0
              ? `Tổng đã phát hành: ${money(issuedRevenue)}`
              : "Người thuê chưa nhìn thấy bản nháp"}
          </div>
        </button>
      </section>

      {/* Main Content By Step */}
      {loading && !worklist && (
        <div className="mbb-card">
          <div className="mbb-empty" role="status">
            Đang tải danh sách phòng và tính toán kỳ {formatMonthLabel(period)}…
          </div>
        </div>
      )}

      {!loading && worklist && items.length === 0 && (
        <div className="mbb-card">
          <div className="mbb-empty">
            <Calendar size={28} />
            <strong>Không có hợp đồng nào thuộc kỳ {formatMonthLabel(period)}</strong>
            <p className="mbb-sub">
              Khu trọ này chưa có hợp đồng hoạt động hoặc giao thời gian với tháng{" "}
              {formatMonthLabel(period)}.
            </p>
          </div>
        </div>
      )}

      {/* ================= STEP 1: CHECK INPUTS ================= */}
      {worklist && items.length > 0 && step === 1 && (
        <>
          {(blockedItems.length > 0 || missingRates) && (
            <div className="mbb-banner mbb-banner--warning">
              <div>
                <h3>
                  <AlertCircle size={15} />
                  {missingRates
                    ? "Thiếu đơn giá điện hoặc nước hiệu lực từ đầu kỳ"
                    : `Còn ${blockedItems.length} phòng chưa đủ điều kiện tạo hóa đơn`}
                </h3>
                <p>
                  Bạn có thể nhập chỉ số nhanh ngay trên từng dòng, import Excel
                  hàng loạt, hoặc tạo nháp trước cho {readyItems.length} phòng đã
                  sẵn sàng.
                </p>
              </div>
              <div className="mbb-banner__actions">
                {missingRates && (
                  <button
                    type="button"
                    className="bill-button bill-button--secondary bill-btn-compact"
                    onClick={() =>
                      navigate(`landlord/utilities/${propertyId}/inputs`)
                    }
                  >
                    Cài đặt đơn giá →
                  </button>
                )}
                <button
                  type="button"
                  className="bill-button bill-button--secondary bill-btn-compact"
                  onClick={() =>
                    navigate(`landlord/utilities/${propertyId}/meters/${period}`)
                  }
                >
                  <FileSpreadsheet size={14} /> Import Excel chỉ số
                </button>
              </div>
            </div>
          )}

          <div className="mbb-card">
            <div className="mbb-toolbar">
              <div className="mbb-tabs">
                {[
                  { k: "all", l: `Tất cả (${items.length})` },
                  { k: "blocked", l: `Cần xử lý (${blockedItems.length})` },
                  { k: "ready", l: `Sẵn sàng (${readyItems.length})` },
                  { k: "draft", l: `Bản nháp (${draftItems.length})` },
                  { k: "issued", l: `Đã phát hành (${issuedItems.length})` },
                ].map((t) => (
                  <button
                    key={t.k}
                    type="button"
                    className={`mbb-tab${filter === t.k ? " is-active" : ""}`}
                    onClick={() => setFilter(t.k)}
                  >
                    {t.l}
                  </button>
                ))}
              </div>
              <div className="mbb-search">
                <Search size={14} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm phòng, người thuê, mã HĐ…"
                  aria-label="Tìm phòng hoặc khách thuê"
                />
              </div>
            </div>

            <div className="mbb-table-wrap">
              <table className="mbb-table">
                <thead>
                  <tr>
                    <th style={{ width: "36px" }}>
                      {readyItems.length > 0 && (
                        <input
                          type="checkbox"
                          className="mbb-check"
                          checked={allReadySelected}
                          aria-label="Chọn tất cả phòng sẵn sàng tạo nháp"
                          onChange={(e) =>
                            setSelectedContractIds(
                              e.target.checked
                                ? readyItems.map((x) => x.contractId)
                                : [],
                            )
                          }
                        />
                      )}
                    </th>
                    <th>Phòng / Hợp đồng</th>
                    <th>Trạng thái</th>
                    <th className="mbb-right">Điện (kWh)</th>
                    <th className="mbb-right">Nước (m³)</th>
                    <th className="mbb-right">Tạm tính</th>
                    <th className="mbb-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStep1.length === 0 ? (
                    <tr>
                      <td colSpan={7}>
                        <div className="mbb-empty">
                          Không có phòng nào khớp bộ lọc hiện tại.
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredStep1.map((item) => {
                      const isReady = item.status === "ReadyToPreview";
                      const isChecked =
                        isReady && selectedContractIds.includes(item.contractId);
                      const isPartial =
                        item.billableDays != null &&
                        item.periodDays != null &&
                        item.billableDays < item.periodDays;
                      const issueText = describeWorkItemIssue(item);
                      const needsRate = item.missingInputs?.some(
                        (c) => c === "ElectricityRate" || c === "WaterRate",
                      );
                      const needsMeter = item.missingInputs?.some(
                        (c) => c === "ElectricityReading" || c === "WaterReading",
                      );

                      return (
                        <tr
                          key={item.contractId}
                          className={isChecked ? "is-selected" : ""}
                        >
                          <td>
                            {isReady && (
                              <input
                                type="checkbox"
                                className="mbb-check"
                                checked={isChecked}
                                aria-label={`Chọn phòng ${item.roomNumber}`}
                                onChange={(e) =>
                                  setSelectedContractIds((cur) =>
                                    e.target.checked
                                      ? [...cur, item.contractId]
                                      : cur.filter((id) => id !== item.contractId),
                                  )
                                }
                              />
                            )}
                          </td>
                          <td>
                            <div className="mbb-room-title">
                              Phòng {item.roomNumber}
                            </div>
                            <div className="mbb-sub">
                              {item.tenantName || "Chưa có tên đại diện"} ·{" "}
                              {item.contractCode}
                            </div>
                            {isPartial && (
                              <div className="mbb-tags">
                                <span className="mbb-pill mbb-pill--primary">
                                  Thuê lẻ {item.billableDays}/{item.periodDays} ngày
                                </span>
                              </div>
                            )}
                            {issueText && (
                              <div className="mbb-issue-text">{issueText}</div>
                            )}
                          </td>
                          <td>{statusBadge(item.status)}</td>
                          <td className="mbb-right mbb-tabular">
                            {item.electricityReading ? (
                              <>
                                <strong>
                                  {numFmt(item.electricityReading.usage)} kWh
                                </strong>
                                <div className="mbb-sub">
                                  {numFmt(item.electricityReading.previousValue)} →{" "}
                                  {numFmt(item.electricityReading.currentValue)}
                                </div>
                              </>
                            ) : (
                              <span
                                style={{ color: "#b45309", fontWeight: 650 }}
                              >
                                Chưa nhập
                              </span>
                            )}
                          </td>
                          <td className="mbb-right mbb-tabular">
                            {item.waterReading ? (
                              <>
                                <strong>
                                  {numFmt(item.waterReading.usage)} m³
                                </strong>
                                <div className="mbb-sub">
                                  {numFmt(item.waterReading.previousValue)} →{" "}
                                  {numFmt(item.waterReading.currentValue)}
                                </div>
                              </>
                            ) : (
                              <span
                                style={{ color: "#b45309", fontWeight: 650 }}
                              >
                                Chưa nhập
                              </span>
                            )}
                          </td>
                          <td className="mbb-right mbb-tabular">
                            <strong>{money(item.totalAmount)}</strong>
                          </td>
                          <td className="mbb-right">
                            <div
                              style={{
                                display: "inline-flex",
                                gap: "6px",
                                justifyContent: "flex-end",
                              }}
                            >
                              {item.status === "MissingInputs" && needsMeter && (
                                <button
                                  type="button"
                                  className="bill-button bill-button--primary bill-btn-compact"
                                  onClick={() => setMeterDrawerItem(item)}
                                >
                                  Nhập chỉ số
                                </button>
                              )}
                              {item.status === "MissingInputs" &&
                                needsRate &&
                                !needsMeter && (
                                  <button
                                    type="button"
                                    className="bill-button bill-button--secondary bill-btn-compact"
                                    onClick={() =>
                                      navigate(
                                        `landlord/utilities/${propertyId}/inputs`,
                                      )
                                    }
                                  >
                                    Cài đặt giá
                                  </button>
                                )}
                              {(item.status === "ReadyToPreview" ||
                                item.status === "NeedsAttention") && (
                                <button
                                  type="button"
                                  className="bill-button bill-button--ghost bill-btn-compact"
                                  onClick={() => setMeterDrawerItem(item)}
                                >
                                  Sửa chỉ số
                                </button>
                              )}
                              {item.status === "Draft" && item.invoiceId && (
                                <button
                                  type="button"
                                  className="bill-button bill-button--secondary bill-btn-compact"
                                  onClick={() => setDraftDrawerItem(item)}
                                >
                                  Xem nháp
                                </button>
                              )}
                              {item.status === "Issued" && item.invoiceId && (
                                <button
                                  type="button"
                                  className="bill-button bill-button--ghost bill-btn-compact"
                                  onClick={() =>
                                    navigate(`landlord/billing/${item.invoiceId}`)
                                  }
                                >
                                  Mở hóa đơn
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ================= STEP 2: REVIEW DRAFTS LEDGER ================= */}
      {worklist && items.length > 0 && step === 2 && (
        <>
          {draftItems.length === 0 ? (
            <div className="mbb-card">
              <div className="mbb-empty">
                <strong>Chưa có hóa đơn nháp nào cần rà soát</strong>
                <p className="mbb-sub">
                  {readyItems.length > 0
                    ? `Hiện có ${readyItems.length} phòng đã đủ dữ liệu. Bạn có thể tạo nháp ngay để xem bảng tính và phát hành.`
                    : "Tất cả hóa đơn hợp lệ trong kỳ đã được phát hành hoặc các phòng còn lại đang thiếu dữ liệu đầu vào."}
                </p>
                {readyItems.length > 0 ? (
                  <button
                    type="button"
                    className="bill-button bill-button--primary bill-btn-compact"
                    disabled={busy}
                    onClick={() => handleCreateDrafts(true)}
                  >
                    Tạo nháp ngay cho {readyItems.length} phòng
                  </button>
                ) : (
                  <button
                    type="button"
                    className="bill-button bill-button--secondary bill-btn-compact"
                    onClick={() => setStep(1)}
                  >
                    ← Quay lại Bước 1
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="mbb-banner mbb-banner--info">
                <div>
                  <h3>
                    Rà soát {draftItems.length} hóa đơn nháp kỳ{" "}
                    {formatMonthLabel(period)}
                  </h3>
                  <p>
                    Bấm <strong>Chi tiết / Sửa</strong> trên từng dòng để thêm
                    nhanh giảm trừ hoặc phụ phí mà không cần rời trang. Chọn các
                    phòng đạt chuẩn rồi bấm <strong>Phát hành</strong> ở thanh
                    cuối trang.
                  </p>
                </div>
                {readyItems.length > 0 && (
                  <button
                    type="button"
                    className="bill-button bill-button--secondary bill-btn-compact"
                    disabled={busy}
                    onClick={() => handleCreateDrafts(true)}
                  >
                    + Tạo nháp thêm {readyItems.length} phòng sẵn sàng
                  </button>
                )}
              </div>

              <div className="mbb-card">
                <div className="mbb-toolbar">
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      fontSize: "13px",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      className="mbb-check"
                      checked={allDraftSelected}
                      onChange={(e) =>
                        setSelectedInvoiceIds(
                          e.target.checked
                            ? draftItems.map((x) => x.invoiceId)
                            : [],
                        )
                      }
                    />
                    Chọn tất cả bản nháp ({draftItems.length})
                  </label>
                  <span className="mbb-sub">
                    {selectedDraftItems.length > MAX_ISSUE_BATCH_SIZE
                      ? `Hệ thống sẽ tự động chia thành ${Math.ceil(selectedDraftItems.length / MAX_ISSUE_BATCH_SIZE)} lô khi phát hành`
                      : "Kiểm tra số tiền trước khi phát hành cho người thuê"}
                  </span>
                </div>

                <div className="mbb-table-wrap">
                  <table className="mbb-table">
                    <thead>
                      <tr>
                        <th style={{ width: "36px" }} />
                        <th>Phòng &amp; Khách thuê</th>
                        <th className="mbb-right">Tiền phòng</th>
                        <th className="mbb-right">Điện</th>
                        <th className="mbb-right">Nước</th>
                        <th className="mbb-right">Dịch vụ / ĐC</th>
                        <th className="mbb-right">Tổng cộng</th>
                        <th>Hạn TT</th>
                        <th className="mbb-right">Chỉnh sửa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draftItems.map((item) => {
                        const checked = selectedInvoiceIds.includes(
                          item.invoiceId,
                        );
                        const isPartial =
                          item.billableDays != null &&
                          item.periodDays != null &&
                          item.billableDays < item.periodDays;
                        const adj = Number(item.adjustmentAmount || 0);

                        return (
                          <tr
                            key={item.invoiceId}
                            className={checked ? "is-selected" : ""}
                          >
                            <td>
                              <input
                                type="checkbox"
                                className="mbb-check"
                                checked={checked}
                                aria-label={`Chọn phát hành phòng ${item.roomNumber}`}
                                onChange={(e) =>
                                  setSelectedInvoiceIds((cur) =>
                                    e.target.checked
                                      ? [...cur, item.invoiceId]
                                      : cur.filter((id) => id !== item.invoiceId),
                                  )
                                }
                              />
                            </td>
                            <td>
                              <div className="mbb-room-title">
                                Phòng {item.roomNumber}
                              </div>
                              <div className="mbb-sub">
                                {item.tenantName || item.contractCode}
                              </div>
                              {(isPartial || adj !== 0) && (
                                <div className="mbb-tags">
                                  {isPartial && (
                                    <span className="mbb-pill mbb-pill--primary">
                                      Thuê lẻ {item.billableDays}/{item.periodDays}{" "}
                                      ngày
                                    </span>
                                  )}
                                  {adj !== 0 && (
                                    <span className="mbb-pill mbb-pill--neutral">
                                      {adj < 0 ? "Có giảm trừ" : "Có phụ phí"}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="mbb-right mbb-tabular">
                              {money(item.rentAmount)}
                            </td>
                            <td className="mbb-right mbb-tabular">
                              <div>{money(item.electricityAmount)}</div>
                              {item.electricityReading && (
                                <div className="mbb-sub">
                                  {numFmt(item.electricityReading.usage)} kWh
                                </div>
                              )}
                            </td>
                            <td className="mbb-right mbb-tabular">
                              <div>{money(item.waterAmount)}</div>
                              {item.waterReading && (
                                <div className="mbb-sub">
                                  {numFmt(item.waterReading.usage)} m³
                                </div>
                              )}
                            </td>
                            <td className="mbb-right mbb-tabular">
                              <div>{money(item.serviceAmount)}</div>
                              {adj !== 0 && (
                                <div
                                  style={{
                                    fontSize: "12px",
                                    fontWeight: 700,
                                    color: adj < 0 ? "#0f8a5f" : "#b45309",
                                  }}
                                >
                                  {adj > 0 ? "+" : ""}
                                  {money(adj)}
                                </div>
                              )}
                            </td>
                            <td className="mbb-right mbb-tabular">
                              <strong style={{ fontSize: "14px" }}>
                                {money(item.totalAmount)}
                              </strong>
                            </td>
                            <td className="mbb-tabular mbb-sub">
                              {formatDate(item.dueDate)}
                            </td>
                            <td className="mbb-right">
                              <button
                                type="button"
                                className="bill-button bill-button--secondary bill-btn-compact"
                                onClick={() => setDraftDrawerItem(item)}
                              >
                                <Pencil size={13} /> Chi tiết / Sửa
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {blockedItems.length > 0 && (
                <div className="mbb-banner">
                  <p>
                    <strong>{blockedItems.length} phòng chưa tạo nháp</strong> (
                    {blockedItems.map((x) => `P.${x.roomNumber}`).join(", ")}) do
                    thiếu chỉ số hoặc lỗi dữ liệu.
                  </p>
                  <button
                    type="button"
                    className="bill-button bill-button--ghost bill-btn-compact"
                    onClick={() => {
                      setStep(1);
                      setFilter("blocked");
                    }}
                  >
                    Bổ sung ở Bước 1 <ArrowRight size={14} />
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* ================= STEP 3: ISSUED SUMMARY ================= */}
      {worklist && items.length > 0 && step === 3 && (
        <>
          <div className="mbb-banner mbb-banner--success">
            <div>
              <h3>
                <span className="mbb-pill mbb-pill--success">
                  Đã phát hành {issuedItems.length}/{items.length} hóa đơn
                </span>
                {items.length - issuedItems.length > 0 && (
                  <span className="mbb-pill mbb-pill--warning">
                    Còn {items.length - issuedItems.length} phòng chưa phát hành
                  </span>
                )}
              </h3>
              <p className="mbb-tabular">
                Tổng doanh thu đã phát hành kỳ {formatMonthLabel(period)}:{" "}
                <strong style={{ color: "#0058e1" }}>
                  {money(issuedRevenue)}
                </strong>{" "}
                · Hệ thống đã tạo thông báo và đưa email vào hàng đợi gửi người
                thuê.
              </p>
            </div>
            {items.length - issuedItems.length > 0 && (
              <button
                type="button"
                className="bill-button bill-button--primary bill-btn-compact"
                onClick={() => setStep(draftItems.length > 0 ? 2 : 1)}
              >
                Xử lý nốt {items.length - issuedItems.length} phòng còn lại{" "}
                <ArrowRight size={14} />
              </button>
            )}
          </div>

          <div className="mbb-card">
            <div className="mbb-toolbar">
              <strong>
                Danh sách hóa đơn đã phát hành kỳ {formatMonthLabel(period)} (
                {issuedItems.length})
              </strong>
            </div>
            {issuedItems.length === 0 ? (
              <div className="mbb-empty">
                Chưa có hóa đơn nào được phát hành trong kỳ này.
              </div>
            ) : (
              <div className="mbb-table-wrap">
                <table className="mbb-table">
                  <thead>
                    <tr>
                      <th>Phòng</th>
                      <th>Mã hóa đơn</th>
                      <th>Khách thuê</th>
                      <th>Hạn thanh toán</th>
                      <th className="mbb-right">Tổng tiền</th>
                      <th className="mbb-right">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody>
                    {issuedItems.map((item) => (
                      <tr key={item.invoiceId}>
                        <td>
                          <strong>Phòng {item.roomNumber}</strong>
                        </td>
                        <td className="mbb-sub" style={{ fontFamily: "monospace" }}>
                          {item.invoiceCode || "—"}
                        </td>
                        <td>{item.tenantName || item.contractCode}</td>
                        <td className="mbb-tabular">
                          {formatDate(item.dueDate)}
                        </td>
                        <td className="mbb-right mbb-tabular">
                          <strong>{money(item.totalAmount)}</strong>
                        </td>
                        <td className="mbb-right">
                          <button
                            type="button"
                            className="bill-button bill-button--ghost bill-btn-compact"
                            onClick={() =>
                              navigate(`landlord/billing/${item.invoiceId}`)
                            }
                          >
                            Mở hóa đơn <ExternalLink size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Sticky Bottom Action Bar */}
      {worklist && items.length > 0 && (
        <div className="mbb-sticky">
          <div className="mbb-sticky__inner">
            {step === 1 && (
              <>
                <div className="mbb-sticky__summary mbb-tabular">
                  <span>
                    Đã chọn{" "}
                    <strong>
                      {selectedReadyItems.length}/{readyItems.length}
                    </strong>{" "}
                    phòng sẵn sàng tạo nháp
                  </span>
                  {draftItems.length > 0 && (
                    <span>· {draftItems.length} phòng đã có bản nháp</span>
                  )}
                </div>
                <div className="mbb-sticky__actions">
                  {draftItems.length > 0 && (
                    <button
                      type="button"
                      className="bill-button bill-button--secondary bill-btn-compact"
                      onClick={() => setStep(2)}
                    >
                      Rà soát {draftItems.length} bản nháp →
                    </button>
                  )}
                  <button
                    type="button"
                    className="bill-button bill-button--primary bill-btn-compact"
                    disabled={busy || loading || selectedReadyItems.length === 0}
                    onClick={() => handleCreateDrafts(false)}
                  >
                    {busy
                      ? "Đang chốt kỳ & tạo nháp…"
                      : `Chốt kỳ & tạo nháp (${selectedReadyItems.length} phòng)`}
                    <ArrowRight size={14} />
                  </button>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <div className="mbb-sticky__summary mbb-tabular">
                  <span>
                    Đã chọn{" "}
                    <strong>
                      {selectedDraftItems.length}/{draftItems.length}
                    </strong>{" "}
                    hóa đơn nháp
                  </span>
                  <span>·</span>
                  <span>
                    Tổng phát hành:{" "}
                    <strong className="mbb-sticky__amount">
                      {money(selectedDraftSum)}
                    </strong>
                  </span>
                  {issueProgress && (
                    <span>
                      · Đang xử lý lô {issueProgress.currentChunk}/
                      {issueProgress.totalChunks}…
                    </span>
                  )}
                </div>
                <div className="mbb-sticky__actions">
                  <button
                    type="button"
                    className="bill-button bill-button--secondary bill-btn-compact"
                    disabled={busy}
                    onClick={() => setStep(1)}
                  >
                    ← Bước 1
                  </button>
                  <button
                    type="button"
                    className="bill-button bill-button--primary bill-btn-compact"
                    disabled={busy || loading || selectedDraftItems.length === 0}
                    onClick={handleOpenIssueConfirm}
                  >
                    <Send size={14} />
                    {busy
                      ? "Đang phát hành…"
                      : `Phát hành ${selectedDraftItems.length} hóa đơn`}
                  </button>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <div className="mbb-sticky__summary">
                  {issuedItems.length === items.length
                    ? `Hoàn tất chốt kỳ ${formatMonthLabel(period)} cho tất cả ${items.length} phòng.`
                    : `Đã phát hành ${issuedItems.length}/${items.length} phòng.`}
                </div>
                <div className="mbb-sticky__actions">
                  <button
                    type="button"
                    className="bill-button bill-button--secondary bill-btn-compact"
                    onClick={() => setStep(1)}
                  >
                    Xem lại đầu vào
                  </button>
                  <button
                    type="button"
                    className="bill-button bill-button--primary bill-btn-compact"
                    onClick={() => navigate("landlord/billing")}
                  >
                    Về danh sách hóa đơn
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Drawers */}
      {meterDrawerItem && (
        <QuickMeterDrawer
          propertyId={propertyId}
          period={period}
          item={meterDrawerItem}
          rates={rates}
          onClose={() => setMeterDrawerItem(null)}
          onSaved={(msg) => {
            setMeterDrawerItem(null);
            notify?.(msg);
            reload();
          }}
        />
      )}

      {draftDrawerItem && (
        <DraftDetailDrawer
          item={draftDrawerItem}
          onClose={() => setDraftDrawerItem(null)}
          onOpenFullInvoice={(id) => navigate(`landlord/billing/${id}`)}
          onSaved={(msg) => {
            setDraftDrawerItem(null);
            notify?.(msg);
            reload();
          }}
        />
      )}

      {/* Confirm Issue Modal */}
      {confirmIssueOpen && (
        <InvoiceActionDialog
          title={`Xác nhận phát hành ${selectedDraftItems.length} hóa đơn`}
          onClose={() => setConfirmIssueOpen(false)}
        >
          <p className="bill-modal-desc" style={{ marginTop: 0 }}>
            Các hóa đơn được chọn sẽ chuyển từ <strong>Bản nháp</strong> sang{" "}
            <strong>Đã phát hành</strong> và tự động gửi thông báo tới người
            thuê.
          </p>
          <div className="mbb-modal-summary mbb-tabular">
            <div className="mbb-row-between">
              <span>Kỳ hóa đơn</span>
              <strong>Tháng {formatMonthLabel(period)}</strong>
            </div>
            <div className="mbb-row-between">
              <span>Số lượng hóa đơn</span>
              <strong>{selectedDraftItems.length} phòng</strong>
            </div>
            <div className="mbb-row-between">
              <span>Phòng phát hành</span>
              <strong>
                {selectedDraftItems
                  .slice(0, 8)
                  .map((x) => `P.${x.roomNumber}`)
                  .join(", ")}
                {selectedDraftItems.length > 8
                  ? ` và +${selectedDraftItems.length - 8} phòng khác`
                  : ""}
              </strong>
            </div>
            <div className="mbb-row-between">
              <span>Tổng số tiền phát hành</span>
              <strong style={{ color: "#0058e1" }}>
                {money(selectedDraftSum)}
              </strong>
            </div>
            {selectedDraftItems.length > MAX_ISSUE_BATCH_SIZE && (
              <div className="mbb-row-between">
                <span>Xử lý tự động</span>
                <strong>
                  Chia thành{" "}
                  {Math.ceil(selectedDraftItems.length / MAX_ISSUE_BATCH_SIZE)}{" "}
                  lô (tối đa {MAX_ISSUE_BATCH_SIZE}/lô)
                </strong>
              </div>
            )}
          </div>
          <div className="mbb-modal-actions">
            <button
              type="button"
              className="bill-button bill-button--secondary bill-btn-compact"
              onClick={() => setConfirmIssueOpen(false)}
            >
              Kiểm tra lại
            </button>
            <button
              type="button"
              className="bill-button bill-button--primary bill-btn-compact"
              onClick={handleConfirmIssue}
            >
              <Send size={14} /> Xác nhận phát hành
            </button>
          </div>
        </InvoiceActionDialog>
      )}
    </div>
  );
}

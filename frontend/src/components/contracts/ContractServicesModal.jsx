import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Info, X } from "lucide-react";
import { billingApi } from "../../services/api/billingApi";
import { contractApi } from "../../services/api/contractApi";
import MoneyInput from "../billing/MoneyInput";
import "./earlyExit/earlyExit.css";
import "./contractServicesModal.css";

const money = (value) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);

const displayDate = (value) =>
  value ? value.split("-").reverse().join("/") : "—";

const displayMonth = (monthValue) => {
  if (!monthValue || !monthValue.includes("-")) return "—";
  const [year, month] = monthValue.split("-");
  return `${month}/${year}`;
};

function resolveActiveAtDate(assignments, effectiveDate) {
  const map = new Map();
  const sorted = [...(assignments || [])].sort((a, b) =>
    String(a.startDate).localeCompare(String(b.startDate)),
  );
  for (const item of sorted) {
    if (
      item.startDate <= effectiveDate &&
      (!item.endDate || item.endDate >= effectiveDate)
    ) {
      map.set(String(item.serviceId), item);
    }
  }
  return map;
}

export default function ContractServicesModal({
  open,
  propertyId,
  contractId,
  roomId,
  roomNumber,
  contractCode,
  onClose,
  onSaved,
  onOpenRoomBilling,
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [effectiveMonth, setEffectiveMonth] = useState("");
  const [selectedMap, setSelectedMap] = useState({});

  useEffect(() => {
    if (!open || !propertyId || !contractId) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      contractApi.services(propertyId, contractId, controller.signal),
      billingApi.propertyServices(propertyId, controller.signal),
    ])
      .then(([snap, services]) => {
        setSnapshot(snap);
        setCatalog(Array.isArray(services) ? services : []);
        const defDate =
          snap?.defaultEffectiveDate || snap?.earliestEffectiveDate || "";
        setEffectiveMonth(defDate ? defDate.slice(0, 7) : "");
        const activeAtDefault = resolveActiveAtDate(
          snap?.assignments || [],
          defDate,
        );
        const initial = {};
        for (const [serviceId, assignment] of activeAtDefault.entries()) {
          initial[serviceId] = {
            quantity: String(assignment.quantity ?? 1),
            customPrice:
              assignment.unitPrice != null ? String(assignment.unitPrice) : "",
          };
        }
        setSelectedMap(initial);
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        setError(err.message || "Không tải được danh sách dịch vụ hợp đồng.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, propertyId, contractId]);

  const effectiveDate = effectiveMonth ? `${effectiveMonth}-01` : "";
  const earliestMonth = snapshot?.earliestEffectiveDate
    ? snapshot.earliestEffectiveDate.slice(0, 7)
    : "";

  const baselineAtEffective = useMemo(
    () => resolveActiveAtDate(snapshot?.assignments || [], effectiveDate),
    [snapshot, effectiveDate],
  );

  const visibleServices = useMemo(() => {
    const assignedIds = new Set(
      (snapshot?.assignments || []).map((a) => String(a.serviceId)),
    );
    return catalog.filter(
      (svc) =>
        svc.isActive ||
        assignedIds.has(String(svc.id)) ||
        Boolean(selectedMap[String(svc.id)]),
    );
  }, [catalog, snapshot, selectedMap]);

  const selectedEntries = useMemo(() => {
    return visibleServices
      .filter((svc) => Boolean(selectedMap[String(svc.id)]))
      .map((svc) => {
        const entry = selectedMap[String(svc.id)];
        const qty = Number(entry.quantity);
        const price =
          entry.customPrice !== ""
            ? Number(entry.customPrice)
            : Number(svc.defaultPrice ?? 0);
        return {
          serviceId: svc.id,
          service: svc,
          quantity: qty,
          customPrice: entry.customPrice,
          resolvedPrice: price,
        };
      });
  }, [visibleServices, selectedMap]);

  const estimatedTotal = useMemo(
    () =>
      selectedEntries.reduce(
        (sum, item) =>
          sum +
          (Number.isFinite(item.quantity) && item.quantity > 0
            ? item.quantity
            : 0) *
            (Number.isFinite(item.resolvedPrice) && item.resolvedPrice >= 0
              ? item.resolvedPrice
              : 0),
        0,
      ),
    [selectedEntries],
  );

  const canEdit = Boolean(snapshot?.canEdit);

  const validationError = useMemo(() => {
    if (!canEdit) return "";
    if (!effectiveMonth) return "Vui lòng chọn kỳ bắt đầu áp dụng.";
    if (earliestMonth && effectiveMonth < earliestMonth) {
      return `Kỳ áp dụng phải từ tháng ${displayMonth(earliestMonth)} trở đi.`;
    }
    for (const item of selectedEntries) {
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        return `Số lượng của "${item.service.name}" phải là số nguyên dương.`;
      }
      if (
        item.customPrice === "" &&
        (item.service.defaultPrice == null || item.service.defaultPrice === "")
      ) {
        return `Vui lòng nhập đơn giá cho "${item.service.name}".`;
      }
      if (
        item.customPrice !== "" &&
        (!Number.isFinite(Number(item.customPrice)) ||
          Number(item.customPrice) < 0)
      ) {
        return `Đơn giá của "${item.service.name}" không hợp lệ.`;
      }
    }
    return "";
  }, [canEdit, effectiveMonth, earliestMonth, selectedEntries]);

  if (!open) return null;

  function toggleService(svc, checked) {
    const key = String(svc.id);
    setError("");
    setSelectedMap((prev) => {
      if (!checked) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      const existing = baselineAtEffective.get(key);
      return {
        ...prev,
        [key]: {
          quantity: String(existing?.quantity ?? 1),
          customPrice:
            existing?.unitPrice != null
              ? String(existing.unitPrice)
              : svc.defaultPrice != null
                ? String(svc.defaultPrice)
                : "",
        },
      };
    });
  }

  function updateField(serviceId, field, value) {
    const key = String(serviceId);
    setError("");
    setSelectedMap((prev) => {
      if (!prev[key]) return prev;
      return {
        ...prev,
        [key]: { ...prev[key], [field]: value },
      };
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!canEdit || validationError || saving) return;
    setSaving(true);
    setError("");
    try {
      const payload = {
        effectiveFrom: effectiveDate,
        services: selectedEntries.map((item) => ({
          serviceId: item.serviceId,
          quantity: item.quantity,
          customPrice:
            item.customPrice === "" ? null : Number(item.customPrice),
        })),
      };
      const updated = await contractApi.updateServices(
        propertyId,
        contractId,
        payload,
      );
      setSnapshot(updated);
      if (onSaved) {
        onSaved(
          `Đã cập nhật dịch vụ hợp đồng áp dụng từ kỳ ${displayMonth(effectiveMonth)}. Các hóa đơn đã tạo không bị thay đổi.`,
        );
      }
      onClose();
    } catch (err) {
      setError(err.message || "Không lưu được thay đổi dịch vụ hợp đồng.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="ee-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        className="ee-dialog cs-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cs-modal-title"
      >
        <header className="ee-dialog__header">
          <div>
            <h2 id="cs-modal-title">
              Dịch vụ theo hợp đồng {contractCode || ""}
            </h2>
            {roomNumber && (
              <small style={{ color: "#64748b" }}>Phòng {roomNumber}</small>
            )}
          </div>
          <button
            type="button"
            className="contract-icon-button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </header>

        <form id="cs-modal-form" className="cs-modal__body" onSubmit={handleSubmit}>
          {loading ? (
            <p role="status" style={{ margin: 0, color: "#475569" }}>
              Đang tải dịch vụ của hợp đồng…
            </p>
          ) : (
            <>
              <div className="ee-alert ee-alert--info ee-alert--compact">
                <Info size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
                <span>
                  {!canEdit ? (
                    "Hợp đồng đã kết thúc nên chỉ có thể xem lại cấu hình dịch vụ."
                  ) : snapshot?.lastInvoicedYear && snapshot?.lastInvoicedMonth ? (
                    <>
                      Hóa đơn tháng gần nhất đã tạo:{" "}
                      <strong>
                        {String(snapshot.lastInvoicedMonth).padStart(2, "0")}/
                        {snapshot.lastInvoicedYear}
                      </strong>
                      . Mọi điều chỉnh tại đây chỉ áp dụng cho các hóa đơn từ{" "}
                      <strong>tháng {displayMonth(effectiveMonth)}</strong> trở đi
                      và <strong>không ảnh hưởng</strong> đến hóa đơn đã tạo.
                    </>
                  ) : (
                    <>
                      Hợp đồng chưa có hóa đơn tháng nào. Các dịch vụ và giá trị
                      lưu tại đây sẽ áp dụng cho các hóa đơn từ{" "}
                      <strong>tháng {displayMonth(effectiveMonth)}</strong> trở đi.
                    </>
                  )}
                </span>
              </div>

              {canEdit && (
                <div className="cs-modal__meta">
                  <label className="cs-modal__period-field">
                    Áp dụng từ kỳ hóa đơn
                    <input
                      type="month"
                      required
                      min={earliestMonth || undefined}
                      value={effectiveMonth}
                      disabled={saving}
                      onChange={(e) => {
                        setEffectiveMonth(e.target.value);
                        setError("");
                      }}
                    />
                  </label>
                  <p className="cs-modal__period-note">
                    Hiệu lực từ ngày{" "}
                    <strong>{displayDate(effectiveDate)}</strong>. Kỳ sớm nhất có
                    thể chỉnh là{" "}
                    <strong>tháng {displayMonth(earliestMonth)}</strong>.
                  </p>
                </div>
              )}

              {visibleServices.length === 0 ? (
                <p style={{ margin: 0, color: "#64748b" }}>
                  Khu trọ chưa có dịch vụ nào. Bạn có thể tạo danh mục dịch vụ tại
                  trang tính tiền phòng.
                </p>
              ) : (
                <div className="cs-modal__list">
                  {visibleServices.map((svc) => {
                    const key = String(svc.id);
                    const selected = selectedMap[key];
                    const baseline = baselineAtEffective.get(key);
                    const qty = Number(selected?.quantity || 0);
                    const price =
                      selected?.customPrice !== "" && selected?.customPrice != null
                        ? Number(selected.customPrice)
                        : Number(svc.defaultPrice ?? 0);

                    const isAdded = Boolean(selected && !baseline);
                    const isStopped = Boolean(!selected && baseline);
                    const isModified = Boolean(
                      selected &&
                        baseline &&
                        (Number(selected.quantity) !== Number(baseline.quantity) ||
                          price !== Number(baseline.unitPrice ?? 0)),
                    );

                    return (
                      <div
                        key={svc.id}
                        className={`cs-modal__row ${
                          selected
                            ? "is-selected"
                            : isStopped
                              ? "is-stopping"
                              : ""
                        }`}
                      >
                        <div className="cs-modal__row-head">
                          <label className="cs-modal__check">
                            <input
                              type="checkbox"
                              checked={Boolean(selected)}
                              disabled={!canEdit || saving}
                              onChange={(e) =>
                                toggleService(svc, e.target.checked)
                              }
                            />
                            <span>
                              <span className="cs-modal__service-name">
                                {svc.name}
                              </span>
                              <span className="cs-modal__service-unit">
                                · {svc.unit || "lần"} · mặc định{" "}
                                {svc.defaultPrice != null
                                  ? money(svc.defaultPrice)
                                  : "chưa có"}
                              </span>
                            </span>
                          </label>
                          <div>
                            {!svc.isActive && (
                              <span className="cs-modal__badge cs-modal__badge--inactive">
                                Ngừng danh mục
                              </span>
                            )}{" "}
                            {canEdit && isAdded && (
                              <span className="cs-modal__badge cs-modal__badge--added">
                                Mới thêm
                              </span>
                            )}
                            {canEdit && isModified && (
                              <span className="cs-modal__badge cs-modal__badge--modified">
                                Đã điều chỉnh
                              </span>
                            )}
                            {canEdit && isStopped && (
                              <span className="cs-modal__badge cs-modal__badge--stopped">
                                Ngừng từ {displayMonth(effectiveMonth)}
                              </span>
                            )}
                          </div>
                        </div>

                        {selected && (
                          <div className="cs-modal__fields">
                            <label className="cs-modal__field">
                              Số lượng
                              <input
                                type="number"
                                min="1"
                                step="1"
                                required
                                disabled={!canEdit || saving}
                                value={selected.quantity}
                                onChange={(e) =>
                                  updateField(svc.id, "quantity", e.target.value)
                                }
                              />
                            </label>
                            <label className="cs-modal__field">
                              Đơn giá áp dụng (₫)
                              <MoneyInput
                                allowDecimal
                                disabled={!canEdit || saving}
                                value={selected.customPrice}
                                onValueChange={(val) =>
                                  updateField(svc.id, "customPrice", val)
                                }
                                placeholder={
                                  svc.defaultPrice != null
                                    ? String(svc.defaultPrice)
                                    : "Nhập đơn giá"
                                }
                              />
                            </label>
                            <div className="cs-modal__subtotal">
                              <span>Thành tiền / tháng</span>
                              <strong>
                                {qty > 0 && Number.isFinite(price)
                                  ? money(qty * price)
                                  : "—"}
                              </strong>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="cs-modal__summary">
                <span>
                  Tổng dịch vụ dự kiến cho hóa đơn từ{" "}
                  <strong>{displayMonth(effectiveMonth)}</strong> (
                  {selectedEntries.length} dịch vụ)
                </span>
                <strong>{money(estimatedTotal)}</strong>
              </div>

              {(snapshot?.assignments?.length || 0) > 0 && (
                <details className="cs-modal__history">
                  <summary>
                    Lịch sử &amp; mốc áp dụng dịch vụ của hợp đồng (
                    {snapshot.assignments.length})
                  </summary>
                  <ul className="cs-modal__history-list">
                    {snapshot.assignments.map((item) => (
                      <li key={item.id}>
                        <span>
                          <strong>{item.serviceName}</strong> ·{" "}
                          {item.quantity} × {money(item.unitPrice)}
                        </span>
                        <span>
                          {displayDate(item.startDate)} →{" "}
                          {item.endDate
                            ? displayDate(item.endDate)
                            : "Đang áp dụng"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {(validationError || error) && (
                <p
                  className="contract-message contract-message--error"
                  role="alert"
                  style={{ margin: 0 }}
                >
                  {error || validationError}
                </p>
              )}
            </>
          )}
        </form>

        <footer className="cs-modal__footer">
          {onOpenRoomBilling && roomId && (
            <button
              type="button"
              className="cs-modal__billing-link"
              onClick={() => {
                onClose();
                onOpenRoomBilling();
              }}
              disabled={saving}
            >
              <ExternalLink size={14} aria-hidden="true" />
              Mở trang tính tiền phòng
            </button>
          )}
          <div className="cs-modal__footer-actions">
            <button
              type="button"
              className="contract-button contract-button--ghost"
              onClick={onClose}
              disabled={saving}
            >
              {canEdit ? "Hủy" : "Đóng"}
            </button>
            {canEdit && (
              <button
                type="submit"
                form="cs-modal-form"
                className="contract-button contract-button--primary"
                disabled={loading || saving || Boolean(validationError)}
              >
                {saving ? "Đang lưu…" : "Lưu dịch vụ cho kỳ tiếp theo"}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}

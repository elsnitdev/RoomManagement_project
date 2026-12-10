import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  CreditCard,
  DoorOpen,
  FilePlus,
  FileText,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import { billingApi } from "../../services/api/billingApi";
import { useNotFound } from "../../contexts/NotFoundContext";
import { isNotFoundError } from "../../utils/isNotFoundError";
import BillingPriorityBoard from "./BillingPriorityBoard";
import InvoiceCodeBox, {
  invoiceTablePeriodLabel,
  invoiceTablePeriodSubtext,
  invoiceTitle,
} from "./InvoiceCodeBox";
import MoneyInput from "./MoneyInput";
import OneOffInvoiceForm from "./OneOffInvoiceForm";
import { useConfirmDialog } from "../common/ConfirmDialog";
import {
  DraftItemsEditor,
  InvoiceAdjustmentEditor,
  InvoiceAdjustmentHistory,
} from "./InvoiceEditing";
import LandlordPaymentPanel from "./LandlordPaymentPanel";
import InvoicePaymentHistory from "./InvoicePaymentHistory";
import InvoiceActionDialog from "./InvoiceActionDialog";
import OverpaymentRefund from "./OverpaymentRefund";
import { invoiceDisplayMetrics } from "./invoiceDisplay";
import { previousBillingMonth } from "./billingPeriod";
import "../../styles/billing-live.css";

const money = (value) =>
  new Intl.NumberFormat("vi-VN").format(Number(value || 0)) + " ₫";
const formatDate = (value) =>
  value && /^\d{4}-\d{2}-\d{2}/.test(value)
    ? value.slice(0, 10).split("-").reverse().join("/")
    : value || "—";
const errorOf = (error) => error?.message || "Không thể hoàn tất thao tác.";
const monthLabel = (invoice) =>
  invoice.billingMonth
    ? `${invoice.billingMonth}/${invoice.billingYear}`
    : invoice.type === "Deposit"
      ? "Tiền cọc"
      : "Hóa đơn khác";
const statusLabel = {
  Draft: "Bản nháp",
  Issued: "Đã phát hành",
  Cancelled: "Đã hủy",
  Paid: "Đã thanh toán",
  Partial: "Đã thu một phần",
  Unpaid: "Chưa thanh toán",
  Overdue: "Quá hạn",
  Credit: "Dư tiền",
};

export default function LandlordBilling({
  invoiceId,
  initialPropertyId,
  initialRoomId,
  initialStatus,
  navigate,
}) {
  return invoiceId ? (
    <InvoiceDetailPage
      key={invoiceId}
      invoiceId={invoiceId}
      navigate={navigate}
    />
  ) : (
    <LandlordBillingList
      key={`${initialPropertyId || ""}:${initialRoomId || ""}:${initialStatus || ""}`}
      initialPropertyId={initialPropertyId}
      initialRoomId={initialRoomId}
      initialStatus={initialStatus}
      navigate={navigate}
    />
  );
}

function LandlordBillingList({
  initialPropertyId,
  initialRoomId,
  initialStatus,
  navigate,
}) {
  const [properties, setProperties] = useState([]);
  const [propertyId, setPropertyId] = useState(initialPropertyId || "");
  const [rooms, setRooms] = useState([]);
  const [roomId, setRoomId] = useState(initialRoomId || "");
  const [listStatus, setListStatus] = useState(
    initialStatus !== undefined ? initialStatus : initialRoomId ? "" : "Unpaid",
  );
  const [listPeriod, setListPeriod] = useState("");
  const [contractLookup, setContractLookup] = useState(null);
  const [month, setMonth] = useState(previousBillingMonth);
  const [lookupError, setLookupError] = useState("");
  const [worklist, setWorklist] = useState([]);
  const [worklistError, setWorklistError] = useState("");
  const [worklistLoading, setWorklistLoading] = useState(false);
  const [attention, setAttention] = useState({
    unpaid: [],
    pendingPayments: [],
  });
  const [attentionError, setAttentionError] = useState("");
  const [attentionLoading, setAttentionLoading] = useState(false);
  const [previewRequested, setPreviewRequested] = useState(false);
  const [contractId, setContractId] = useState("");
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [preview, setPreview] = useState(null);
  const [activeCreateModal, setActiveCreateModal] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [meta, setMeta] = useState(null);
  const [listSort, setListSort] = useState("");
  const displayedInvoices = useMemo(() => {
    let filtered = invoices;
    if (listStatus === "Unpaid") {
      filtered = invoices.filter(
        (item) =>
          ["Unpaid", "Partial", "Overdue"].includes(item.displayStatus) ||
          Number(item.amountDue) > 0,
      );
    } else if (listStatus === "Overdue") {
      filtered = invoices.filter((item) => item.displayStatus === "Overdue");
    } else if (listStatus === "Paid") {
      filtered = invoices.filter(
        (item) => item.displayStatus === "Paid" || Number(item.amountDue) <= 0,
      );
    }
    if (!listSort) return filtered;
    const periodKey = (item) =>
      item.billingYear && item.billingMonth
        ? item.billingYear * 100 + item.billingMonth
        : null;
    const dir = listSort === "period_asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const aKey = periodKey(a);
      const bKey = periodKey(b);
      if (aKey !== null && bKey !== null && aKey !== bKey) {
        return (aKey - bKey) * dir;
      }
      if (aKey !== null && bKey === null) return -1;
      if (aKey === null && bKey !== null) return 1;
      return (
        String(a.issueDate || "").localeCompare(String(b.issueDate || "")) * dir
      );
    });
  }, [invoices, listStatus, listSort]);
  const { confirm, confirmDialog } = useConfirmDialog();
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [revision, setRevision] = useState(0);
  const needsContracts =
    displayedInvoices.length > 0 ||
    activeCreateModal === "monthly" ||
    activeCreateModal === "oneoff";
  const contractsLoaded = contractLookup?.propertyId === propertyId;
  const contracts = contractsLoaded ? contractLookup.rows : [];
  const contractError = contractsLoaded ? contractLookup.error : "";

  useEffect(() => {
    if (!initialRoomId && !initialStatus) return;
    const timer = setTimeout(() => {
      document
        .getElementById("bill-invoices-list")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => clearTimeout(timer);
  }, [initialRoomId, initialStatus]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    billingApi
      .properties(controller.signal)
      .then((response) => {
        setProperties(response.data || []);
        setPropertyId((current) =>
          current && response.data?.some((item) => item.id === current)
            ? current
            : response.data?.[0]?.id || "",
        );
      })
      .catch((cause) => {
        if (cause.name !== "AbortError") setError(errorOf(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    setRooms([]);
    setLookupError("");
    if (!propertyId) return;
    const controller = new AbortController();
    billingApi
      .rooms(propertyId, controller.signal)
      .then(({ data }) => {
        if (!controller.signal.aborted) setRooms(data || []);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setLookupError(errorOf(cause));
      });
    return () => controller.abort();
  }, [propertyId]);
  useEffect(() => {
    if (!propertyId || !needsContracts || contractsLoaded) return;
    const controller = new AbortController();
    billingApi
      .contracts(propertyId, controller.signal)
      .then(({ data }) => {
        if (!controller.signal.aborted)
          setContractLookup({ propertyId, rows: data || [] });
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setContractLookup({ propertyId, rows: [], error: errorOf(cause) });
      });
    return () => controller.abort();
  }, [propertyId, needsContracts, contractsLoaded]);
  useEffect(() => {
    if (!propertyId) {
      setInvoices([]);
      setMeta(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    billingApi
      .invoices(propertyId, page, controller.signal, roomId || undefined, {
        status:
          listStatus === "Unpaid" ||
          listStatus === "Overdue" ||
          listStatus === "Paid"
            ? "Issued"
            : listStatus || undefined,
        year: listPeriod ? Number(listPeriod.slice(0, 4)) : undefined,
        month: listPeriod ? Number(listPeriod.slice(5, 7)) : undefined,
      })
      .then((invoiceResponse) => {
        if (controller.signal.aborted) return;
        setInvoices(invoiceResponse.data || []);
        setMeta(invoiceResponse.meta);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(errorOf(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [propertyId, roomId, listStatus, listPeriod, page, revision]);
  useEffect(() => {
    if (!propertyId || !month) {
      setWorklist([]);
      setWorklistError("");
      setWorklistLoading(false);
      return;
    }
    const selectedProperty = properties.find((item) => item.id === propertyId);
    if (selectedProperty && !selectedProperty.isActive) {
      setWorklist([]);
      setWorklistError("");
      setWorklistLoading(false);
      return;
    }
    const controller = new AbortController();
    setWorklistLoading(true);
    setWorklist([]);
    setWorklistError("");
    const [year, billingMonth] = month.split("-").map(Number);
    billingApi
      .monthlyWorklist(propertyId, year, billingMonth, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setWorklist(result.items || []);
          setWorklistError("");
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted && cause.name !== "AbortError") {
          setWorklist([]);
          setWorklistError(
            cause.status === 404
              ? cause.details?.code === "PROPERTY_NOT_FOUND"
                ? "Không tìm thấy khu trọ đang hoạt động. Hãy tải lại danh sách khu trọ."
                : "API đang chạy chưa có chức năng Việc cần chốt. Hãy cập nhật hoặc khởi động lại API."
              : errorOf(cause),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setWorklistLoading(false);
      });
    return () => controller.abort();
  }, [propertyId, month, revision, properties]);
  useEffect(() => {
    if (!propertyId) {
      setAttention({ unpaid: [], pendingPayments: [] });
      setAttentionError("");
      setAttentionLoading(false);
      return;
    }
    const controller = new AbortController();
    setAttentionLoading(true);
    setAttention({ unpaid: [], pendingPayments: [] });
    setAttentionError("");
    billingApi
      .invoiceAttention(propertyId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setAttention(result || { unpaid: [], pendingPayments: [] });
          setAttentionError("");
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted && cause.name !== "AbortError") {
          setAttention({ unpaid: [], pendingPayments: [] });
          setAttentionError(errorOf(cause));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setAttentionLoading(false);
      });
    return () => controller.abort();
  }, [propertyId, revision]);
  useEffect(() => {
    if (!previewRequested || !propertyId || !contractId || !month) return;
    const [year, billingMonth] = month.split("-").map(Number);
    billingApi
      .preview(propertyId, {
        contractId,
        year,
        month: billingMonth,
        discountAmount: Number(discountAmount || 0),
        discountReason:
          Number(discountAmount || 0) > 0 ? discountReason.trim() : null,
      })
      .then((res) => {
        setPreview(res);
        setActiveCreateModal("monthly");
      })
      .catch(() => setPreview(null));
    setPreviewRequested(false);
  }, [
    previewRequested,
    propertyId,
    contractId,
    month,
    discountAmount,
    discountReason,
  ]);

  function changeProperty(value) {
    setPropertyId(value);
    setInvoices([]);
    setContractLookup(null);
    setRoomId("");
    setListStatus("Unpaid");
    setListPeriod("");
    setPage(1);
    setPreview(null);
    setActiveCreateModal(null);
    setContractId("");
  }
  const period = month.split("-").map(Number);
  const monthlyPayload = {
    contractId,
    year: period[0],
    month: period[1],
    discountAmount: Number(discountAmount || 0),
    discountReason:
      Number(discountAmount || 0) > 0 ? discountReason.trim() : null,
  };
  const discountInvalid =
    !Number.isFinite(Number(discountAmount || 0)) ||
    Number(discountAmount || 0) < 0 ||
    (Number(discountAmount || 0) > 0 && !discountReason.trim());
  async function action(request, message, after) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await request();
      setSuccess(message);
      setRevision((value) => value + 1);
      after?.(result);
    } catch (cause) {
      setError(errorOf(cause));
    } finally {
      setBusy(false);
    }
  }
  const roomName = (id) =>
    rooms.find((room) => room.id === id)?.roomNumber || id?.slice(0, 8) || "—";
  const selectedContract = contracts.find((item) => item.id === contractId);
  const activeContracts = contracts.filter(
    (item) => item.status === "Active" || item.status === "PendingSettlement",
  );
  const tenantsFor = (contractId) =>
    contracts.find((contract) => contract.id === contractId)?.tenants;
  const contractLoadError = contractError && (
    <div>
      <p className="bill-error" role="alert">
        Không tải được hợp đồng. {contractError}
      </p>
      <button
        className="bill-button bill-button--secondary"
        type="button"
        onClick={() => setContractLookup(null)}
      >
        Thử tải hợp đồng lại
      </button>
    </div>
  );
  function openWorkItem(item) {
    if (item.invoiceId) {
      navigate(`landlord/billing/${item.invoiceId}`);
      return;
    }
    if (item.status === "MissingInputs" || item.status === "NeedsAttention") {
      const missingMeter = item.missingInputs?.some(
        (input) => input === "ElectricityReading" || input === "WaterReading",
      );
      navigate(
        `landlord/utilities/${propertyId}/${missingMeter ? `meters/${month}` : `inputs/${item.roomId}`}`,
      );
      return;
    }
    setRoomId(item.roomId);
    setContractId(item.contractId);
    setPreview(null);
    setPreviewRequested(true);
    setActiveCreateModal("monthly");
  }

  return (
    <div className="bill-page">
      <header className="bill-header">
        <div>
          <span>QUẢN LÝ THU TIỀN</span>
          <h1>Hóa đơn</h1>
          <p>Lập, phát hành và theo dõi thanh toán hóa đơn của người thuê.</p>
        </div>
        <label>
          Khu trọ
          <select
            value={propertyId}
            onChange={(event) => changeProperty(event.target.value)}
          >
            <option value="">Chọn khu trọ</option>
            {properties.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      </header>
      {!propertyId && !loading && (
        <p className="bill-empty">Bạn chưa có khu trọ để lập hóa đơn.</p>
      )}
      {propertyId && (
        <>
          <BillingPriorityBoard
            key={`${propertyId}/${month}`}
            propertyId={propertyId}
            onBillingChanged={() => setRevision((value) => value + 1)}
            month={month}
            onMonthChange={(value) => {
              setMonth(value);
              setPreview(null);
            }}
            worklist={worklist}
            worklistError={worklistError}
            worklistLoading={worklistLoading}
            attention={attention}
            attentionError={attentionError}
            attentionLoading={attentionLoading}
            roomName={roomName}
            onWorkItem={openWorkItem}
            onOpenMeters={() =>
              navigate(`landlord/utilities/${propertyId}/meters/${month}`)
            }
            onOpenUtilityInputs={() =>
              navigate(`landlord/utilities/${propertyId}/inputs`)
            }
            onOpenMonthlyBatch={() =>
              navigate(`landlord/billing/monthly/${propertyId}/${month}`)
            }
            onFocusUnpaid={() => {
              setListStatus("Unpaid");
              setPage(1);
              document
                .getElementById("bill-invoices-list")
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            onOpenInvoice={(id) => navigate(`landlord/billing/${id}`)}
          />
          {/* Quick Action Bar for Manual Invoicing */}
          <div className="bill-quick-bar">
            <div className="bill-quick-bar__intro">
              <div className="bill-quick-bar__icon-wrap">
                <FilePlus size={18} />
              </div>
              <div>
                <span className="bill-quick-bar__title">
                  Lập hóa đơn thủ công
                </span>
                <p className="bill-quick-bar__subtitle">
                  Tạo hóa đơn tháng riêng lẻ, xem hóa đơn tiền cọc hoặc các
                  khoản chi phí phát sinh
                </p>
              </div>
            </div>
            <div className="bill-quick-bar__buttons">
              {/* <button
                type="button"
                className="bill-button bill-button--secondary bill-btn-compact"
                onClick={() => setActiveCreateModal("monthly")}
              >
                <Calendar size={14} />
                <span>Hóa đơn tháng</span>
              </button> */}
              <button
                type="button"
                className="bill-button bill-button--secondary bill-btn-compact"
                onClick={() => setActiveCreateModal("deposit")}
              >
                <ShieldCheck size={14} />
                <span>Hóa đơn cọc</span>
              </button>
              <button
                type="button"
                className="bill-button bill-button--secondary bill-btn-compact"
                onClick={() => setActiveCreateModal("oneoff")}
              >
                <Plus size={14} />
                <span>Hóa đơn phát sinh</span>
              </button>
            </div>
          </div>

          {/* Popup 1: Tạo hóa đơn tháng */}
          {activeCreateModal === "monthly" && (
            <InvoiceActionDialog
              title="Tạo hóa đơn tháng"
              onClose={() => {
                setActiveCreateModal(null);
                setPreview(null);
              }}
            >
              <div className="bill-modal-content">
                <p className="bill-modal-desc">
                  Hợp đồng đang hoạt động hoặc chờ tất toán có thể lập hóa đơn
                  tháng. Hợp đồng chờ tất toán chỉ được lập kỳ bàn giao.
                </p>
                {contractLoadError}
                <div
                  className="bill-form bill-form--inline"
                  style={{ marginTop: "12px" }}
                >
                  <label>
                    Hợp đồng
                    <select
                      value={contractId}
                      disabled={!contractsLoaded || !!contractError}
                      onChange={(event) => {
                        setContractId(event.target.value);
                        const contract = contracts.find(
                          (item) => item.id === event.target.value,
                        );
                        if (
                          contract?.status === "PendingSettlement" &&
                          contract.handoverOn
                        )
                          setMonth(contract.handoverOn.slice(0, 7));
                        setPreview(null);
                      }}
                    >
                      <option value="">
                        {contractsLoaded
                          ? "Chọn hợp đồng"
                          : "Đang tải hợp đồng…"}
                      </option>
                      {activeContracts.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.contractCode} · Phòng {roomName(item.roomId)}
                          {item.status === "PendingSettlement"
                            ? " · Hóa đơn cuối"
                            : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Kỳ hóa đơn
                    <input
                      type="month"
                      min={
                        selectedContract?.status === "PendingSettlement" &&
                        selectedContract.handoverOn
                          ? selectedContract.handoverOn.slice(0, 7)
                          : "2000-01"
                      }
                      max={
                        selectedContract?.status === "PendingSettlement" &&
                        selectedContract.handoverOn
                          ? selectedContract.handoverOn.slice(0, 7)
                          : "2100-12"
                      }
                      value={month}
                      onChange={(event) => {
                        setMonth(event.target.value);
                        setPreview(null);
                      }}
                    />
                  </label>
                  <label>
                    Giảm trừ thủ công (₫)
                    <MoneyInput
                      value={discountAmount}
                      onValueChange={(val) => {
                        setDiscountAmount(val);
                        setPreview(null);
                      }}
                      placeholder="0"
                    />
                  </label>
                  {Number(discountAmount || 0) > 0 && (
                    <label>
                      Lý do giảm trừ *
                      <input
                        type="text"
                        maxLength={255}
                        value={discountReason}
                        onChange={(event) => {
                          setDiscountReason(event.target.value);
                          setPreview(null);
                        }}
                        placeholder="Ví dụ: hỗ trợ phí dịch vụ tháng đầu"
                      />
                    </label>
                  )}
                  <button
                    className="bill-button bill-btn-compact"
                    type="button"
                    disabled={!contractId || !month || busy || discountInvalid}
                    onClick={() =>
                      action(
                        () => billingApi.preview(propertyId, monthlyPayload),
                        "Đã tính bản xem trước.",
                        setPreview,
                      )
                    }
                  >
                    Xem trước
                  </button>
                </div>
                {preview && (
                  <div className="bill-preview" style={{ marginTop: "16px" }}>
                    <h3>
                      Bản xem trước · {preview.month}/{preview.year}
                    </h3>
                    <p>Hạn thanh toán: {preview.dueDate}</p>
                    <MeterReadingSummary preview={preview} />
                    <InvoiceItems items={preview.items} />
                    {Number(discountAmount || 0) > 0 && (
                      <p className="bill-hint">
                        Giảm trừ {money(discountAmount)}: {discountReason}
                      </p>
                    )}
                    <div className="bill-total">
                      <span>Tổng cộng</span>
                      <strong>{money(preview.totalAmount)}</strong>
                    </div>
                    <button
                      className="bill-button"
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        const ok = await confirm({
                          title: "Tạo bản nháp hóa đơn",
                          message: `Tạo bản nháp hóa đơn kỳ ${preview.month}/${preview.year} với tổng cộng ${money(preview.totalAmount)}?`,
                          confirmLabel: "Tạo bản nháp",
                          tone: "primary",
                        });
                        if (!ok) return;
                        action(
                          () =>
                            billingApi.createMonthly(propertyId, {
                              ...monthlyPayload,
                              previewVersion: preview.version,
                            }),
                          "Đã tạo hóa đơn nháp.",
                          (result) => {
                            setPreview(null);
                            setActiveCreateModal(null);
                            setRevision((value) => value + 1);
                            navigate(`landlord/billing/${result.id}`);
                          },
                        );
                      }}
                    >
                      Tạo bản nháp
                    </button>
                  </div>
                )}
                {!preview && (
                  <p className="bill-hint" style={{ marginTop: "12px" }}>
                    Cần có giá điện nước và chỉ số của cả điện, nước cho kỳ này.{" "}
                    <a href={`#/landlord/utilities/${propertyId}/inputs`}>
                      Kiểm tra đơn giá
                    </a>
                    {" hoặc "}
                    <a
                      href={`#/landlord/utilities/${propertyId}/meters/${month}`}
                    >
                      ghi chỉ số
                    </a>
                    .
                  </p>
                )}
              </div>
            </InvoiceActionDialog>
          )}

          {/* Popup 2: Hóa đơn tiền cọc */}
          {activeCreateModal === "deposit" && (
            <InvoiceActionDialog
              title="Hóa đơn tiền cọc"
              onClose={() => setActiveCreateModal(null)}
            >
              <div className="bill-modal-content">
                <p className="bill-modal-desc">
                  Hợp đồng mới có tiền cọc sẽ tự động phát hành hóa đơn. Với hợp
                  đồng cũ chưa có hóa đơn cọc, mở chi tiết hợp đồng để tạo bản
                  nháp và kiểm tra trước khi phát hành.
                </p>
                <div className="bill-actions" style={{ marginTop: "18px" }}>
                  <button
                    className="bill-button bill-button--primary bill-btn-compact"
                    type="button"
                    onClick={() => {
                      setActiveCreateModal(null);
                      navigate("landlord/contracts/new");
                    }}
                  >
                    Tạo hợp đồng mới
                  </button>
                  <button
                    className="bill-button bill-button--secondary bill-btn-compact"
                    type="button"
                    onClick={() => {
                      setActiveCreateModal(null);
                      navigate("landlord/contracts");
                    }}
                  >
                    Xem danh sách hợp đồng
                  </button>
                </div>
              </div>
            </InvoiceActionDialog>
          )}

          {/* Popup 3: Hóa đơn phát sinh */}
          {activeCreateModal === "oneoff" && (
            <InvoiceActionDialog
              title="Hóa đơn riêng lẻ / Phát sinh"
              onClose={() => setActiveCreateModal(null)}
            >
              <div className="bill-modal-content">
                <p className="bill-modal-desc" style={{ marginBottom: "14px" }}>
                  Thu phí sửa chữa hoặc khoản phát sinh ngoài hóa đơn tháng.
                </p>
                {contractError ? (
                  contractLoadError
                ) : !contractsLoaded ? (
                  <p role="status">Đang tải hợp đồng…</p>
                ) : (
                  <OneOffInvoiceForm
                    propertyId={propertyId}
                    properties={properties}
                    rooms={rooms}
                    contracts={contracts}
                    roomName={roomName}
                    onCreated={(result) => {
                      setActiveCreateModal(null);
                      setRevision((value) => value + 1);
                      navigate(`landlord/billing/${result.id}`);
                    }}
                  />
                )}
              </div>
            </InvoiceActionDialog>
          )}

          <section className="bill-card" id="bill-invoices-list">
            <div className="bill-card-head">
              <div className="bill-card-head__title">
                <h2>Danh sách hóa đơn</h2>
                <p>
                  {roomId ? (
                    <>
                      Đang xem hóa đơn <strong>Phòng {roomName(roomId)}</strong>
                      {listPeriod ? ` · Kỳ ${listPeriod}` : ""}.
                    </>
                  ) : listPeriod ? (
                    <>
                      Đang lọc hóa đơn trong kỳ <strong>{listPeriod}</strong>.
                    </>
                  ) : (
                    "Theo dõi tình trạng thanh toán, phát hành và công nợ của các phòng"
                  )}
                </p>
              </div>
            </div>

            <div className="bill-toolbar">
              {/* Status Pill Filter Tabs */}
              <div
                className="bill-filter-pills"
                role="tablist"
                aria-label="Lọc theo trạng thái"
              >
                {[
                  { id: "Unpaid", label: "Chưa thanh toán" },
                  { id: "", label: "Tất cả" },
                  { id: "Draft", label: "Bản nháp" },
                  { id: "Issued", label: "Đã phát hành" },
                  { id: "Overdue", label: "Quá hạn" },
                  { id: "Paid", label: "Đã thanh toán" },
                  { id: "Cancelled", label: "Đã hủy" },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={listStatus === item.id}
                    className={`bill-filter-pill ${
                      listStatus === item.id ? "is-active" : ""
                    }`}
                    onClick={() => {
                      setListStatus(item.id);
                      setPage(1);
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Bộ chọn phòng và kỳ tháng */}
              <div className="bill-filter-controls">
                <div
                  className={`bill-filter-item ${roomId ? "is-active" : ""}`}
                >
                  <span className="bill-filter-item__icon" aria-hidden="true">
                    <DoorOpen size={16} />
                  </span>
                  <select
                    className="bill-filter-select"
                    aria-label="Lọc theo phòng"
                    value={roomId}
                    onChange={(event) => {
                      setRoomId(event.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">Tất cả phòng ({rooms.length})</option>
                    {rooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        Phòng {room.roomNumber}
                        {room.roomName ? ` · ${room.roomName}` : ""}
                      </option>
                    ))}
                  </select>
                  {roomId && (
                    <button
                      type="button"
                      className="bill-filter-clear-btn"
                      title="Bỏ lọc theo phòng"
                      onClick={() => {
                        setRoomId("");
                        setPage(1);
                      }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <div
                  className={`bill-filter-item ${listPeriod ? "is-active" : ""}`}
                >
                  <span className="bill-filter-item__icon" aria-hidden="true">
                    <Calendar size={16} />
                  </span>
                  <input
                    type="month"
                    className="bill-filter-month"
                    aria-label="Lọc theo kỳ tháng"
                    value={listPeriod}
                    onChange={(event) => {
                      setListPeriod(event.target.value);
                      setPage(1);
                    }}
                  />
                  {listPeriod && (
                    <button
                      type="button"
                      className="bill-filter-clear-btn"
                      title="Bỏ lọc theo kỳ tháng"
                      onClick={() => {
                        setListPeriod("");
                        setPage(1);
                      }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <div
                  className={`bill-filter-item ${listSort ? "is-active" : ""}`}
                >
                  <span className="bill-filter-item__icon" aria-hidden="true">
                    <ArrowUpDown size={16} />
                  </span>
                  <select
                    className="bill-filter-select"
                    aria-label="Sắp xếp theo hóa đơn tháng"
                    value={listSort}
                    onChange={(event) => setListSort(event.target.value)}
                  >
                    <option value="">Sắp xếp: Mặc định</option>
                    <option value="period_desc">Hóa đơn tháng: Mới nhất</option>
                    <option value="period_asc">Hóa đơn tháng: Cũ nhất</option>
                  </select>
                  {listSort && (
                    <button
                      type="button"
                      className="bill-filter-clear-btn"
                      title="Bỏ sắp xếp"
                      onClick={() => setListSort("")}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {(roomId || listPeriod || listSort) && (
                  <button
                    type="button"
                    className="bill-filter-reset-btn"
                    title="Đặt lại toàn bộ bộ lọc"
                    onClick={() => {
                      setRoomId("");
                      setListPeriod("");
                      setListSort("");
                      setPage(1);
                    }}
                  >
                    <RotateCcw size={13} />
                    <span>Đặt lại</span>
                  </button>
                )}
              </div>
            </div>
            {loading ? (
              <p role="status">Đang tải...</p>
            ) : displayedInvoices.length ? (
              <div className="bill-table-wrap">
                <table className="bill-table">
                  <thead>
                    <tr>
                      <th>Kỳ hóa đơn</th>
                      <th>Phòng</th>
                      <th>Người thuê theo hợp đồng</th>
                      <th>Hạn thanh toán</th>
                      <th>Trạng thái</th>
                      <th>Còn phải thu</th>
                      <th style={{ textAlign: "right" }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedInvoices.map((item) => {
                      const periodSubtext = invoiceTablePeriodSubtext(item);
                      return (
                        <tr key={item.id}>
                          <td>
                            <strong>{invoiceTablePeriodLabel(item)}</strong>
                            {periodSubtext && <small>{periodSubtext}</small>}
                          </td>
                          <td>{roomName(item.roomId)}</td>
                          <td className="bill-tenant-cell">
                            {tenantsFor(item.contractId)
                              ?.map((tenant) => tenant.fullName)
                              .filter(Boolean)
                              .join(", ") ||
                              (contractsLoaded
                                ? "Chưa có thông tin"
                                : "Đang tải…")}
                          </td>
                          <td>{item.dueDate}</td>
                          <td>
                            <span
                              className="bill-payment-status"
                              data-status={item.displayStatus}
                            >
                              {statusLabel[item.displayStatus] ||
                                item.displayStatus}
                            </span>
                          </td>
                          <td>
                            <strong className="bill-amount-tabular">
                              {money(
                                item.status === "Draft"
                                  ? item.baseTotal
                                  : item.amountDue,
                              )}
                            </strong>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              className="bill-button bill-button--ghost bill-btn-compact"
                              type="button"
                              onClick={() =>
                                navigate(`landlord/billing/${item.id}`)
                              }
                            >
                              Chi tiết
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="bill-empty">
                {listStatus === "Unpaid"
                  ? "Không có hóa đơn nào chưa thanh toán."
                  : listStatus === "Overdue"
                    ? "Không có hóa đơn quá hạn nào."
                    : listStatus === "Paid"
                      ? "Không có hóa đơn đã thanh toán nào."
                      : roomId
                        ? "Phòng này chưa có hóa đơn."
                        : "Chưa có hóa đơn nào khớp với bộ lọc."}
              </p>
            )}
            <div className="bill-pagination">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((value) => value - 1)}
              >
                Trang trước
              </button>
              <span>
                Trang {page} / {Math.max(1, meta?.totalPages || 1)}
              </span>
              <button
                type="button"
                disabled={page >= (meta?.totalPages || 1)}
                onClick={() => setPage((value) => value + 1)}
              >
                Trang sau
              </button>
            </div>
          </section>
        </>
      )}
      {error && (
        <p className="bill-error" role="alert">
          {error}
        </p>
      )}
      {lookupError && (
        <p className="bill-error" role="alert">
          {lookupError}
        </p>
      )}
      {!activeCreateModal && needsContracts && contractLoadError}
      {success && (
        <p className="bill-success" role="status">
          {success}
        </p>
      )}
      {selectedContract && (
        <span className="sr-only">
          Hợp đồng đã chọn: {selectedContract.contractCode}
        </span>
      )}
      {confirmDialog}
    </div>
  );
}

function InvoiceDetailPage({ invoiceId, navigate }) {
  const { reportNotFound } = useNotFound();
  const { confirm, confirmDialog } = useConfirmDialog();
  const [detail, setDetail] = useState(null);
  const [location, setLocation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [revision, setRevision] = useState(0);
  const [selectedAction, setSelectedAction] = useState("");
  const [pendingPayments, setPendingPayments] = useState(0);
  const [hasPayments, setHasPayments] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    billingApi
      .landlordPayments(invoiceId, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) {
          const list = rows || [];
          setHasPayments(list.length > 0);
          setPendingPayments(
            list.filter((row) => row.status === "Pending").length,
          );
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setHasPayments(false);
          setPendingPayments(0);
        }
      });
    return () => controller.abort();
  }, [invoiceId, revision]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    billingApi
      .invoice(invoiceId, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setDetail(response);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        if (isNotFoundError(cause)) {
          reportNotFound({
            title: "Không tìm thấy hóa đơn",
            description:
              cause?.message ||
              "Hóa đơn không tồn tại, đã bị xóa hoặc bạn không có quyền truy cập.",
            backLabel: "Về danh sách hóa đơn",
            backPath: "landlord/billing",
          });
          return;
        }
        setError(errorOf(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [invoiceId, revision]);

  useEffect(() => {
    if (!detail?.summary?.roomId) return;
    const controller = new AbortController();
    billingApi
      .properties(controller.signal)
      .then(async (response) => {
        const results = await Promise.allSettled(
          (response.data || []).map(async (property) => {
            const rooms = await billingApi.rooms(
              property.id,
              controller.signal,
            );
            const room = (rooms.data || []).find(
              (item) => item.id === detail.summary.roomId,
            );
            return room ? { property, room } : null;
          }),
        );
        if (!controller.signal.aborted)
          setLocation(
            results.find(
              (result) => result.status === "fulfilled" && result.value,
            )?.value || null,
          );
      })
      .catch(() => {
        if (!controller.signal.aborted) setLocation(null);
      });
    return () => controller.abort();
  }, [detail?.summary?.roomId]);

  async function action(request, message) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await request();
      setSuccess(message);
      setSelectedAction("");
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(errorOf(cause));
    } finally {
      setBusy(false);
    }
  }

  const summary = detail?.summary;
  const metrics = useMemo(
    () => (summary ? invoiceDisplayMetrics(summary, detail?.items) : null),
    [summary, detail?.items],
  );
  const primaryTenantName =
    detail?.tenants?.find((person) => person.isContactPerson)?.fullName ||
    detail?.tenants?.[0]?.fullName ||
    "Chưa có thông tin";
  const roomDisplay =
    location?.room.roomNumber || summary?.roomId?.slice(0, 8) || "—";
  const isOverdue = summary?.displayStatus === "Overdue";
  const isPaid = Boolean(metrics?.isIssued && metrics.amountDue <= 0);
  const hasTransactions =
    hasPayments ||
    Number(summary?.totalPaid || 0) > 0 ||
    Number(summary?.totalRefunded || 0) > 0 ||
    Number(summary?.totalDepositApplied || 0) > 0 ||
    (detail?.adjustments || []).length > 0;

  return (
    <div className="bill-page bill-page--detail">
      <button
        className="bill-back"
        type="button"
        onClick={() => navigate("landlord/billing")}
      >
        <ArrowLeft size={16} aria-hidden="true" />
        <span>Danh sách hóa đơn</span>
      </button>
      <header className="bill-header bill-header--detail">
        <div>
          <span>CHI TIẾT HÓA ĐƠN</span>
          <h1>{summary ? invoiceTitle(summary) : "Hóa đơn"}</h1>
          <p>
            {summary
              ? `${location?.property.name || "Khu trọ"} · Phòng ${roomDisplay} · ${monthLabel(summary)}`
              : "Xem các khoản tiền và trạng thái thanh toán."}
          </p>
        </div>
        {summary && (
          <div className="bill-header-meta">
            <InvoiceCodeBox code={summary.code} />
            <strong
              className="bill-detail-status"
              data-status={summary.displayStatus}
            >
              <span className="bill-status-dot" aria-hidden="true" />
              {statusLabel[summary.displayStatus] || summary.displayStatus}
            </strong>
          </div>
        )}
      </header>
      {loading && (
        <p className="bill-card" role="status">
          Đang tải chi tiết hóa đơn…
        </p>
      )}
      {error && (
        <p className="bill-error" role="alert">
          {error}{" "}
          {(!summary || selectedAction === "issue") && (
            <button
              className="bill-link"
              type="button"
              onClick={() => setRevision((value) => value + 1)}
            >
              Tải lại hóa đơn
            </button>
          )}
        </p>
      )}
      {success && (
        <p className="bill-success" role="status">
          {success}
        </p>
      )}
      {summary && metrics && (
        <>
          <div className="bill-detail-actions" aria-label="Xử lý hóa đơn">
            <div className="bill-detail-actions__group">
              {metrics.isDraft ? (
                <>
                  <button
                    type="button"
                    className="bill-button bill-button--icon"
                    onClick={() => setSelectedAction("issue")}
                  >
                    <Send size={15} aria-hidden="true" />
                    <span>Phát hành hóa đơn</span>
                  </button>
                  <button
                    type="button"
                    className="bill-button bill-button--secondary bill-button--icon"
                    onClick={() => setSelectedAction("edit")}
                  >
                    <Pencil size={15} aria-hidden="true" />
                    <span>Chỉnh sửa khoản thu</span>
                  </button>
                  <button
                    type="button"
                    className="bill-button bill-button--secondary bill-button--icon"
                    disabled
                    title="Chỉ ghi nhận thanh toán sau khi phát hành hóa đơn"
                  >
                    <CreditCard size={15} aria-hidden="true" />
                    <span>Ghi nhận thanh toán</span>
                  </button>
                </>
              ) : metrics.isIssued ? (
                <>
                  <button
                    type="button"
                    className="bill-button bill-button--icon"
                    onClick={() => setSelectedAction("record")}
                  >
                    <CreditCard size={15} aria-hidden="true" />
                    <span>Ghi nhận thanh toán</span>
                  </button>
                  <button
                    type="button"
                    className={`bill-button bill-button--icon ${pendingPayments ? "bill-button--attention" : "bill-button--secondary"}`}
                    onClick={() => setSelectedAction("review")}
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />
                    <span>Duyệt yêu cầu thanh toán</span>
                    {pendingPayments > 0 && (
                      <span className="bill-action-count">
                        {pendingPayments}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="bill-button bill-button--secondary bill-button--icon"
                    disabled={
                      !["Monthly", "Damage", "Other"].includes(summary.type)
                    }
                    onClick={() => setSelectedAction("adjustment")}
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>Phụ thu / Giảm trừ</span>
                  </button>
                  {metrics.creditToRefund > 0 && (
                    <button
                      type="button"
                      className="bill-button bill-button--attention bill-button--icon"
                      onClick={() => setSelectedAction("refund")}
                    >
                      <span>Hoàn tiền thu vượt</span>
                    </button>
                  )}
                </>
              ) : (
                <span className="bill-detail-actions__cancelled">
                  Hóa đơn đã hủy — không thể chỉnh sửa hoặc ghi nhận thanh toán.
                </span>
              )}
            </div>
            {!metrics.isCancelled && !hasTransactions && (
              <div className="bill-detail-actions__danger">
                <button
                  type="button"
                  className="bill-button bill-button--danger bill-button--icon"
                  onClick={() => setSelectedAction("cancel")}
                >
                  <XCircle size={15} aria-hidden="true" />
                  <span>Hủy hóa đơn</span>
                </button>
              </div>
            )}
            {pendingPayments > 0 && (
              <p className="bill-action-note" role="status">
                Có {pendingPayments} yêu cầu thanh toán đang chờ duyệt.
              </p>
            )}
          </div>

          <section
            className="bill-card bill-summary-card"
            aria-labelledby="bill-detail-title"
          >
            <div className="bill-detail-head bill-detail-head--bordered">
              <div>
                <h2 id="bill-detail-title">Tổng quan hóa đơn</h2>
                <p className="bill-card-sub">
                  Tóm tắt số tiền, tiến độ thanh toán và thông tin phòng
                </p>
              </div>
              {location && (
                <div className="bill-nav-actions">
                  {summary.contractId && (
                    <button
                      className="bill-button bill-button--secondary bill-btn-compact"
                      type="button"
                      onClick={() =>
                        navigate(
                          `landlord/contracts/${location.property.id}/${summary.contractId}`,
                        )
                      }
                    >
                      <FileText size={14} aria-hidden="true" />
                      <span>Xem hợp đồng</span>
                    </button>
                  )}
                  <button
                    className="bill-button bill-button--secondary bill-btn-compact"
                    type="button"
                    onClick={() =>
                      navigate(
                        `landlord/billing/rooms/${location.property.id}/${location.room.id}`,
                      )
                    }
                  >
                    <Receipt size={14} aria-hidden="true" />
                    <span>Xem hóa đơn phòng này</span>
                  </button>
                </div>
              )}
            </div>

            <div className="bill-context-strip">
              <div>
                <span className="bill-context-strip__label">
                  Khu trọ · Phòng
                </span>
                <span className="bill-context-strip__value">
                  {location?.property.name || "Đang cập nhật"} · P.{roomDisplay}
                </span>
              </div>
              <div>
                <span className="bill-context-strip__label">
                  Người thuê chính
                </span>
                <span className="bill-context-strip__value">
                  {primaryTenantName}
                </span>
              </div>
              <div>
                <span className="bill-context-strip__label">
                  Hạn thanh toán
                </span>
                <span
                  className={`bill-context-strip__value ${isOverdue ? "bill-context-strip__value--danger" : ""}`}
                >
                  {formatDate(summary.dueDate)}
                </span>
              </div>
              <div>
                <span className="bill-context-strip__label">
                  Kỳ / Số khoản mục
                </span>
                <span className="bill-context-strip__value">
                  {monthLabel(summary)} · {(detail.items || []).length} khoản
                </span>
              </div>
            </div>

            {metrics.isDraft ? (
              <div className="bill-hero bill-hero--draft">
                <div className="bill-hero__row">
                  <div>
                    <span className="bill-hero__eyebrow bill-hero__eyebrow--primary">
                      BẢN NHÁP · TỔNG DỰ KIẾN CẦN THU
                    </span>
                    <div className="bill-hero__amount bill-amount-tabular">
                      {money(metrics.draftTotal)}
                    </div>
                    <p className="bill-hero__sub">
                      Hóa đơn chưa được phát hành — người thuê chưa nhìn thấy
                      hóa đơn này.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="bill-button bill-button--icon"
                    onClick={() => setSelectedAction("issue")}
                  >
                    <span>Phát hành ngay →</span>
                  </button>
                </div>
              </div>
            ) : metrics.isCancelled ? (
              <div className="bill-hero bill-hero--cancelled">
                <div>
                  <span className="bill-hero__eyebrow bill-hero__eyebrow--muted">
                    HÓA ĐƠN ĐÃ HỦY
                  </span>
                  <div className="bill-hero__amount bill-hero__amount--cancelled bill-amount-tabular">
                    {money(metrics.draftTotal)}
                  </div>
                  <p className="bill-hero__sub">
                    Hóa đơn này đã bị hủy và không còn hiệu lực thu tiền.
                  </p>
                </div>
              </div>
            ) : metrics.creditToRefund > 0 ? (
              <div className="bill-hero bill-hero--credit">
                <div className="bill-hero__split">
                  <div className="bill-hero__split-col">
                    <span className="bill-hero__eyebrow bill-hero__eyebrow--success">
                      {summary.type === "Deposit"
                        ? "TRẠNG THÁI TIỀN CỌC"
                        : "TRẠNG THÁI HÓA ĐƠN"}
                    </span>
                    <div className="bill-hero__amount bill-hero__amount--success bill-amount-tabular">
                      {money(0)}
                    </div>
                    <p className="bill-hero__sub">
                      Đã thanh toán đủ tổng hiệu lực{" "}
                      {money(metrics.effectiveTotal)}
                    </p>
                  </div>
                  <div className="bill-hero__split-col">
                    <span className="bill-hero__eyebrow bill-hero__eyebrow--warning">
                      TIỀN THU VƯỢT CẦN HOÀN
                    </span>
                    <div className="bill-hero__amount bill-hero__amount--warning bill-amount-tabular">
                      {money(metrics.creditToRefund)}
                    </div>
                    <p className="bill-hero__sub">
                      Cần đối soát và hoàn lại cho người thuê
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div
                className={`bill-hero ${isPaid ? "bill-hero--paid" : isOverdue ? "bill-hero--overdue" : "bill-hero--due"}`}
              >
                <div>
                  <span
                    className={`bill-hero__eyebrow ${isPaid ? "bill-hero__eyebrow--success" : isOverdue ? "bill-hero__eyebrow--danger" : "bill-hero__eyebrow--primary"}`}
                  >
                    {isPaid
                      ? "ĐÃ THANH TOÁN ĐỦ"
                      : isOverdue
                        ? "QUÁ HẠN · CÒN PHẢI THU"
                        : summary.type === "Deposit"
                          ? "TIỀN CỌC · CÒN PHẢI THU"
                          : "CÒN PHẢI THU"}
                  </span>
                  <div
                    className={`bill-hero__amount bill-amount-tabular ${isPaid ? "bill-hero__amount--success" : isOverdue ? "bill-hero__amount--danger" : "bill-hero__amount--primary"}`}
                  >
                    {money(metrics.amountDue)}
                  </div>
                  <p className="bill-hero__sub">
                    {isPaid
                      ? "Hóa đơn đã hoàn tất thu tiền."
                      : `Đã thanh toán ${money(metrics.totalSettled)} trên tổng hiệu lực ${money(metrics.effectiveTotal)}`}
                  </p>
                </div>
              </div>
            )}

            <InvoiceSummary summary={summary} items={detail.items} />
          </section>
          <section className="bill-card" id="bill-invoices-list">
            <h2>Các khoản trên hóa đơn</h2>
            <MeterReadingSummary preview={detail} />
            <InvoiceItems items={detail.items} />
          </section>
          <section
            className="bill-card"
            aria-labelledby="bill-adjustment-history-title"
          >
            <h2 id="bill-adjustment-history-title">
              Lịch sử phụ thu, giảm trừ
            </h2>
            <InvoiceAdjustmentHistory adjustments={detail.adjustments || []} />
          </section>
          <InvoicePaymentHistory
            key={`${invoiceId}:${revision}`}
            invoiceId={invoiceId}
          />
          {selectedAction && (
            <InvoiceActionDialog
              title={
                {
                  edit: "Chỉnh các khoản hóa đơn nháp",
                  adjustment: "Phụ thu và giảm trừ",
                  review: "Duyệt yêu cầu thanh toán",
                  record: "Ghi nhận thanh toán thủ công",
                  refund: "Hoàn tiền thu vượt",
                  issue: "Phát hành hóa đơn",
                  cancel: "Hủy hóa đơn",
                }[selectedAction]
              }
              onClose={() => setSelectedAction("")}
            >
              {selectedAction === "edit" && summary.status === "Draft" && (
                <DraftItemsEditor
                  key={`${invoiceId}:${revision}`}
                  invoiceId={invoiceId}
                  items={detail.items}
                  initialOpen
                  onChanged={(message) => {
                    setSuccess(message);
                    setRevision((value) => value + 1);
                    setSelectedAction("");
                  }}
                />
              )}
              {selectedAction === "adjustment" &&
                ["Monthly", "Damage", "Other"].includes(summary.type) &&
                summary.status === "Issued" && (
                  <InvoiceAdjustmentEditor
                    invoiceId={invoiceId}
                    adjustments={detail.adjustments || []}
                    summary={summary}
                    onChanged={(message) => {
                      setSuccess(message);
                      setRevision((value) => value + 1);
                    }}
                  />
                )}
              {(selectedAction === "review" || selectedAction === "record") &&
                summary.status === "Issued" && (
                  <LandlordPaymentPanel
                    invoiceId={invoiceId}
                    amountDue={summary.amountDue}
                    creditToRefund={summary.creditToRefund}
                    mode={selectedAction}
                    onChanged={(message) => {
                      setSuccess(message);
                      setRevision((value) => value + 1);
                    }}
                    onRefresh={() => setRevision((value) => value + 1)}
                  />
                )}
              {selectedAction === "refund" && summary.status === "Issued" && (
                <OverpaymentRefund
                  invoiceId={invoiceId}
                  creditToRefund={summary.creditToRefund}
                  onChanged={(message) => {
                    setSuccess(message);
                    setSelectedAction("");
                    setRevision((value) => value + 1);
                  }}
                />
              )}
              {(selectedAction === "issue" || selectedAction === "cancel") && (
                <div className="bill-card bill-actions">
                  {selectedAction === "issue" && summary.status === "Draft" && (
                    <button
                      type="button"
                      className="bill-button"
                      disabled={
                        busy ||
                        loading ||
                        (summary.type === "Monthly" && !detail.reviewVersion)
                      }
                      onClick={async () => {
                        const ok = await confirm({
                          title: "Phát hành hóa đơn",
                          message:
                            "Phát hành hóa đơn này? Người thuê sẽ nhìn thấy hóa đơn và có thể tiến hành thanh toán.",
                          confirmLabel: "Phát hành",
                          tone: "primary",
                        });
                        if (ok) {
                          action(
                            () =>
                              billingApi.issue(invoiceId, detail.reviewVersion),
                            "Đã phát hành hóa đơn.",
                          );
                        }
                      }}
                    >
                      Phát hành
                    </button>
                  )}
                  {selectedAction === "cancel" &&
                    summary.status !== "Cancelled" && (
                      <button
                        type="button"
                        className="bill-button bill-button--danger"
                        disabled={busy}
                        onClick={async () => {
                          const ok = await confirm({
                            title: "Hủy hóa đơn",
                            message:
                              "Bạn có chắc chắn muốn hủy hóa đơn này? Thao tác này không thể hoàn tác.",
                            confirmLabel: "Hủy hóa đơn",
                            tone: "danger",
                          });
                          if (ok) {
                            action(
                              () => billingApi.cancel(invoiceId),
                              "Đã hủy hóa đơn.",
                            );
                          }
                        }}
                      >
                        Hủy hóa đơn
                      </button>
                    )}
                </div>
              )}
            </InvoiceActionDialog>
          )}
        </>
      )}
      {confirmDialog}
    </div>
  );
}

export function InvoiceTenants({ tenants, selfOnly = false }) {
  return (
    <section
      className="bill-card bill-tenants"
      aria-label={
        selfOnly ? "Thông tin người thuê của bạn" : "Người thuê trong hợp đồng"
      }
    >
      <div className="bill-tenants-heading">
        <div>
          <h2>
            {selfOnly ? "Thông tin người thuê" : "Người thuê trong hợp đồng"}
          </h2>
          <p>
            {selfOnly
              ? "Thông tin của bạn trong hợp đồng gắn với hóa đơn."
              : "Thông tin thành viên được ghi nhận trong hợp đồng gắn với hóa đơn."}
          </p>
        </div>
      </div>
      {!Array.isArray(tenants) ? (
        <p className="bill-empty">
          Không có dữ liệu người thuê. Vui lòng tải lại trang hoặc kiểm tra hợp
          đồng.
        </p>
      ) : tenants.length === 0 ? (
        <p className="bill-empty">Hợp đồng chưa có thông tin người thuê.</p>
      ) : (
        <ul className="bill-tenant-list">
          {tenants.map((tenant, index) => (
            <li
              key={`${tenant.fullName || "tenant"}-${tenant.joinDate || ""}-${index}`}
            >
              <span className="bill-tenant-avatar" aria-hidden="true">
                {tenant.fullName?.trim().charAt(0).toLocaleUpperCase("vi-VN") ||
                  "N"}
              </span>
              <div className="bill-tenant-content">
                <div className="bill-tenant-name">
                  <strong>{tenant.fullName || "Chưa có tên"}</strong>
                  {tenant.isContactPerson && <span>Người liên hệ</span>}
                </div>
                <dl>
                  <div>
                    <dt>Số điện thoại</dt>
                    <dd>{tenant.phoneNumber || "Chưa có"}</dd>
                  </div>
                  <div>
                    <dt>Email</dt>
                    <dd>{tenant.email || "Chưa có"}</dd>
                  </div>
                  <div>
                    <dt>Ngày tham gia</dt>
                    <dd>
                      {tenant.joinDate
                        ? tenant.joinDate.split("-").reverse().join("/")
                        : "Chưa có"}
                    </dd>
                  </div>
                  {tenant.leaveDate && (
                    <div>
                      <dt>Ngày rời</dt>
                      <dd>{tenant.leaveDate.split("-").reverse().join("/")}</dd>
                    </div>
                  )}
                </dl>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MeterReadingSummary({ preview }) {
  const readings = [
    ["Điện", preview?.electricityReading, "kWh"],
    ["Nước", preview?.waterReading, "m³"],
  ].filter(([, reading]) => reading);
  if (!readings.length) return null;
  return (
    <div className="bill-table-wrap">
      <table className="bill-table">
        {/* <caption>Chỉ số và tiền điện nước của kỳ</caption> */}
        <thead>
          <tr>
            <th>Loại</th>
            <th>Chỉ số đầu → cuối</th>
            <th>Tiêu thụ</th>
            <th>Đơn giá</th>
            <th>Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          {readings.map(([label, reading, unit]) => (
            <tr key={label}>
              <td>{label}</td>
              <td>
                {reading.previousValue} → {reading.currentValue}
              </td>
              <td>
                {reading.usage} {unit}
              </td>
              <td>{money(reading.unitPrice)}</td>
              <td>{money(reading.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function InvoiceItems({ items = [] }) {
  return (
    <div className="bill-table-wrap">
      <table className="bill-table">
        <thead>
          <tr>
            <th>Khoản tiền</th>
            <th>Số lượng</th>
            <th>Đơn giá</th>
            <th>Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={`${item.id || item.type}-${index}`}>
              <td>{item.description}</td>
              <td>{item.quantity}</td>
              <td>{money(item.unitPrice)}</td>
              <td>{money(item.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function InvoiceSummary({ summary, items = [] }) {
  const m = invoiceDisplayMetrics(summary, items);
  const isOverdue = summary.displayStatus === "Overdue";
  const thirdBoxModifier =
    m.creditToRefund > 0
      ? "bill-kpi-box--warning"
      : isOverdue
        ? "bill-kpi-box--danger"
        : m.isIssued && m.amountDue === 0
          ? "bill-kpi-box--success"
          : !m.isCancelled
            ? "bill-kpi-box--primary"
            : "";
  const thirdValModifier =
    m.creditToRefund > 0
      ? "bill-text--warning"
      : isOverdue
        ? "bill-text--danger"
        : m.isIssued && m.amountDue === 0
          ? "bill-text--success"
          : m.isCancelled
            ? "bill-text--muted"
            : "bill-text--primary";

  const extraItems = [];
  if (m.isIssued && m.totalPaid !== m.appliedPayment) {
    extraItems.push({ label: "Tổng tiền đã nhận", value: money(m.totalPaid) });
  }
  if (m.isIssued && m.totalDepositApplied > 0) {
    extraItems.push({
      label: "Đã dùng cọc",
      value: money(m.totalDepositApplied),
    });
  }
  if (m.isIssued && m.totalRefunded > 0) {
    extraItems.push({ label: "Đã hoàn tiền", value: money(m.totalRefunded) });
  }

  return (
    <div className="bill-summary-v2">
      <div className="bill-kpi-grid">
        <div className="bill-kpi-box">
          <span className="bill-kpi-box__label">
            {m.isDraft ? "Tổng tạm tính (nháp)" : "Tổng hiệu lực"}
          </span>
          <strong className="bill-kpi-box__value bill-amount-tabular">
            {money(m.effectiveTotal)}
          </strong>
          <span className="bill-kpi-box__sub">
            {m.adjustmentDelta !== 0
              ? `Gốc ${money(m.baseTotal)} · Điều chỉnh ${m.adjustmentDelta > 0 ? "+" : ""}${money(m.adjustmentDelta)}`
              : `Tổng ban đầu: ${money(m.baseTotal)}`}
          </span>
        </div>

        <div className="bill-kpi-box">
          <span className="bill-kpi-box__label">Đã thanh toán vào hóa đơn</span>
          <strong
            className={`bill-kpi-box__value bill-amount-tabular ${m.totalSettled > 0 ? "bill-text--success" : ""}`}
          >
            {m.isDraft ? "—" : money(m.totalSettled)}
          </strong>
          <span className="bill-kpi-box__sub">
            {m.isDraft
              ? "Chưa phát sinh thanh toán"
              : m.totalDepositApplied > 0
                ? `Thanh toán ${money(m.appliedPayment)} · Dùng cọc ${money(m.totalDepositApplied)}`
                : `Tổng tiền đã nhận: ${money(m.totalPaid)}`}
          </span>
        </div>

        <div className={`bill-kpi-box ${thirdBoxModifier}`}>
          <span className="bill-kpi-box__label">
            {m.isDraft
              ? "Dự kiến phải thu sau phát hành"
              : m.creditToRefund > 0
                ? "Tiền thu vượt cần hoàn"
                : "Còn phải thu"}
          </span>
          <strong
            className={`bill-kpi-box__value bill-amount-tabular ${thirdValModifier}`}
          >
            {m.creditToRefund > 0
              ? money(m.creditToRefund)
              : money(m.amountDue)}
          </strong>
          <span className="bill-kpi-box__sub">
            {m.isDraft
              ? "Có thể chỉnh sửa trước khi phát hành"
              : m.creditToRefund > 0
                ? "Đã thu vượt tổng hiệu lực"
                : m.amountDue > 0
                  ? `Hạn: ${formatDate(summary.dueDate)}`
                  : m.isCancelled
                    ? "Hóa đơn đã hủy"
                    : "Không còn công nợ"}
          </span>
        </div>
      </div>

      {extraItems.length > 0 && (
        <div className="bill-extra-ledger">
          {extraItems.map((entry, idx) => (
            <span key={entry.label} className="bill-extra-ledger__item">
              {idx > 0 && (
                <span className="bill-extra-ledger__sep" aria-hidden="true">
                  •
                </span>
              )}
              {entry.label}:{" "}
              <strong className="bill-amount-tabular">{entry.value}</strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

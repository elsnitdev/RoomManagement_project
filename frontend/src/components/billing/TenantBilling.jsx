import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  FileText,
  History,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  Wallet,
  X,
} from "lucide-react";
import { billingApi } from "../../services/api/billingApi";
import { useNotFound } from "../../contexts/NotFoundContext";
import { useConfirmDialog } from "../common/ConfirmDialog";
import { isNotFoundError } from "../../utils/isNotFoundError";
import InvoiceCodeBox, {
  invoiceTablePeriodLabel,
  invoiceTablePeriodSubtext,
  invoiceTitle,
} from "./InvoiceCodeBox";
import {
  vietnamToday,
  paymentDateToIso,
  formatVietnamDate,
  formatPaymentActor,
} from "./paymentDate";
import {
  InvoiceItems,
  InvoiceSummary,
  InvoiceTenants,
} from "./LandlordBilling";
import { InvoiceAdjustmentHistory } from "./InvoiceEditing";
import { EvidenceManager, TenantEvidenceSelector } from "./PaymentEvidence";
import { invoiceDisplayMetrics } from "./invoiceDisplay";
import "../../styles/billing-live.css";

const PAGE_SIZE = 10;

const money = (value) =>
  new Intl.NumberFormat("vi-VN").format(Number(value || 0)) + " ₫";

const formatDateOnly = (value) => {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10).split("-").reverse().join("/");
  }
  return value;
};

const newPayment = () => ({
  amount: "",
  method: "BankTransfer",
  paidAt: vietnamToday(),
  transactionCode: "",
  note: "",
  idempotencyKey: crypto.randomUUID(),
});

const invoiceStatusLabel = {
  Draft: "Bản nháp",
  Issued: "Đã phát hành",
  Cancelled: "Đã hủy",
  Paid: "Đã thanh toán",
  Partial: "Đã thu một phần",
  Unpaid: "Chưa thanh toán",
  Overdue: "Quá hạn",
  Credit: "Dư tiền",
};

const invoiceTypeLabel = (type) => {
  if (type === "Deposit") return "Tiền cọc";
  if (type === "Monthly") return "Hóa đơn hàng tháng";
  if (type === "OneOff") return "Hóa đơn phát sinh";
  if (type === "Damage") return "Phí hư hại";
  return "Hóa đơn khác";
};

const periodLabel = (item) => {
  if (!item) return "";
  if (item.billingMonth && item.billingYear) {
    return `Kỳ ${item.billingMonth}/${item.billingYear}`;
  }
  return invoiceTypeLabel(item.type);
};

const paymentStatus = {
  Pending: "Chờ chủ trọ xác nhận",
  Success: "Đã xác nhận",
  Failed: "Không được xác nhận",
  Cancelled: "Đã hủy",
};

const isUnpaidInvoice = (item) =>
  item.status !== "Cancelled" &&
  (Number(item.amountDue) > 0 ||
    ["Unpaid", "Partial", "Overdue"].includes(item.displayStatus));

const isOverdueInvoice = (item) =>
  item.status !== "Cancelled" && item.displayStatus === "Overdue";

const isPaidInvoice = (item) =>
  item.status !== "Cancelled" &&
  !isUnpaidInvoice(item) &&
  Number(item.creditToRefund || 0) <= 0 &&
  item.displayStatus !== "Credit";

export default function TenantBilling({
  invoiceId = "",
  initialInvoiceId = "",
  navigate,
}) {
  const activeInvoiceId = invoiceId || initialInvoiceId;
  const goTo = (path) => {
    if (typeof navigate === "function") {
      navigate(path);
    } else {
      window.location.hash = `#/${path}`;
    }
  };

  return activeInvoiceId ? (
    <TenantInvoiceDetailPage
      key={activeInvoiceId}
      invoiceId={activeInvoiceId}
      navigate={goTo}
    />
  ) : (
    <TenantBillingList navigate={goTo} />
  );
}

function TenantBillingList({ navigate }) {
  const [invoices, setInvoices] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [yearFilter, setYearFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setListLoading(true);
    setListError("");
    billingApi
      .allMyInvoices(controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        setInvoices(response.data || []);
      })
      .catch((cause) => {
        if (cause.name !== "AbortError") setListError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setListLoading(false);
      });
    return () => controller.abort();
  }, [revision]);

  const stats = useMemo(() => {
    let totalDue = 0;
    let totalCredit = 0;
    let unpaidCount = 0;
    let overdueCount = 0;
    let paidCount = 0;
    let otherCount = 0;

    for (const item of invoices) {
      if (item.status !== "Cancelled") {
        totalDue += Math.max(0, Number(item.amountDue || 0));
        totalCredit += Math.max(0, Number(item.creditToRefund || 0));
      }
      if (isOverdueInvoice(item)) overdueCount += 1;
      if (isUnpaidInvoice(item)) unpaidCount += 1;
      else if (isPaidInvoice(item)) paidCount += 1;
      else otherCount += 1;
    }

    return {
      totalDue,
      totalCredit,
      unpaidCount,
      overdueCount,
      paidCount,
      otherCount,
    };
  }, [invoices]);

  const availableYears = useMemo(() => {
    const years = new Set();
    for (const item of invoices) {
      if (item.billingYear) years.add(String(item.billingYear));
    }
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [invoices]);

  const availableTypes = useMemo(() => {
    const types = new Set();
    for (const item of invoices) {
      if (item.type) types.add(item.type);
    }
    return Array.from(types);
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return invoices.filter((item) => {
      if (statusFilter === "unpaid" && !isUnpaidInvoice(item)) return false;
      if (statusFilter === "overdue" && !isOverdueInvoice(item)) return false;
      if (statusFilter === "paid" && !isPaidInvoice(item)) return false;
      if (
        statusFilter === "other" &&
        (isUnpaidInvoice(item) || isPaidInvoice(item))
      ) {
        return false;
      }
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (yearFilter !== "all" && String(item.billingYear || "") !== yearFilter) {
        return false;
      }
      if (!keyword) return true;
      const haystack = [
        item.code,
        invoiceTablePeriodLabel(item),
        item.billingMonth && item.billingYear
          ? `${item.billingMonth}/${item.billingYear}`
          : "",
        invoiceTypeLabel(item.type),
        invoiceStatusLabel[item.displayStatus] || item.displayStatus,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [invoices, search, statusFilter, typeFilter, yearFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredInvoices.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedInvoices = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredInvoices.slice(start, start + PAGE_SIZE);
  }, [filteredInvoices, safePage]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, typeFilter, yearFilter]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    statusFilter !== "all" ||
    typeFilter !== "all" ||
    yearFilter !== "all";

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
    setTypeFilter("all");
    setYearFilter("all");
    setPage(1);
  }

  const filterChips = [
    { id: "all", label: "Tất cả", count: invoices.length },
    { id: "unpaid", label: "Cần trả", count: stats.unpaidCount },
    { id: "overdue", label: "Quá hạn", count: stats.overdueCount },
    { id: "paid", label: "Đã thanh toán", count: stats.paidCount },
    ...(stats.otherCount > 0
      ? [{ id: "other", label: "Khác", count: stats.otherCount }]
      : []),
  ];

  return (
    <div className="bill-page bill-page--tenant">
      <header className="bill-header tb-header">
        <div>
          <span>TÀI CHÍNH</span>
          <h1>Hóa đơn của tôi</h1>
          <p>
            Theo dõi công nợ, xem chi tiết từng khoản thu, khai báo chuyển khoản
            và kiểm tra lịch sử xác nhận.
          </p>
        </div>
        <button
          type="button"
          className="bill-button bill-button--secondary bill-button--icon tb-refresh-btn"
          disabled={listLoading}
          onClick={() => setRevision((value) => value + 1)}
        >
          <RefreshCw size={15} aria-hidden="true" />
          <span>Làm mới</span>
        </button>
      </header>

      {!listLoading && invoices.length > 0 && (
        <section className="tb-kpis" aria-label="Tổng quan hóa đơn">
          <div className="tb-kpi-card tb-kpi-card--balance">
            <span className="tb-kpi-icon" aria-hidden="true">
              <Wallet size={19} />
            </span>
            <div>
              <small>Tổng còn phải trả</small>
              <strong className="bill-amount-tabular">
                {money(stats.totalDue)}
              </strong>
              <em>
                {stats.totalCredit > 0
                  ? `Có ${money(stats.totalCredit)} tiền dư chờ đối soát`
                  : stats.totalDue > 0
                    ? "Tổng số dư các hóa đơn chưa xong"
                    : "Tất cả hóa đơn đã hoàn tất"}
              </em>
            </div>
          </div>

          <button
            type="button"
            className={`tb-kpi-card tb-kpi-card--button ${statusFilter === "unpaid" ? "is-active" : ""}`}
            onClick={() =>
              setStatusFilter((cur) => (cur === "unpaid" ? "all" : "unpaid"))
            }
          >
            <span className="tb-kpi-icon tb-kpi-icon--warn" aria-hidden="true">
              <Clock size={19} />
            </span>
            <div>
              <small>Cần thanh toán</small>
              <strong>{stats.unpaidCount} hóa đơn</strong>
              <em>
                {stats.unpaidCount > 0
                  ? "Nhấn để lọc hóa đơn chưa xong"
                  : "Không có hóa đơn chờ trả"}
              </em>
            </div>
          </button>

          <button
            type="button"
            className={`tb-kpi-card tb-kpi-card--button ${statusFilter === "overdue" ? "is-active" : ""}`}
            onClick={() =>
              setStatusFilter((cur) => (cur === "overdue" ? "all" : "overdue"))
            }
          >
            <span
              className={`tb-kpi-icon ${stats.overdueCount > 0 ? "tb-kpi-icon--danger" : "tb-kpi-icon--muted"}`}
              aria-hidden="true"
            >
              <AlertCircle size={19} />
            </span>
            <div>
              <small>Quá hạn thanh toán</small>
              <strong>{stats.overdueCount} hóa đơn</strong>
              <em>
                {stats.overdueCount > 0
                  ? "Cần ưu tiên thanh toán sớm"
                  : "Không có hóa đơn quá hạn"}
              </em>
            </div>
          </button>

          <button
            type="button"
            className={`tb-kpi-card tb-kpi-card--button ${statusFilter === "paid" ? "is-active" : ""}`}
            onClick={() =>
              setStatusFilter((cur) => (cur === "paid" ? "all" : "paid"))
            }
          >
            <span className="tb-kpi-icon tb-kpi-icon--ok" aria-hidden="true">
              <CheckCircle2 size={19} />
            </span>
            <div>
              <small>Tổng hóa đơn</small>
              <strong>{invoices.length} hóa đơn</strong>
              <em>{stats.paidCount} hóa đơn đã thanh toán đủ</em>
            </div>
          </button>
        </section>
      )}

      {listError && (
        <p className="bill-error" role="alert">
          Không tải được danh sách hóa đơn: {listError}{" "}
          <button
            className="bill-link"
            type="button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Thử lại
          </button>
        </p>
      )}

      {listLoading ? (
        <section className="bill-card tb-state" role="status">
          <ReceiptText size={28} aria-hidden="true" />
          <strong>Đang tải danh sách hóa đơn…</strong>
          <p>Vui lòng chờ trong giây lát.</p>
        </section>
      ) : invoices.length ? (
        <section className="bill-card" aria-label="Danh sách hóa đơn">
          <div className="bill-card-head">
            <div className="bill-card-head__title">
              <h2>Danh sách hóa đơn</h2>
              <p>
                Hiển thị {filteredInvoices.length} / {invoices.length} hóa đơn đã
                phát hành. Chọn một hóa đơn để xem chi tiết và khai báo thanh
                toán.
              </p>
            </div>
          </div>

          <div className="bill-toolbar tb-list-toolbar">
            <div
              className="bill-filter-pills"
              role="tablist"
              aria-label="Lọc theo trạng thái hóa đơn"
            >
              {filterChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === chip.id}
                  className={`bill-filter-pill ${statusFilter === chip.id ? "is-active" : ""}`}
                  onClick={() => setStatusFilter(chip.id)}
                >
                  {chip.label} ({chip.count})
                </button>
              ))}
            </div>

            <div className="tb-list-controls">
              <div className="tb-search-box tb-search-box--inline">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Tìm mã hóa đơn, kỳ (vd 11/2026)…"
                  aria-label="Tìm kiếm hóa đơn"
                />
                {search && (
                  <button
                    type="button"
                    className="tb-search-clear"
                    onClick={() => setSearch("")}
                    aria-label="Xóa từ khóa tìm kiếm"
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>

              {availableTypes.length > 1 && (
                <select
                  className="tb-select-inline"
                  aria-label="Lọc theo loại hóa đơn"
                  value={typeFilter}
                  onChange={(event) => setTypeFilter(event.target.value)}
                >
                  <option value="all">Tất cả loại</option>
                  {availableTypes.map((type) => (
                    <option key={type} value={type}>
                      {invoiceTypeLabel(type)}
                    </option>
                  ))}
                </select>
              )}

              {availableYears.length > 1 && (
                <select
                  className="tb-select-inline"
                  aria-label="Lọc theo năm"
                  value={yearFilter}
                  onChange={(event) => setYearFilter(event.target.value)}
                >
                  <option value="all">Tất cả năm</option>
                  {availableYears.map((year) => (
                    <option key={year} value={year}>
                      Năm {year}
                    </option>
                  ))}
                </select>
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  className="bill-filter-reset-btn"
                  onClick={clearFilters}
                  title="Đặt lại toàn bộ bộ lọc"
                >
                  <RotateCcw size={13} />
                  <span>Đặt lại</span>
                </button>
              )}
            </div>
          </div>

          {pagedInvoices.length ? (
            <>
              <div className="bill-table-wrap">
                <table className="bill-table tb-invoice-table">
                  <thead>
                    <tr>
                      <th>Kỳ hóa đơn</th>
                      <th>Loại hóa đơn</th>
                      <th>Hạn thanh toán</th>
                      <th>Trạng thái</th>
                      <th>Tổng hiệu lực</th>
                      <th>Còn phải trả</th>
                      <th style={{ textAlign: "right" }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedInvoices.map((item) => {
                      const due = Math.max(0, Number(item.amountDue || 0));
                      const credit = Math.max(
                        0,
                        Number(item.creditToRefund || 0),
                      );
                      const periodSubtext = invoiceTablePeriodSubtext(item);
                      return (
                        <tr key={item.id}>
                          <td>
                            <strong>{invoiceTablePeriodLabel(item)}</strong>
                            {periodSubtext && <small>{periodSubtext}</small>}
                          </td>
                          <td>{invoiceTypeLabel(item.type)}</td>
                          <td
                            className={
                              isOverdueInvoice(item) ? "tb-due-overdue" : ""
                            }
                          >
                            {formatDateOnly(item.dueDate)}
                          </td>
                          <td>
                            <span
                              className="bill-payment-status"
                              data-status={item.displayStatus}
                            >
                              {invoiceStatusLabel[item.displayStatus] ||
                                item.displayStatus}
                            </span>
                          </td>
                          <td className="bill-amount-tabular">
                            {money(item.effectiveTotal)}
                          </td>
                          <td>
                            {credit > 0 ? (
                              <strong className="tb-amount-credit bill-amount-tabular">
                                Dư {money(credit)}
                              </strong>
                            ) : due > 0 ? (
                              <strong className="tb-amount-due bill-amount-tabular">
                                {money(due)}
                              </strong>
                            ) : (
                              <strong className="tb-amount-paid bill-amount-tabular">
                                {money(0)}
                              </strong>
                            )}
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              className="bill-button bill-button--ghost bill-btn-compact"
                              type="button"
                              onClick={() =>
                                navigate(`tenant/billing/${item.id}`)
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

              <div className="bill-pagination">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Trang trước
                </button>
                <span>
                  Trang {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Trang sau
                </button>
              </div>
            </>
          ) : (
            <div className="tb-filter-empty">
              <ReceiptText size={24} aria-hidden="true" />
              <strong>Không có hóa đơn phù hợp</strong>
              <p>Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái.</p>
              {hasActiveFilters && (
                <button
                  type="button"
                  className="bill-button bill-button--secondary bill-btn-compact"
                  onClick={clearFilters}
                >
                  Xóa bộ lọc
                </button>
              )}
            </div>
          )}
        </section>
      ) : (
        !listError && (
          <section className="bill-card tb-state">
            <ReceiptText size={28} aria-hidden="true" />
            <strong>Bạn chưa có hóa đơn đã phát hành</strong>
            <p>
              Khi chủ trọ phát hành hóa đơn tiền cọc hoặc tiền phòng hằng tháng,
              thông tin sẽ hiển thị tại đây.
            </p>
          </section>
        )
      )}
    </div>
  );
}

function TenantInvoiceDetailPage({ invoiceId, navigate }) {
  const { reportNotFound } = useNotFound();
  const [detail, setDetail] = useState(null);
  const [payments, setPayments] = useState([]);
  const [account, setAccount] = useState(null);
  const [form, setForm] = useState(newPayment);
  const [evidence, setEvidence] = useState(null);
  const [failedEvidence, setFailedEvidence] = useState({});

  const [activeTab, setActiveTab] = useState("detail");
  const [copiedKey, setCopiedKey] = useState("");
  const [detailLoading, setDetailLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [accountLoading, setAccountLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [accountError, setAccountError] = useState("");
  const { confirm, confirmDialog } = useConfirmDialog();
  const [submitError, setSubmitError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [accountRevision, setAccountRevision] = useState(0);

  const tabsRef = useRef(null);
  const amountInputRef = useRef(null);
  const copyTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  useEffect(() => {
    if (!busy) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  useEffect(() => {
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError("");
    billingApi
      .myInvoice(invoiceId, controller.signal)
      .then((invoice) => {
        if (!controller.signal.aborted) setDetail(invoice);
      })
      .catch((cause) => {
        if (cause.name === "AbortError") return;
        if (isNotFoundError(cause)) {
          reportNotFound({
            title: "Không tìm thấy hóa đơn",
            description:
              cause?.message ||
              "Hóa đơn không tồn tại hoặc không thuộc tài khoản của bạn.",
            backLabel: "Về danh sách hóa đơn",
            backPath: "tenant/billing",
          });
          return;
        }
        setDetailError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [invoiceId, revision]);

  useEffect(() => {
    const controller = new AbortController();
    setHistoryLoading(true);
    setHistoryError("");
    billingApi
      .myPayments(invoiceId, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setPayments(rows || []);
      })
      .catch((cause) => {
        if (cause.name !== "AbortError") setHistoryError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [invoiceId, revision]);

  useEffect(() => {
    const controller = new AbortController();
    setAccountLoading(true);
    setAccountError("");
    billingApi
      .myPaymentAccount(invoiceId, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setAccount(value);
      })
      .catch((cause) => {
        if (cause.name !== "AbortError") setAccountError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setAccountLoading(false);
      });
    return () => controller.abort();
  }, [invoiceId, accountRevision]);

  function copyValue(key, text) {
    if (!text || !navigator?.clipboard) return;
    navigator.clipboard
      .writeText(String(text))
      .then(() => {
        setCopiedKey(key);
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedKey(""), 2200);
      })
      .catch(() => {});
  }

  function openPaymentTab(prefillAmount) {
    if (prefillAmount) {
      setForm((current) => ({
        ...current,
        amount: String(prefillAmount),
        idempotencyKey: crypto.randomUUID(),
      }));
    }
    setActiveTab("payment");
    setTimeout(() => {
      tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      amountInputRef.current?.focus();
    }, 60);
  }

  function openHistoryTab() {
    setActiveTab("history");
    setTimeout(() => {
      tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }

  function update(field, value) {
    if (busy) return;
    setForm((current) => ({
      ...current,
      [field]: value,
      idempotencyKey: crypto.randomUUID(),
    }));
  }

  const selectedImages =
    evidence?.invoiceId === invoiceId ? evidence.images : [];

  async function uploadEvidence(paymentId, images) {
    const results = await Promise.allSettled(
      images.map((image) =>
        billingApi.uploadPaymentEvidence(paymentId, image, undefined, true),
      ),
    );
    const remaining = images.filter(
      (_, index) => results[index].status === "rejected",
    );
    const error = results.find((result) => result.status === "rejected")?.reason
      ?.message;
    setFailedEvidence((current) => {
      const next = { ...current };
      if (remaining.length) next[paymentId] = { images: remaining, error };
      else delete next[paymentId];
      return next;
    });
    return remaining.length;
  }

  async function retryEvidence(paymentId) {
    if (busy || !failedEvidence[paymentId]) return;
    setBusy(true);
    try {
      await uploadEvidence(paymentId, failedEvidence[paymentId].images);
      setRevision((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setSubmitError("");
    setSuccess("");
    const amount = Number(form.amount);
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > Number(detail?.summary?.amountDue)
    ) {
      setSubmitError(
        "Số tiền khai phải lớn hơn 0 và không vượt số còn phải thu. Nếu đã chuyển dư, vui lòng liên hệ chủ trọ để đối soát.",
      );
      return;
    }
    const ok = await confirm({
      title: "Gửi xác nhận thanh toán",
      message: `Bạn xác nhận đã ${form.method === "Cash" ? "giao tiền mặt" : "chuyển khoản"} ${money(amount)}? Hãy kiểm tra đúng số tiền thực tế trước khi gửi.`,
      confirmLabel: "Gửi xác nhận",
      tone: "primary",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const payment = await billingApi.submitPayment(invoiceId, {
        ...form,
        amount: Number(form.amount),
        paidAt: paymentDateToIso(form.paidAt),
        transactionCode:
          form.method === "BankTransfer"
            ? form.transactionCode.trim() || null
            : null,
        note: form.note.trim() || null,
      });
      const failedCount = selectedImages.length
        ? await uploadEvidence(payment.id, selectedImages)
        : 0;
      setSuccess(
        failedCount
          ? "Đã gửi khai báo thanh toán. Hãy thử tải lại ảnh lỗi trong lịch sử thanh toán."
          : "Đã gửi thông tin thanh toán. Chủ trọ sẽ kiểm tra và xác nhận.",
      );
      setForm(newPayment());
      setEvidence(null);
      setRevision((value) => value + 1);
      setActiveTab("history");
    } catch (cause) {
      setSubmitError(cause.message);
      setRevision((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  const summary = detail?.summary;
  const metrics = useMemo(
    () => (summary ? invoiceDisplayMetrics(summary, detail?.items) : null),
    [summary, detail?.items],
  );
  const pendingCount = payments.filter(
    (item) => item.status === "Pending",
  ).length;
  const hasAccount = Boolean(
    account?.bankName && account?.accountNumber && account?.accountHolder,
  );
  const canDeclare = Boolean(
    summary &&
      !accountLoading &&
      !accountError &&
      account?.canDeclarePayment &&
      Number(summary.amountDue) > 0,
  );
  const isOverdue = summary?.displayStatus === "Overdue";
  const isPaid = Boolean(metrics?.isIssued && metrics.amountDue <= 0);

  return (
    <div className="bill-page bill-page--detail bill-page--tenant-detail">
      <button
        className="bill-back"
        type="button"
        onClick={() => navigate("tenant/billing")}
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
              ? `${periodLabel(summary)} · Phát hành ${formatDateOnly(summary.issueDate)} · Hạn thanh toán ${formatDateOnly(summary.dueDate)}`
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
              {invoiceStatusLabel[summary.displayStatus] ||
                summary.displayStatus}
            </strong>
          </div>
        )}
      </header>

      {success && (
        <p className="bill-success" role="status">
          {success}
        </p>
      )}

      {detailLoading ? (
        <section className="bill-card tb-state" role="status">
          <ReceiptText size={28} aria-hidden="true" />
          <strong>Đang tải chi tiết hóa đơn…</strong>
        </section>
      ) : detailError ? (
        <section className="bill-card tb-state" role="alert">
          <AlertCircle size={28} aria-hidden="true" />
          <strong>Không thể tải chi tiết hóa đơn</strong>
          <p>{detailError}</p>
          <button
            className="bill-button bill-button--secondary"
            type="button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Thử lại
          </button>
        </section>
      ) : summary && metrics ? (
        <>
          <div className="bill-detail-actions" aria-label="Thao tác hóa đơn">
            <div className="bill-detail-actions__group">
              {canDeclare && (
                <button
                  type="button"
                  className="bill-button bill-button--icon"
                  onClick={() => openPaymentTab()}
                >
                  <CreditCard size={15} aria-hidden="true" />
                  <span>Khai báo thanh toán</span>
                </button>
              )}
              <button
                type="button"
                className="bill-button bill-button--secondary bill-button--icon"
                onClick={() => openPaymentTab()}
              >
                <Banknote size={15} aria-hidden="true" />
                <span>Thông tin chuyển khoản</span>
              </button>
              <button
                type="button"
                className={`bill-button bill-button--icon ${pendingCount > 0 ? "bill-button--attention" : "bill-button--secondary"}`}
                onClick={openHistoryTab}
              >
                <History size={15} aria-hidden="true" />
                <span>Lịch sử khai báo</span>
                {pendingCount > 0 && (
                  <span className="bill-action-count">{pendingCount}</span>
                )}
              </button>
            </div>
            <div className="bill-detail-actions__danger">
              <button
                type="button"
                className="bill-button bill-button--secondary bill-button--icon"
                disabled={detailLoading}
                onClick={() => setRevision((value) => value + 1)}
              >
                <RefreshCw size={15} aria-hidden="true" />
                <span>Làm mới</span>
              </button>
            </div>
            {pendingCount > 0 && (
              <p className="bill-action-note" role="status">
                Có {pendingCount} khoản thanh toán đang chờ chủ trọ xác nhận
                (chưa trừ vào số dư).
              </p>
            )}
          </div>

          <section
            className="bill-card bill-summary-card"
            aria-labelledby="tenant-invoice-detail"
          >
            <div className="bill-detail-head bill-detail-head--bordered">
              <div>
                <h2 id="tenant-invoice-detail">Tổng quan hóa đơn</h2>
                <p className="bill-card-sub">
                  Tóm tắt số tiền, hạn thanh toán và trạng thái công nợ
                </p>
              </div>
              <span className="tb-type-pill">
                {invoiceTypeLabel(summary.type)}
              </span>
            </div>

            <div className="bill-context-strip">
              <div>
                <span className="bill-context-strip__label">Loại hóa đơn</span>
                <span className="bill-context-strip__value">
                  {invoiceTypeLabel(summary.type)}
                </span>
              </div>
              <div>
                <span className="bill-context-strip__label">
                  Kỳ / Số khoản mục
                </span>
                <span className="bill-context-strip__value">
                  {periodLabel(summary)} · {(detail.items || []).length} khoản
                </span>
              </div>
              <div>
                <span className="bill-context-strip__label">Ngày phát hành</span>
                <span className="bill-context-strip__value">
                  {formatDateOnly(summary.issueDate)}
                </span>
              </div>
              <div>
                <span className="bill-context-strip__label">Hạn thanh toán</span>
                <span
                  className={`bill-context-strip__value ${isOverdue ? "bill-context-strip__value--danger" : ""}`}
                >
                  {formatDateOnly(summary.dueDate)}
                </span>
              </div>
            </div>

            {metrics.isCancelled ? (
              <div className="bill-hero bill-hero--cancelled">
                <div>
                  <span className="bill-hero__eyebrow bill-hero__eyebrow--muted">
                    HÓA ĐƠN ĐÃ HỦY
                  </span>
                  <div className="bill-hero__amount bill-hero__amount--cancelled bill-amount-tabular">
                    {money(metrics.draftTotal)}
                  </div>
                  <p className="bill-hero__sub">
                    Hóa đơn này đã bị hủy và không còn hiệu lực thanh toán.
                  </p>
                </div>
              </div>
            ) : metrics.creditToRefund > 0 ? (
              <div className="bill-hero bill-hero--credit">
                <div className="bill-hero__split">
                  <div className="bill-hero__split-col">
                    <span className="bill-hero__eyebrow bill-hero__eyebrow--success">
                      TRẠNG THÁI HÓA ĐƠN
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
                      TIỀN DƯ CẦN ĐỐI SOÁT
                    </span>
                    <div className="bill-hero__amount bill-hero__amount--warning bill-amount-tabular">
                      {money(metrics.creditToRefund)}
                    </div>
                    <p className="bill-hero__sub">
                      Khoản thanh toán vượt tổng hiệu lực, liên hệ chủ trọ để
                      hoàn/cấn trừ.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div
                className={`bill-hero ${isPaid ? "bill-hero--paid" : isOverdue ? "bill-hero--overdue" : "bill-hero--due"}`}
              >
                <div className="bill-hero__row">
                  <div>
                    <span
                      className={`bill-hero__eyebrow ${isPaid ? "bill-hero__eyebrow--success" : isOverdue ? "bill-hero__eyebrow--danger" : "bill-hero__eyebrow--primary"}`}
                    >
                      {isPaid
                        ? "ĐÃ THANH TOÁN ĐỦ"
                        : isOverdue
                          ? "QUÁ HẠN · CÒN PHẢI THANH TOÁN"
                          : summary.type === "Deposit"
                            ? "TIỀN CỌC · CÒN PHẢI THANH TOÁN"
                            : "SỐ TIỀN CÒN PHẢI THANH TOÁN"}
                    </span>
                    <div
                      className={`bill-hero__amount bill-amount-tabular ${isPaid ? "bill-hero__amount--success" : isOverdue ? "bill-hero__amount--danger" : "bill-hero__amount--primary"}`}
                    >
                      {money(metrics.amountDue)}
                    </div>
                    <p className="bill-hero__sub">
                      {isPaid
                        ? "Hóa đơn đã được thanh toán đủ."
                        : `Đã thanh toán ${money(metrics.totalSettled)} trên tổng hiệu lực ${money(metrics.effectiveTotal)}`}
                    </p>
                  </div>
                  {canDeclare && (
                    <button
                      type="button"
                      className="bill-button bill-button--icon"
                      onClick={() => openPaymentTab()}
                    >
                      <CreditCard size={15} aria-hidden="true" />
                      <span>Khai báo thanh toán</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <InvoiceSummary summary={summary} items={detail.items} />
          </section>

          <section className="bill-card tb-detail-tabs-card" ref={tabsRef}>
            <div
              className="bill-tabs tb-detail-tabs"
              role="tablist"
              aria-label="Các mục chi tiết hóa đơn"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "detail"}
                className={activeTab === "detail" ? "is-active" : ""}
                onClick={() => setActiveTab("detail")}
              >
                <FileText size={15} aria-hidden="true" />
                Chi tiết & Khoản thu
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "payment"}
                className={activeTab === "payment" ? "is-active" : ""}
                onClick={() => setActiveTab("payment")}
              >
                <Banknote size={15} aria-hidden="true" />
                Thanh toán & Chuyển khoản
                {canDeclare && (
                  <span className="tb-tab-dot" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "history"}
                className={activeTab === "history" ? "is-active" : ""}
                onClick={() => setActiveTab("history")}
              >
                <History size={15} aria-hidden="true" />
                Lịch sử khai báo ({payments.length})
                {pendingCount > 0 && (
                  <span className="tb-tab-badge">{pendingCount} chờ</span>
                )}
              </button>
            </div>

            {activeTab === "detail" && (
              <div className="tb-tab-panel" role="tabpanel">
                <section className="tb-subpanel">
                  <h3>Các khoản thu kỳ này</h3>
                  <InvoiceItems items={detail.items} />
                </section>

                {!!detail.adjustments?.length && (
                  <section className="tb-subpanel">
                    <h3>Phụ thu và giảm trừ sau phát hành</h3>
                    <InvoiceAdjustmentHistory
                      adjustments={detail.adjustments}
                    />
                  </section>
                )}

                <div className="tb-tenants-wrap">
                  <InvoiceTenants tenants={detail.tenants} selfOnly />
                </div>
              </div>
            )}

            {activeTab === "payment" && (
              <div className="tb-tab-panel" role="tabpanel">
                <section className="bill-card bill-account-card tb-account-box">
                  <div className="tb-account-head">
                    <div>
                      <h3>Thông tin chuyển khoản</h3>
                      <p>
                        Chuyển đúng số tài khoản dưới đây và giữ lại mã giao
                        dịch để khai báo nhanh hơn.
                      </p>
                    </div>
                  </div>

                  {accountLoading ? (
                    <p role="status">Đang tải tài khoản nhận tiền…</p>
                  ) : accountError ? (
                    <p className="bill-error" role="alert">
                      Không tải được tài khoản nhận tiền: {accountError}{" "}
                      <button
                        className="bill-link"
                        type="button"
                        onClick={() =>
                          setAccountRevision((value) => value + 1)
                        }
                      >
                        Thử lại
                      </button>
                    </p>
                  ) : hasAccount ? (
                    <dl className="bill-summary tb-account-grid">
                      <div>
                        <dt>Khu trọ</dt>
                        <dd>{account.propertyName}</dd>
                      </div>
                      <div>
                        <dt>Ngân hàng</dt>
                        <dd>{account.bankName}</dd>
                      </div>
                      <div>
                        <dt>Số tài khoản</dt>
                        <dd className="tb-copyable-dd">
                          <span>{account.accountNumber}</span>
                          <button
                            type="button"
                            className="tb-copy-chip"
                            onClick={() =>
                              copyValue("stk", account.accountNumber)
                            }
                          >
                            {copiedKey === "stk" ? (
                              <>
                                <Check size={12} aria-hidden="true" /> Đã chép
                              </>
                            ) : (
                              <>
                                <Copy size={12} aria-hidden="true" /> Sao chép
                              </>
                            )}
                          </button>
                        </dd>
                      </div>
                      <div>
                        <dt>Chủ tài khoản</dt>
                        <dd>{account.accountHolder}</dd>
                      </div>
                      <div>
                        <dt>Nội dung CK gợi ý</dt>
                        <dd className="tb-copyable-dd">
                          <span>{summary.code}</span>
                          <button
                            type="button"
                            className="tb-copy-chip"
                            onClick={() => copyValue("memo", summary.code)}
                          >
                            {copiedKey === "memo" ? (
                              <>
                                <Check size={12} aria-hidden="true" /> Đã chép
                              </>
                            ) : (
                              <>
                                <Copy size={12} aria-hidden="true" /> Sao chép
                              </>
                            )}
                          </button>
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="bill-empty">
                      Chủ trọ chưa cấu hình tài khoản nhận chuyển khoản cho khu
                      trọ này. Vui lòng liên hệ chủ trọ để lấy thông tin trước
                      khi chuyển.
                    </p>
                  )}
                </section>

                {canDeclare && (
                  <section className="tb-subpanel tb-declare-box">
                    <h3>Khai khoản đã thanh toán</h3>
                    <p className="bill-hint">
                      Chọn phương thức bạn đã dùng. Hóa đơn chỉ cập nhật số đã
                      thu sau khi chủ trọ xác nhận.
                    </p>
                    <form
                      className="bill-form bill-payment-form"
                      onSubmit={submit}
                    >
                      <label>
                        Số tiền đã giao/chuyển *
                        <div className="tb-amount-input-row">
                          <input
                            ref={amountInputRef}
                            type="number"
                            min="0.01"
                            step="any"
                            required
                            aria-invalid={
                              Number(form.amount) > Number(summary.amountDue)
                            }
                            value={form.amount}
                            onChange={(event) =>
                              update("amount", event.target.value)
                            }
                          />
                          <button
                            type="button"
                            className="bill-button bill-button--secondary bill-btn-compact"
                            onClick={() =>
                              update("amount", String(summary.amountDue))
                            }
                          >
                            Điền đủ {money(summary.amountDue)}
                          </button>
                        </div>
                        <small>
                          Còn phải thu: {money(summary.amountDue)}. Được khai
                          một phần, không vượt số này.
                        </small>
                      </label>
                      {Number(form.amount) > Number(summary.amountDue) && (
                        <p
                          className="bill-error bill-field--wide"
                          role="alert"
                        >
                          Số tiền khai vượt số còn phải thu. Hãy nhập lại; nếu
                          đã chuyển dư, vui lòng liên hệ chủ trọ.
                        </p>
                      )}
                      <label>
                        Phương thức
                        <select
                          value={form.method}
                          onChange={(event) =>
                            update("method", event.target.value)
                          }
                        >
                          <option value="BankTransfer">Đã chuyển khoản</option>
                          <option value="Cash">Đã giao tiền mặt</option>
                        </select>
                      </label>
                      <label>
                        Ngày đã giao/chuyển *
                        <input
                          type="date"
                          max={vietnamToday()}
                          required
                          value={form.paidAt}
                          onChange={(event) =>
                            update("paidAt", event.target.value)
                          }
                        />
                      </label>
                      {form.method === "BankTransfer" && (
                        <label>
                          Mã giao dịch (nếu có)
                          <input
                            maxLength={150}
                            placeholder="VD: FT26318..."
                            value={form.transactionCode}
                            onChange={(event) =>
                              update("transactionCode", event.target.value)
                            }
                          />
                        </label>
                      )}
                      <label className="bill-field--wide">
                        Ghi chú
                        <textarea
                          maxLength={500}
                          placeholder="Thông tin thêm để chủ trọ dễ đối soát…"
                          value={form.note}
                          onChange={(event) =>
                            update("note", event.target.value)
                          }
                        />
                      </label>
                      <TenantEvidenceSelector
                        key={invoiceId}
                        selections={selectedImages}
                        onChange={(images) =>
                          setEvidence({ invoiceId, images })
                        }
                        disabled={busy}
                      />
                      {submitError && (
                        <p
                          className="bill-error bill-field--wide"
                          role="alert"
                        >
                          {submitError}
                        </p>
                      )}
                      <button
                        className="bill-button"
                        type="submit"
                        disabled={busy || !form.amount}
                      >
                        {busy ? "Đang gửi…" : "Gửi yêu cầu xác nhận"}
                      </button>
                    </form>
                  </section>
                )}

                {!accountLoading &&
                  account &&
                  !accountError &&
                  !account.canDeclarePayment &&
                  Number(summary.amountDue) > 0 && (
                    <p className="bill-empty bill-payment-alert">
                      Bạn vẫn xem được hóa đơn và lịch sử của mình. Tài khoản
                      của bạn hiện không thể khai thêm khoản thanh toán cho hóa
                      đơn này.
                    </p>
                  )}

                {!accountLoading &&
                  account &&
                  !accountError &&
                  Number(summary.amountDue) <= 0 && (
                    <p className="bill-empty bill-payment-alert">
                      Hóa đơn đã thanh toán đủ; không còn khoản phải thu để
                      khai.
                    </p>
                  )}
              </div>
            )}

            {activeTab === "history" && (
              <div className="tb-tab-panel" role="tabpanel">
                <div className="tb-history-head">
                  <h3>Khoản tôi đã khai</h3>
                  {canDeclare && (
                    <button
                      type="button"
                      className="bill-button bill-button--secondary bill-btn-compact"
                      onClick={() => openPaymentTab()}
                    >
                      Khai thêm khoản mới
                    </button>
                  )}
                </div>
                {historyLoading ? (
                  <p role="status">Đang tải lịch sử…</p>
                ) : historyError ? (
                  <p className="bill-error" role="alert">
                    {historyError}{" "}
                    <button
                      className="bill-link"
                      type="button"
                      onClick={() => setRevision((value) => value + 1)}
                    >
                      Thử lại
                    </button>
                  </p>
                ) : payments.length ? (
                  <ul className="bill-payment-list">
                    {payments.map((item) => {
                      const isOperatorRecorded =
                        item.submittedByRole === "Landlord" ||
                        item.submittedByRole === "Manager" ||
                        (!item.submittedByName &&
                          !item.submittedByRole &&
                          item.status === "Success");
                      const submitter =
                        item.submittedByName || item.submittedByRole
                          ? formatPaymentActor(
                              item.submittedByName,
                              item.submittedByRole,
                              isOperatorRecorded ? "Chủ trọ / Quản lý" : "Người thuê",
                            )
                          : "";
                      const reviewer =
                        item.reviewedByName || item.reviewedByRole
                          ? formatPaymentActor(
                              item.reviewedByName,
                              item.reviewedByRole,
                              "",
                            )
                          : "";
                      const reviewedAt = item.reviewedAt || item.verifiedAt;
                      const sameOperator =
                        isOperatorRecorded &&
                        submitter &&
                        reviewer &&
                        submitter === reviewer;
                      return (
                        <li key={item.id}>
                          <div className="tb-payment-row-top">
                            <strong>
                              {money(item.claimedAmount)} ·{" "}
                              {item.method === "Cash"
                                ? "Tiền mặt"
                                : "Chuyển khoản"}
                            </strong>
                            <span
                              className="bill-payment-status"
                              data-status={item.status}
                            >
                              {paymentStatus[item.status] || item.status}
                            </span>
                          </div>
                          {item.verifiedAmount != null && (
                            <span>
                              Xác nhận thực nhận:{" "}
                              <strong>{money(item.verifiedAmount)}</strong>
                            </span>
                          )}
                          {isOperatorRecorded ? (
                            <small>
                              Người ghi nhận:{" "}
                              <strong>{submitter || reviewer || "Chủ trọ / Quản lý"}</strong>
                              {reviewedAt
                                ? ` · ${formatVietnamDate(reviewedAt, true)}`
                                : ""}
                            </small>
                          ) : (
                            submitter && (
                              <small>
                                Người gửi yêu cầu: <strong>{submitter}</strong>
                              </small>
                            )
                          )}
                          {reviewer && !sameOperator && (!isOperatorRecorded || submitter) && (
                            <small>
                              {item.status === "Failed"
                                ? "Người từ chối"
                                : "Người duyệt"}
                              : <strong>{reviewer}</strong>
                              {reviewedAt
                                ? ` · ${formatVietnamDate(reviewedAt, true)}`
                                : ""}
                            </small>
                          )}
                          <small>
                            {item.paidAt
                              ? `Ngày ${formatVietnamDate(item.paidAt)}`
                              : ""}
                            {item.transactionCode &&
                              ` · Mã GD: ${item.transactionCode}`}
                          </small>
                          {item.note && <small>Ghi chú: {item.note}</small>}
                          {item.reviewReason && (
                            <small>Lý do duyệt: {item.reviewReason}</small>
                          )}
                          <EvidenceManager paymentId={item.id} tenant readOnly />
                          {failedEvidence[item.id] && (
                            <div>
                              <p className="bill-error" role="alert">
                                Chưa tải được{" "}
                                {failedEvidence[item.id].images.length} ảnh.{" "}
                                {failedEvidence[item.id].error}
                              </p>
                              <button
                                type="button"
                                className="bill-button bill-button--secondary bill-btn-compact"
                                disabled={busy}
                                onClick={() => retryEvidence(item.id)}
                              >
                                {busy ? "Đang tải ảnh…" : "Thử tải lại ảnh"}
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="tb-filter-empty">
                    <History size={24} aria-hidden="true" />
                    <strong>Chưa có khai báo thanh toán</strong>
                    <p>
                      Bạn chưa khai khoản thanh toán nào cho hóa đơn{" "}
                      {summary.code}.
                    </p>
                    {canDeclare && (
                      <button
                        type="button"
                        className="bill-button bill-btn-compact"
                        onClick={() => openPaymentTab()}
                      >
                        Khai báo thanh toán ngay
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      ) : null}
      {confirmDialog}
    </div>
  );
}

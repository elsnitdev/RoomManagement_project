import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Building2,
  Check,
  CheckCheck,
  CircleHelp,
  ClipboardList,
  Clock,
  Copy,
  Eye,
  FileText,
  Filter,
  Home,
  MapPin,
  PenLine,
  ReceiptText,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  UserRound,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { initialUsers } from "./mockData";
import {
  tenantMockInvoiceItems,
  tenantMockNotices,
  tenantMockProfiles,
} from "./tenantMockData";
import { requestApi } from "./services/api/requestApi";
import { getMyProfile, updateMyProfile } from "./services/api/userApi";
import TenantContracts from "./components/contracts/TenantContracts";
import TenantOverview from "./components/TenantOverview";
import "./Tenant.css";

const money = (value) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
const balanceOf = (invoice) =>
  Math.max(0, Number(invoice.amount || 0) - Number(invoice.paid || 0));
const dateOf = (value) => {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value || "");
  return match
    ? new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]))
    : null;
};
const invoiceStatus = (invoice) => {
  if (balanceOf(invoice) === 0)
    return { label: "Đã thanh toán", tone: "success" };
  const due = dateOf(invoice.due);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (due && due < today) return { label: "Quá hạn", tone: "danger" };
  return Number(invoice.paid || 0) > 0
    ? { label: "Thanh toán một phần", tone: "warning" }
    : { label: "Chưa thanh toán", tone: "neutral" };
};
const requestLabels = {
  new: "Đã gửi",
  progress: "Đang xử lý",
  done: "Đã hoàn tất",
};
async function copyCode(code, notify) {
  try {
    await navigator.clipboard.writeText(code);
    notify?.(`Đã sao chép mã ${code}.`);
  } catch {
    notify?.("Không sao chép được. Vui lòng chọn và sao chép mã thủ công.");
  }
}
const pageMeta = {
  overview: [
    "TỔNG QUAN",
    "Chỗ ở của bạn",
    "Những thông tin cần biết trong một nơi.",
  ],
  room: [
    "CHỖ Ở HIỆN TẠI",
    "Phòng của tôi",
    "Thông tin phòng và khu trọ bạn đang ở.",
  ],
  billing: [
    "TÀI CHÍNH",
    "Hóa đơn của tôi",
    "Theo dõi các kỳ thanh toán và số tiền còn lại.",
  ],
  contracts: [
    "HỢP ĐỒNG",
    "Hợp đồng thuê",
    "Thông tin thỏa thuận thuê phòng hiện tại.",
  ],
  requests: [
    "HỖ TRỢ",
    "Yêu cầu của tôi",
    "Gửi vấn đề cần hỗ trợ và theo dõi tiến độ.",
  ],
  notices: [
    "CẦN CHÚ Ý",
    "Thông báo quan trọng",
    "Các việc cần chú ý liên quan đến chỗ ở.",
  ],
  profile: [
    "TÀI KHOẢN",
    "Thông tin cá nhân",
    "Kiểm tra thông tin tài khoản của bạn.",
  ],
};

function Header({ page, name }) {
  const [eyebrow, title, description] = pageMeta[page] || pageMeta.overview;
  return (
    <header className="tn-heading">
      <span>{eyebrow}</span>
      <h1>{page === "overview" && name ? `Chào ${name}` : title}</h1>
      <p>{description}</p>
    </header>
  );
}

function Empty({ icon: Icon = CircleHelp, title, description }) {
  return (
    <div className="tn-empty">
      <Icon size={25} aria-hidden="true" />
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  );
}

function StateTag({ label, tone = "neutral" }) {
  return <span className={`tn-tag tn-tag--${tone}`}>{label}</span>;
}

function LinkButton({ children, onClick, secondary = false }) {
  return (
    <button
      type="button"
      className={`tn-action${secondary ? " tn-action--secondary" : ""}`}
      onClick={onClick}
    >
      {children}
      <ArrowRight size={15} aria-hidden="true" />
    </button>
  );
}

function Field({ label, value }) {
  return (
    <div className="tn-field">
      <dt>{label}</dt>
      <dd>{value || "Chưa cập nhật"}</dd>
    </div>
  );
}

function RoomPage({ room, property, navigate }) {
  return (
    <>
      <Header page="room" />
      {room ? (
        <div className="tn-room-grid">
          <section className="tn-card tn-room-main">
            <div className="tn-room-photo">
              <img src="/room-studio.jpg" alt="Ảnh minh họa phòng trọ" />
              <span>Ảnh minh họa</span>
            </div>
            <div className="tn-room-content">
              <div className="tn-section-head">
                <div>
                  <span>PHÒNG ĐANG Ở</span>
                  <h2>Phòng {room.number}</h2>
                </div>
                <StateTag label="Đang ở" tone="success" />
              </div>
              <p className="tn-room-address">
                <Building2 size={16} aria-hidden="true" />
                {property?.name || "Khu trọ chưa cập nhật"}
              </p>
              <p className="tn-room-address">
                <MapPin size={16} aria-hidden="true" />
                {property?.address || "Địa chỉ chưa cập nhật"}
              </p>
              <dl className="tn-facts">
                <Field
                  label="Tầng"
                  value={
                    room.floor === 0
                      ? "Tầng trệt"
                      : room.floor != null
                        ? `Tầng ${room.floor}`
                        : ""
                  }
                />
                <Field
                  label="Diện tích"
                  value={room.area ? `${room.area} m²` : ""}
                />
                <Field label="Giá thuê/tháng" value={money(room.price)} />
                <Field label="Kỳ thanh toán tiếp theo" value={room.due} />
              </dl>
              {room.description && (
                <p className="tn-room-description">{room.description}</p>
              )}
            </div>
          </section>
          <aside className="tn-card tn-room-side">
            <div className="tn-card-kicker">
              <UserRound size={16} aria-hidden="true" /> NGƯỜI ĐANG Ở
            </div>
            {room.occupants?.length ? (
              <ul className="tn-occupants">
                {room.occupants.map((person) => (
                  <li key={person}>{person}</li>
                ))}
              </ul>
            ) : (
              <p>{room.tenant || "Chưa có danh sách người ở."}</p>
            )}
            <div className="tn-room-actions">
              <LinkButton
                secondary
                onClick={() => navigate("tenant/contracts")}
              >
                Xem hợp đồng
              </LinkButton>
              <LinkButton secondary onClick={() => navigate("tenant/billing")}>
                Xem hóa đơn
              </LinkButton>
              <LinkButton onClick={() => navigate("tenant/requests")}>
                Gửi yêu cầu
              </LinkButton>
            </div>
          </aside>
        </div>
      ) : (
        <section className="tn-card">
          <Empty
            icon={Home}
            title="Chưa có phòng được liên kết"
            description="Thông tin chỗ ở sẽ xuất hiện khi tài khoản được liên kết với phòng."
          />
        </section>
      )}
    </>
  );
}

function BillingPage({ invoices, notify }) {
  const [selectedId, setSelectedId] = useState(null);
  const [filter, setFilter] = useState("all");
  const filtered = invoices.filter(
    (invoice) =>
      filter === "all" ||
      (filter === "open" ? balanceOf(invoice) > 0 : balanceOf(invoice) === 0),
  );
  const selected =
    filtered.find((item) => item.id === selectedId) || filtered[0];
  const items = selected?.items?.length
    ? selected.items
    : tenantMockInvoiceItems[selected?.id] || [];
  const filters = [
    { id: "all", label: "Tất cả", count: invoices.length },
    {
      id: "open",
      label: "Còn phải thu",
      count: invoices.filter((item) => balanceOf(item) > 0).length,
    },
    {
      id: "paid",
      label: "Đã thanh toán",
      count: invoices.filter((item) => balanceOf(item) === 0).length,
    },
  ];
  return (
    <>
      <Header page="billing" />
      <div className="tn-billing-layout">
        <section className="tn-card tn-billing-list">
          <div className="tn-section-head">
            <div>
              <span>CÁC KỲ HÓA ĐƠN</span>
              <h2>Danh sách hóa đơn</h2>
            </div>
            <small>{invoices.length} kỳ</small>
          </div>
          <div className="tn-filter-bar" role="group" aria-label="Lọc hóa đơn">
            {filters.map((item) => (
              <button
                key={item.id}
                type="button"
                className={filter === item.id ? "is-active" : ""}
                onClick={() => {
                  setFilter(item.id);
                  setSelectedId(null);
                }}
                aria-pressed={filter === item.id}
              >
                {item.label}
                <span>{item.count}</span>
              </button>
            ))}
          </div>
          {filtered.length ? (
            <>
              <div className="tn-bill-head" aria-hidden="true">
                <span>Kỳ / Mã</span>
                <span>Hạn thu</span>
                <span>Tổng tiền</span>
                <span>Còn thu</span>
              </div>
              <ul className="tn-bills">
                {filtered.map((invoice) => {
                  const status = invoiceStatus(invoice);
                  return (
                    <li key={invoice.id}>
                      <button
                        type="button"
                        className={
                          selected?.id === invoice.id ? "is-selected" : ""
                        }
                        onClick={() => setSelectedId(invoice.id)}
                        aria-pressed={selected?.id === invoice.id}
                      >
                        <span>
                          <strong>Kỳ {invoice.month}</strong>
                          <small>{invoice.id}</small>
                        </span>
                        <span>{invoice.due}</span>
                        <span>{money(invoice.amount)}</span>
                        <span>
                          <strong>{money(balanceOf(invoice))}</strong>
                          <StateTag {...status} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <Empty
              icon={ReceiptText}
              title="Không có hóa đơn phù hợp"
              description="Chọn trạng thái khác để xem các kỳ hóa đơn."
            />
          )}
        </section>
        <aside className="tn-card tn-bill-detail">
          <div className="tn-section-head">
            <div>
              <span>CHI TIẾT HÓA ĐƠN</span>
              <h2>{selected?.id || "Chưa có hóa đơn"}</h2>
            </div>
            {selected && <StateTag {...invoiceStatus(selected)} />}
          </div>
          {selected ? (
            <>
              <div className="tn-bill-period">
                Phòng {selected.room} · Kỳ {selected.month}
              </div>
              <dl className="tn-bill-totals">
                <Field label="Tổng hóa đơn" value={money(selected.amount)} />
                <Field label="Đã ghi nhận" value={money(selected.paid)} />
                <Field
                  label="Còn phải thu"
                  value={money(balanceOf(selected))}
                />
                <Field label="Hạn thanh toán" value={selected.due} />
              </dl>
              {items.length > 0 && (
                <div className="tn-bill-items">
                  <h3>Các khoản thu</h3>
                  {items.map((item) => (
                    <div key={item.id}>
                      <span>{item.description}</span>
                      <strong>{money(item.amount)}</strong>
                    </div>
                  ))}
                </div>
              )}
              {selected.adjustments?.length > 0 && (
                <div className="tn-bill-adjustments">
                  <h3>Điều chỉnh</h3>
                  {selected.adjustments.map((item) => (
                    <p key={item.id}>
                      {item.reason} · {item.direction === "add" ? "+" : "−"}
                      {money(item.amount)}
                    </p>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="tn-inline-action"
                onClick={() => copyCode(selected.id, notify)}
              >
                <Copy size={14} aria-hidden="true" /> Sao chép mã hóa đơn
              </button>
              <p className="tn-small-note">
                Số liệu đang dùng dữ liệu mẫu, chưa kết nối lịch sử giao dịch.
              </p>
            </>
          ) : (
            <p className="tn-small-note">Chọn một hóa đơn để xem thông tin.</p>
          )}
        </aside>
      </div>
    </>
  );
}

function ContractsPage({ notify }) {
  return <TenantContracts notify={notify} />;
}

const tenantStatusMap = {
  Open: { label: "Chờ xử lý", tone: "neutral" },
  InProgress: { label: "Đang xử lý", tone: "warning" },
  Resolved: { label: "Đã giải quyết", tone: "success" },
  Closed: { label: "Đã đóng", tone: "danger" },
};

const REQUEST_PRESETS = [
  {
    id: "repair",
    label: "Sửa chữa thiết bị / CSVC",
    description: "Đèn, quạt, máy lạnh, vòi nước, khóa cửa...",
    icon: Wrench,
    defaultTitle: "Sửa chữa thiết bị / Cơ sở vật chất",
    placeholder:
      "Ví dụ: Máy lạnh phòng 202 bị chảy nước và quạt kêu to, vòi sen bị rò... Vui lòng kiểm tra và hỗ trợ sửa chữa.",
  },
  {
    id: "utility",
    label: "Điện nước & Dịch vụ",
    description: "Chỉ số điện/nước, mạng WiFi, rác, thẻ xe...",
    icon: Zap,
    defaultTitle: "Hỗ trợ điện nước & Dịch vụ mạng",
    placeholder:
      "Ví dụ: Áp lực nước sinh hoạt yếu, mạng WiFi phòng chập chờn, muốn đối soát lại chỉ số điện nước tháng này...",
  },
  {
    id: "security",
    label: "Tiếng ồn & An ninh",
    description: "Tiếng ồn đêm, vệ sinh, trật tự lối đi...",
    icon: ShieldAlert,
    defaultTitle: "Phản ánh tiếng ồn & Trật tự an ninh",
    placeholder:
      "Ví dụ: Phòng bên cạnh thường xuyên gây ồn sau 23h, rác hành lang chưa được thu gom, cửa khóa cổng khó mở...",
  },
  {
    id: "other",
    label: "Yêu cầu khác",
    description: "Tự do nhập tiêu đề theo nhu cầu riêng",
    icon: PenLine,
    defaultTitle: "",
    placeholder:
      "Mô tả chi tiết nội dung yêu cầu, đề xuất hoặc thắc mắc của bạn gửi tới chủ trọ...",
  },
];

const formatDateTime = (value) => {
  if (!value) return "";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return String(value);
  }
};

function TenantRequestDetailModal({ request, onClose }) {
  if (!request) return null;
  const st = tenantStatusMap[request.status] || {
    label: request.status,
    tone: "neutral",
  };

  return (
    <div
      className="tn-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tn-req-detail-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tn-modal tn-req-detail-modal">
        <header className="tn-modal-head">
          <div className="tn-modal-head__info">
            <span className="tn-card-kicker">CHI TIẾT YÊU CẦU</span>
            <h2 id="tn-req-detail-title">{request.title}</h2>
          </div>
          <button
            type="button"
            className="tn-modal-close"
            onClick={onClose}
            aria-label="Đóng"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="tn-modal-body">
          <div className="tn-req-detail-meta-grid">
            <div className="tn-req-detail-meta-item">
              <small>Trạng thái xử lý</small>
              <StateTag label={st.label} tone={st.tone} />
            </div>
            <div className="tn-req-detail-meta-item">
              <small>Tiếp nhận từ chủ trọ</small>
              <span
                className={`tn-req-read-pill ${request.landlordIsRead ? "is-read" : "is-unread"}`}
              >
                {request.landlordIsRead ? (
                  <>
                    <CheckCheck size={14} aria-hidden="true" />
                    <span>
                      Đã xem
                      {request.landlordReadAt
                        ? ` (${formatDateTime(request.landlordReadAt)})`
                        : ""}
                    </span>
                  </>
                ) : (
                  <>
                    <Eye size={14} aria-hidden="true" />
                    <span>Chủ trọ chưa xem</span>
                  </>
                )}
              </span>
            </div>
            <div className="tn-req-detail-meta-item">
              <small>Khu trọ & phòng</small>
              <strong>
                <Building2 size={14} aria-hidden="true" />
                {request.propertyName} · Phòng {request.roomNumber}
              </strong>
            </div>
            <div className="tn-req-detail-meta-item">
              <small>Thời gian gửi</small>
              <span>
                <Clock size={14} aria-hidden="true" />
                {formatDateTime(request.createdAt)}
              </span>
            </div>
          </div>

          <div className="tn-req-detail-content-box">
            <label>Nội dung yêu cầu</label>
            <p>{request.content}</p>
          </div>

          <div className="tn-req-detail-help">
            <CircleHelp size={16} aria-hidden="true" />
            <p>
              Chủ trọ sẽ nhận được thông báo về yêu cầu này và tiến hành kiểm
              tra, phản hồi hoặc hỗ trợ bạn trong thời gian sớm nhất.
            </p>
          </div>
        </div>

        <footer className="tn-modal-foot">
          <button
            type="button"
            className="tn-action tn-action--secondary"
            onClick={onClose}
          >
            Đóng
          </button>
        </footer>
      </div>
    </div>
  );
}

function RequestsPage({ notify }) {
  const [selectedPreset, setSelectedPreset] = useState("repair");
  const [title, setTitle] = useState(REQUEST_PRESETS[0].defaultTitle);
  const [isCustomTitle, setIsCustomTitle] = useState(false);
  const [content, setContent] = useState("");
  const [selectedContractId, setSelectedContractId] = useState("");
  const [activeStays, setActiveStays] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [filter, setFilter] = useState("all");
  const [propertyFilter, setPropertyFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRequest, setSelectedRequest] = useState(null);

  const loadData = async (signal) => {
    setLoading(true);
    setListError("");
    try {
      const [stays, requestsRes] = await Promise.all([
        requestApi.getMyRequestProperties({ signal }).catch(() => []),
        requestApi.getMyRequests({ page: 1, pageSize: 50, signal }),
      ]);
      setActiveStays(stays);
      if (stays.length === 1) {
        setSelectedContractId(stays[0].contractId);
      }
      const items = requestsRes?.data || [];
      setRequests(items);
    } catch (e) {
      if (!signal?.aborted) {
        setListError(e.message || "Không thể tải danh sách yêu cầu.");
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, []);

  function handleSelectPreset(preset) {
    setSelectedPreset(preset.id);
    setError("");
    if (preset.id === "other") {
      setIsCustomTitle(true);
      if (
        REQUEST_PRESETS.some(
          (p) => p.id !== "other" && p.defaultTitle === title,
        )
      ) {
        setTitle("");
      }
    } else {
      setIsCustomTitle(false);
      setTitle(preset.defaultTitle);
    }
  }

  const currentPreset =
    REQUEST_PRESETS.find((p) => p.id === selectedPreset) || REQUEST_PRESETS[0];

  // Property options for filter
  const propertyOptions = useMemo(() => {
    const map = new Map();
    activeStays.forEach((s) => {
      if (s.propertyName) map.set(s.propertyName, s.propertyName);
    });
    requests.forEach((r) => {
      if (r.propertyName) map.set(r.propertyName, r.propertyName);
    });
    return Array.from(map.values());
  }, [activeStays, requests]);

  const filtered = useMemo(() => {
    return requests.filter((req) => {
      // 1. Status filter
      if (
        filter === "open" &&
        !(req.status === "Open" || req.status === "InProgress")
      ) {
        return false;
      }
      if (
        filter === "done" &&
        !(req.status === "Resolved" || req.status === "Closed")
      ) {
        return false;
      }
      // 2. Property filter
      if (propertyFilter !== "all" && req.propertyName !== propertyFilter) {
        return false;
      }
      // 3. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchTitle = (req.title || "").toLowerCase().includes(q);
        const matchContent = (req.content || "").toLowerCase().includes(q);
        const matchProp = (req.propertyName || "").toLowerCase().includes(q);
        const matchRoom = (req.roomNumber || "").toLowerCase().includes(q);
        if (!matchTitle && !matchContent && !matchProp && !matchRoom) {
          return false;
        }
      }
      return true;
    });
  }, [requests, filter, propertyFilter, searchQuery]);

  async function submit(event) {
    event.preventDefault();
    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    const selectedStay = activeStays.find(
      (stay) => stay.contractId === selectedContractId,
    );
    if (activeStays.length > 1 && !selectedContractId) {
      setError("Vui lòng chọn khu trọ/phòng bạn muốn gửi yêu cầu.");
      return;
    }
    if (!cleanTitle) {
      setError("Tiêu đề yêu cầu không được để trống.");
      return;
    }
    if (!cleanContent) {
      setError("Nội dung chi tiết không được để trống.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const created = await requestApi.createTenantRequest({
        propertyId: selectedStay?.propertyId || undefined,
        contractId: selectedStay?.contractId || selectedContractId || undefined,
        title: cleanTitle,
        content: cleanContent,
      });
      setRequests((current) => [created, ...current]);
      setSelectedPreset("repair");
      setTitle(REQUEST_PRESETS[0].defaultTitle);
      setIsCustomTitle(false);
      setContent("");
      setSelectedRequest(created);
      notify?.("Đã gửi yêu cầu tới chủ trọ thành công.");
    } catch (e) {
      setError(e.message || "Không thể gửi yêu cầu. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  }

  async function inspectRequest(req) {
    setSelectedRequest(req);
    try {
      const fresh = await requestApi.getMyRequestById(req.id);
      setSelectedRequest(fresh);
      setRequests((current) =>
        current.map((item) => (item.id === fresh.id ? fresh : item)),
      );
    } catch {
      // ignore background refresh error
    }
  }

  const openCount = requests.filter(
    (i) => i.status === "Open" || i.status === "InProgress",
  ).length;
  const doneCount = requests.filter(
    (i) => i.status === "Resolved" || i.status === "Closed",
  ).length;
  const readCount = requests.filter((i) => i.landlordIsRead).length;

  return (
    <>
      <Header page="requests" />

      {/* Stats summary bar */}
      <section
        className="tn-req-stats"
        aria-label="Thống kê yêu cầu người thuê"
      >
        <div className="tn-req-stat-card">
          <div className="tn-req-stat-card__icon tn-req-stat-card__icon--primary">
            <ClipboardList size={18} aria-hidden="true" />
          </div>
          <div className="tn-req-stat-card__content">
            <span>Tổng yêu cầu đã gửi</span>
            <strong>{requests.length}</strong>
          </div>
        </div>
        <div className="tn-req-stat-card">
          <div className="tn-req-stat-card__icon tn-req-stat-card__icon--warning">
            <Clock size={18} aria-hidden="true" />
          </div>
          <div className="tn-req-stat-card__content">
            <span>Đang xử lý</span>
            <strong>{openCount}</strong>
          </div>
        </div>
        <div className="tn-req-stat-card">
          <div className="tn-req-stat-card__icon tn-req-stat-card__icon--success">
            <CheckCheck size={18} aria-hidden="true" />
          </div>
          <div className="tn-req-stat-card__content">
            <span>Chủ trọ đã xem</span>
            <strong>{readCount}</strong>
          </div>
        </div>
        <div className="tn-req-stat-card">
          <div className="tn-req-stat-card__icon tn-req-stat-card__icon--neutral">
            <Check size={18} aria-hidden="true" />
          </div>
          <div className="tn-req-stat-card__content">
            <span>Đã hoàn thành</span>
            <strong>{doneCount}</strong>
          </div>
        </div>
      </section>

      <div className="tn-request-layout">
        {/* Cột trái: Form tạo yêu cầu */}
        <section className="tn-card tn-request-form-card">
          <div className="tn-section-head">
            <div>
              <span className="tn-card-kicker">GỬI TỚI CHỦ TRỌ</span>
              <h2>Tạo yêu cầu mới</h2>
            </div>
            <div className="tn-req-head-badge">
              <Wrench size={16} aria-hidden="true" />
            </div>
          </div>
          <p className="tn-small-note">
            Chọn chủ trọ / phòng áp dụng, phân loại yêu cầu và điền chi tiết tình
            trạng để chủ trọ hỗ trợ bạn nhanh nhất.
          </p>

          <form onSubmit={submit} noValidate className="tn-req-form">
            {/* Thanh chủ trọ / phòng áp dụng */}
            <div className="tn-req-form-group">
              {activeStays.length === 0 ? (
                <div className="tn-req-stay-box tn-req-stay-box--empty">
                  <AlertCircle size={18} aria-hidden="true" />
                  <div>
                    <strong>Chưa có hợp đồng thuê hoạt động</strong>
                    <p>
                      Bạn cần có phòng đang thuê để gửi yêu cầu hỗ trợ tới chủ
                      trọ.
                    </p>
                  </div>
                </div>
              ) : activeStays.length === 1 ? (
                <div className="tn-req-stay-box tn-req-stay-box--single">
                  <Building2
                    size={20}
                    className="tn-req-stay-box__icon"
                    aria-hidden="true"
                  />
                  <div className="tn-req-stay-box__info">
                    <small>CHỦ TRỌ TIẾP NHẬN YÊU CẦU</small>
                    <strong>
                      {activeStays[0].propertyName} · Phòng{" "}
                      {activeStays[0].roomNumber}
                    </strong>
                    <p>
                      Yêu cầu sẽ được chuyển trực tiếp tới chủ trọ quản lý khu
                      này.
                    </p>
                  </div>
                  <span className="tn-req-stay-box__badge">Đang thuê</span>
                </div>
              ) : (
                <label className="tn-req-label">
                  <span>
                    Khu trọ & phòng áp dụng{" "}
                    <span className="tn-req-required">*</span>
                  </span>
                  <select
                    value={selectedContractId}
                    onChange={(e) => {
                      setSelectedContractId(e.target.value);
                      setError("");
                    }}
                    required
                  >
                    <option value="">
                      -- Chọn khu trọ & phòng bạn muốn gửi yêu cầu --
                    </option>
                    {activeStays.map((stay) => (
                      <option key={stay.contractId} value={stay.contractId}>
                        {stay.propertyName} — Phòng {stay.roomNumber}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {/* Selection loại yêu cầu chung (3 loại chung + Khác) */}
            <div className="tn-req-form-group">
              <label className="tn-req-label">
                <span>
                  Phân loại yêu cầu <span className="tn-req-required">*</span>
                </span>
              </label>
              <div
                className="tn-req-presets-grid"
                role="radiogroup"
                aria-label="Phân loại yêu cầu"
              >
                {REQUEST_PRESETS.map((preset) => {
                  const Icon = preset.icon;
                  const isActive = selectedPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      className={`tn-req-preset-btn ${isActive ? "is-active" : ""}`}
                      onClick={() => handleSelectPreset(preset)}
                    >
                      <span className="tn-req-preset-btn__icon">
                        <Icon size={16} aria-hidden="true" />
                      </span>
                      <div className="tn-req-preset-btn__text">
                        <strong>{preset.label}</strong>
                        <small>{preset.description}</small>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tiêu đề yêu cầu: hiển thị input khi chọn "Khác" hoặc khi người dùng muốn sửa */}
            <div className="tn-req-form-group">
              {isCustomTitle || selectedPreset === "other" ? (
                <label className="tn-req-label">
                  <div className="tn-req-label-row">
                    <span>
                      Tiêu đề yêu cầu <span className="tn-req-required">*</span>
                    </span>
                    {selectedPreset !== "other" && (
                      <button
                        type="button"
                        className="tn-req-label-link"
                        onClick={() => {
                          setIsCustomTitle(false);
                          setTitle(currentPreset.defaultTitle);
                        }}
                      >
                        Dùng tiêu đề mẫu
                      </button>
                    )}
                  </div>
                  <input
                    value={title}
                    onChange={(event) => {
                      setTitle(event.target.value);
                      setError("");
                    }}
                    maxLength={250}
                    placeholder={
                      selectedPreset === "other"
                        ? "Ví dụ: Đăng ký thêm xe máy, xin cấp lại chìa khóa..."
                        : "Nhập tiêu đề yêu cầu..."
                    }
                    required
                    autoFocus={selectedPreset === "other"}
                  />
                </label>
              ) : (
                <div className="tn-req-title-preview">
                  <div className="tn-req-title-preview__content">
                    <small>Tiêu đề áp dụng</small>
                    <strong>{title}</strong>
                  </div>
                  <button
                    type="button"
                    className="tn-req-title-preview__edit-btn"
                    onClick={() => setIsCustomTitle(true)}
                    title="Chỉnh sửa chi tiết tiêu đề nếu muốn"
                  >
                    <PenLine size={13} aria-hidden="true" />
                    <span>Sửa tiêu đề</span>
                  </button>
                </div>
              )}
            </div>

            {/* Nội dung chi tiết */}
            <div className="tn-req-form-group">
              <label className="tn-req-label">
                <div className="tn-req-label-row">
                  <span>
                    Nội dung chi tiết <span className="tn-req-required">*</span>
                  </span>
                  <small className="tn-req-char-count">
                    {content.length}/4000
                  </small>
                </div>
                <textarea
                  value={content}
                  onChange={(event) => {
                    setContent(event.target.value);
                    setError("");
                  }}
                  maxLength={4000}
                  rows={5}
                  placeholder={currentPreset.placeholder}
                  required
                />
              </label>
            </div>

            {error && (
              <p className="tn-form-error" role="alert">
                <AlertCircle size={15} aria-hidden="true" />
                {error}
              </p>
            )}

            <button
              className="tn-submit tn-req-submit-btn"
              type="submit"
              disabled={submitting}
            >
              <Send size={15} aria-hidden="true" />
              {submitting ? "Đang gửi yêu cầu..." : "Gửi yêu cầu tới chủ trọ"}
            </button>
          </form>
        </section>

        {/* Cột phải: Danh sách yêu cầu đã gửi & bộ lọc */}
        <section className="tn-card tn-request-history-card">
          <div className="tn-section-head">
            <div>
              <span className="tn-card-kicker">THEO DÕI TRẠNG THÁI</span>
              <h2>Yêu cầu đã gửi</h2>
            </div>
            <span className="tn-req-count-badge">
              {filtered.length} / {requests.length} yêu cầu
            </span>
          </div>

          {/* Thanh phân bổ tìm kiếm & bộ lọc */}
          <div
            className="tn-req-toolbar"
            role="search"
            aria-label="Tìm kiếm và lọc yêu cầu"
          >
            <div className="tn-req-search-box">
              <Search
                size={14}
                className="tn-req-search-icon"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tiêu đề, nội dung, phòng..."
              />
              {searchQuery && (
                <button
                  type="button"
                  className="tn-req-search-clear"
                  onClick={() => setSearchQuery("")}
                  aria-label="Xóa từ khóa tìm kiếm"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </div>

            {propertyOptions.length > 1 && (
              <div className="tn-req-prop-filter">
                <select
                  value={propertyFilter}
                  onChange={(e) => setPropertyFilter(e.target.value)}
                  aria-label="Lọc theo khu trọ"
                >
                  <option value="all">Tất cả khu trọ</option>
                  {propertyOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div
              className="tn-filter-bar tn-req-status-filter"
              role="group"
              aria-label="Lọc theo trạng thái"
            >
              <button
                type="button"
                className={filter === "all" ? "is-active" : ""}
                onClick={() => setFilter("all")}
                aria-pressed={filter === "all"}
              >
                Tất cả <span>{requests.length}</span>
              </button>
              <button
                type="button"
                className={filter === "open" ? "is-active" : ""}
                onClick={() => setFilter("open")}
                aria-pressed={filter === "open"}
              >
                Đang xử lý <span>{openCount}</span>
              </button>
              <button
                type="button"
                className={filter === "done" ? "is-active" : ""}
                onClick={() => setFilter("done")}
                aria-pressed={filter === "done"}
              >
                Đã xong <span>{doneCount}</span>
              </button>
            </div>
          </div>

          {loading ? (
            <Empty
              icon={ClipboardList}
              title="Đang tải danh sách yêu cầu..."
              description="Vui lòng đợi giây lát trong khi hệ thống đồng bộ dữ liệu."
            />
          ) : listError ? (
            <Empty
              icon={AlertCircle}
              title="Không thể tải yêu cầu"
              description={listError}
            />
          ) : filtered.length ? (
            <div className="tn-req-card-list">
              {filtered.map((request) => {
                const st = tenantStatusMap[request.status] || {
                  label: request.status,
                  tone: "neutral",
                };
                const isSelected = selectedRequest?.id === request.id;
                return (
                  <article
                    key={request.id}
                    className={`tn-req-item-card tn-req-item-card--${st.tone} ${isSelected ? "is-selected" : ""}`}
                    onClick={() => inspectRequest(request)}
                    tabIndex={0}
                    role="button"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        inspectRequest(request);
                      }
                    }}
                  >
                    <div className="tn-req-item-card__head">
                      <div className="tn-req-item-card__title-group">
                        <strong className="tn-req-item-card__title">
                          {request.title}
                        </strong>
                        <div className="tn-req-item-card__meta-chips">
                          <span className="tn-req-chip">
                            <Building2 size={12} aria-hidden="true" />
                            {request.propertyName} · Phòng {request.roomNumber}
                          </span>
                          <span className="tn-req-chip">
                            <Clock size={12} aria-hidden="true" />
                            {formatDateTime(request.createdAt)}
                          </span>
                        </div>
                      </div>
                      <div className="tn-req-item-card__tags">
                        <StateTag label={st.label} tone={st.tone} />
                      </div>
                    </div>

                    <p className="tn-req-item-card__snippet">
                      {request.content}
                    </p>

                    <div className="tn-req-item-card__footer">
                      <span
                        className={`tn-req-read-pill ${request.landlordIsRead ? "is-read" : "is-unread"}`}
                      >
                        {request.landlordIsRead ? (
                          <>
                            <CheckCheck size={13} aria-hidden="true" />
                            <span>
                              Chủ trọ đã xem
                              {request.landlordReadAt
                                ? ` (${formatDateTime(request.landlordReadAt)})`
                                : ""}
                            </span>
                          </>
                        ) : (
                          <>
                            <Eye size={13} aria-hidden="true" />
                            <span>Chủ trọ chưa xem</span>
                          </>
                        )}
                      </span>
                      <span className="tn-req-item-card__detail-hint">
                        Xem chi tiết →
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="tn-req-empty-wrap">
              <Empty
                icon={ClipboardList}
                title={
                  searchQuery || propertyFilter !== "all" || filter !== "all"
                    ? "Không tìm thấy yêu cầu phù hợp"
                    : "Chưa có yêu cầu nào"
                }
                description={
                  searchQuery || propertyFilter !== "all" || filter !== "all"
                    ? "Hãy thử tìm kiếm bằng từ khóa khác hoặc đặt lại bộ lọc."
                    : "Khi bạn gửi yêu cầu hỗ trợ tới chủ trọ, toàn bộ tiến độ và trạng thái phản hồi sẽ hiển thị tại đây."
                }
              />
              {(searchQuery ||
                propertyFilter !== "all" ||
                filter !== "all") && (
                <button
                  type="button"
                  className="tn-action tn-action--secondary tn-req-reset-btn"
                  onClick={() => {
                    setSearchQuery("");
                    setPropertyFilter("all");
                    setFilter("all");
                  }}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>Đặt lại bộ lọc</span>
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Modal chi tiết yêu cầu khi click vào item */}
      {selectedRequest && (
        <TenantRequestDetailModal
          request={selectedRequest}
          onClose={() => setSelectedRequest(null)}
        />
      )}
    </>
  );
}

function NoticesPage({ notify }) {
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedNotice, setSelectedNotice] = useState(null);

  const loadAnnouncements = async (signal) => {
    setLoading(true);
    setError("");
    try {
      const response = await requestApi.getMyAnnouncements({
        page: 1,
        pageSize: 50,
        signal,
      });
      setAnnouncements(response?.data || []);
    } catch (e) {
      if (!signal?.aborted) {
        setError(e.message || "Không thể tải thông báo từ chủ trọ.");
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadAnnouncements(controller.signal);
    return () => controller.abort();
  }, []);

  const unread = announcements.filter((item) => !item.isRead);
  const visible = filter === "unread" ? unread : announcements;

  async function handleRead(notice) {
    setSelectedNotice(notice);
    if (notice.isRead) return;
    try {
      const updated = await requestApi.markAnnouncementAsRead(notice.id);
      setAnnouncements((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setSelectedNotice(updated);
    } catch (e) {
      notify?.(e.message || "Không thể đánh dấu đã đọc.");
    }
  }

  async function handleReadAll() {
    for (const item of unread) {
      try {
        const updated = await requestApi.markAnnouncementAsRead(item.id);
        setAnnouncements((current) =>
          current.map((x) => (x.id === updated.id ? updated : x)),
        );
      } catch {
        // ignore
      }
    }
    notify?.("Đã đánh dấu đọc toàn bộ thông báo.");
  }

  return (
    <>
      <Header page="notices" />
      <section className="tn-card tn-notices">
        <div className="tn-section-head">
          <div>
            <span>THÔNG BÁO TỪ CHỦ TRỌ</span>
            <h2>Bảng tin khu trọ</h2>
          </div>
          <small>{unread.length} chưa đọc</small>
        </div>
        <div className="tn-notice-toolbar">
          <div
            className="tn-filter-bar"
            role="group"
            aria-label="Lọc thông báo"
          >
            <button
              type="button"
              className={filter === "all" ? "is-active" : ""}
              onClick={() => setFilter("all")}
              aria-pressed={filter === "all"}
            >
              Tất cả <span>{announcements.length}</span>
            </button>
            <button
              type="button"
              className={filter === "unread" ? "is-active" : ""}
              onClick={() => setFilter("unread")}
              aria-pressed={filter === "unread"}
            >
              Chưa đọc <span>{unread.length}</span>
            </button>
          </div>
          <button
            type="button"
            className="tn-inline-action"
            onClick={handleReadAll}
            disabled={!unread.length}
          >
            <CheckCheck size={15} aria-hidden="true" /> Đánh dấu tất cả đã đọc
          </button>
        </div>

        {loading ? (
          <Empty
            icon={Bell}
            title="Đang tải thông báo..."
            description="Vui lòng đợi giây lát."
          />
        ) : error ? (
          <Empty
            icon={AlertCircle}
            title="Không thể tải thông báo"
            description={error}
          />
        ) : visible.length ? (
          <ul>
            {visible.map((notice) => {
              const isRead = notice.isRead;
              const isSelected = selectedNotice?.id === notice.id;
              return (
                <li
                  key={notice.id}
                  className={isRead ? "is-read" : "is-unread"}
                  style={{
                    cursor: "pointer",
                    background: isSelected ? "#f4f8ff" : undefined,
                    paddingLeft: "10px",
                    paddingRight: "10px",
                    borderRadius: "8px",
                  }}
                  onClick={() => handleRead(notice)}
                >
                  <span
                    className={`tn-notice-icon tn-notice-icon--${isRead ? "neutral" : "warning"}`}
                  >
                    <Bell size={18} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>{notice.title}</strong>
                    <p style={{ whiteSpace: "pre-wrap" }}>{notice.content}</p>
                    <small>
                      {notice.propertyName} · Phòng {notice.roomNumber} · Người
                      gửi: {notice.senderFullName} ·{" "}
                      {formatDateTime(notice.createdAt)}
                      {isRead && notice.readAt
                        ? ` · Đã xem lúc ${formatDateTime(notice.readAt)}`
                        : ""}
                    </small>
                    {!isRead && (
                      <div className="tn-notice-actions">
                        <button
                          type="button"
                          className="tn-inline-action"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRead(notice);
                          }}
                        >
                          <Check size={14} aria-hidden="true" /> Đánh dấu đã đọc
                        </button>
                      </div>
                    )}
                  </div>
                  <StateTag
                    label={isRead ? "Đã đọc" : "Mới"}
                    tone={isRead ? "neutral" : "warning"}
                  />
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty
            icon={Bell}
            title={
              filter === "unread"
                ? "Đã đọc hết thông báo"
                : "Chưa có thông báo từ chủ trọ"
            }
            description="Các thông báo mới từ chủ trọ sẽ xuất hiện tại đây."
          />
        )}
      </section>
    </>
  );
}

function ProfilePage({ user, profile, onSave, updateUser, notify }) {
  const [draft, setDraft] = useState(profile);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [profileLoading, setProfileLoading] = useState(Boolean(user?.id));
  const [profileLoadError, setProfileLoadError] = useState("");
  const [profileReload, setProfileReload] = useState(0);

  useEffect(() => {
    setDraft(profile);
    setEditing(false);
    setErrorMessage("");
  }, [profile, user?.id]);

  useEffect(() => {
    let active = true;
    if (user?.id) {
      setProfileLoading(true);
      setProfileLoadError("");
      getMyProfile()
        .then((res) => {
          if (!active) return;
          const data = res?.data || res;
          if (!data?.id) throw new Error("Máy chủ chưa trả về hồ sơ hợp lệ.");
          const next = {
            fullName: data.fullName ?? "",
            email: data.email ?? "",
            phoneNumber: data.phoneNumber ?? "",
            citizenId: data.citizenId ?? "",
            dateOfBirth: data.dateOfBirth
              ? String(data.dateOfBirth).split("T")[0]
              : "",
            address: data.address ?? "",
          };
          setDraft(next);
          onSave?.(next);
          updateUser?.(data);
        })
        .catch((err) => {
          if (active)
            setProfileLoadError(err.message || "Không tải được hồ sơ cá nhân.");
        })
        .finally(() => {
          if (active) setProfileLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [user?.id, profileReload, onSave, updateUser]);

  async function save(event) {
    event.preventDefault();
    if (!editing || profileLoading || profileLoadError) return;
    setErrorMessage("");

    const trimmedName = (draft.fullName || "").trim();
    if (!trimmedName) {
      setErrorMessage("Vui lòng nhập họ và tên.");
      return;
    }
    const trimmedPhone = (draft.phoneNumber || "").trim();
    if (trimmedPhone && !/^0\d{9}$/.test(trimmedPhone)) {
      setErrorMessage(
        "Số điện thoại không hợp lệ (phải gồm 10 chữ số và bắt đầu bằng số 0).",
      );
      return;
    }
    const trimmedCitizen = (draft.citizenId || "").trim();
    if (trimmedCitizen && !/^\d{12}$/.test(trimmedCitizen)) {
      setErrorMessage(
        "Số Căn cước công dân (CCCD) không hợp lệ (phải gồm đúng 12 chữ số).",
      );
      return;
    }
    if (draft.dateOfBirth) {
      const dob = new Date(draft.dateOfBirth);
      const today = new Date();
      if (dob > today) {
        setErrorMessage("Ngày sinh không được nằm ở tương lai.");
        return;
      }
      let age = today.getFullYear() - dob.getFullYear();
      const m = today.getMonth() - dob.getMonth();
      if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
        age--;
      }
      if (age < 18) {
        setErrorMessage("Người dùng phải từ đủ 18 tuổi trở lên.");
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        fullName: trimmedName,
        phoneNumber: trimmedPhone || null,
        citizenId: trimmedCitizen || null,
        dateOfBirth: draft.dateOfBirth || null,
        address: (draft.address || "").trim() || null,
      };

      const res = await updateMyProfile(payload);
      if (!res?.data) throw new Error("Máy chủ chưa xác nhận cập nhật hồ sơ.");
      const updatedData = {
        fullName: res.data.fullName ?? "",
        phoneNumber: res.data.phoneNumber ?? "",
        citizenId: res.data.citizenId ?? "",
        dateOfBirth: res.data.dateOfBirth
          ? String(res.data.dateOfBirth).split("T")[0]
          : "",
        address: res.data.address ?? "",
        email: res.data.email ?? "",
      };

      updateUser?.(res.data);
      onSave?.(updatedData);
      setDraft(updatedData);
      setEditing(false);
      notify?.("Cập nhật thông tin hồ sơ thành công.");
    } catch (err) {
      setErrorMessage(err.message || "Không thể cập nhật hồ sơ cá nhân.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Header page="profile" />
      <section className="tn-card tn-profile">
        <div className="tn-section-head">
          <div>
            <span>TÀI KHOẢN CỦA BẠN</span>
            <h2>{profile.fullName || user?.userName || "Người thuê"}</h2>
          </div>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            <StateTag label="Người thuê" tone="neutral" />
            <StateTag
              label={
                user?.identityVerificationStatus === "Verified"
                  ? "Đã xác minh danh tính"
                  : "Chưa xác minh (Unverified)"
              }
              tone={
                user?.identityVerificationStatus === "Verified"
                  ? "success"
                  : "warning"
              }
            />
          </div>
        </div>
        <p className="tn-small-note">
          Thông tin SĐT/CCCD tự khai ở trạng thái chưa xác minh vẫn dùng để nhận
          và xác nhận hợp đồng; không được tự đổi danh tính trên hợp đồng đã xác
          nhận.
        </p>
        {profileLoading && (
          <p role="status" className="tn-small-note">
            Đang tải hồ sơ cá nhân…
          </p>
        )}
        {profileLoadError && (
          <p role="alert" className="tn-form-error">
            <AlertCircle size={15} aria-hidden="true" />
            {profileLoadError}
            <button
              type="button"
              className="tn-action tn-action--secondary"
              onClick={() => setProfileReload((value) => value + 1)}
            >
              Tải lại
            </button>
          </p>
        )}
        <form onSubmit={save}>
          <label>
            Họ và tên
            <input
              value={draft.fullName}
              disabled={!editing || saving}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  fullName: event.target.value,
                }))
              }
              required
            />
          </label>
          <label>
            Email (Tài khoản)
            <input value={draft.email} disabled readOnly />
          </label>
          <label>
            Số điện thoại
            <input
              type="tel"
              value={draft.phoneNumber}
              disabled={!editing || saving}
              maxLength={10}
              placeholder="0912345678"
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  phoneNumber: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Số CCCD / CMND
            <input
              type="text"
              value={draft.citizenId}
              disabled={!editing || saving}
              maxLength={12}
              placeholder="12 chữ số CCCD"
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  citizenId: event.target.value,
                }))
              }
            />
            <small>CCCD hiện tại: {profile.citizenId || "Chưa cập nhật"}</small>
          </label>
          <label>
            Ngày tháng năm sinh
            <input
              type="date"
              value={draft.dateOfBirth}
              disabled={!editing || saving}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  dateOfBirth: event.target.value,
                }))
              }
            />
          </label>
          <label style={{ gridColumn: "1 / -1" }}>
            Địa chỉ thường trú / liên hệ
            <input
              value={draft.address}
              disabled={!editing || saving}
              placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố"
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  address: event.target.value,
                }))
              }
            />
          </label>

          {errorMessage && (
            <div
              className="tn-form-error"
              role="alert"
              style={{
                gridColumn: "1 / -1",
                padding: "9px 13px",
                background: "#fef2f2",
                border: "1px solid #fecaca",
                borderRadius: "7px",
                color: "#991b1b",
                fontSize: "12px",
                display: "flex",
                alignItems: "center",
                gap: "7px",
              }}
            >
              <AlertCircle size={15} style={{ flexShrink: 0 }} />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="tn-profile-actions">
            {editing ? (
              <>
                <button
                  type="button"
                  className="tn-action tn-action--secondary"
                  disabled={saving}
                  onClick={() => {
                    setDraft(profile);
                    setErrorMessage("");
                    setEditing(false);
                  }}
                >
                  Hủy
                </button>
                <button type="submit" className="tn-submit" disabled={saving}>
                  {saving ? "Đang lưu..." : "Lưu thay đổi"}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="tn-action tn-action--secondary"
                disabled={profileLoading || !!profileLoadError}
                onClick={() => {
                  setErrorMessage("");
                  setEditing(true);
                }}
              >
                Chỉnh sửa thông tin <ArrowRight size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        </form>
      </section>
    </>
  );
}

export default function Tenant({
  page = "overview",
  user,
  updateUser,
  navigate,
  notify,
  rooms = [],
  properties = [],
  contracts = [],
  invoices = [],
  invoiceHistory = [],
  requests = [],
  setRequests,
}) {
  const [readIds, setReadIds] = useState([]);
  useEffect(() => setReadIds([]), [user?.id]);
  const mockTenant = initialUsers.find(
    (item) =>
      item.role === "Người thuê" &&
      item.email?.toLocaleLowerCase("vi-VN") ===
        user?.email?.toLocaleLowerCase("vi-VN"),
  );
  const tenantName = mockTenant?.name || "";
  const displayName = (
    user?.fullName ||
    user?.name ||
    mockTenant?.name ||
    user?.userName ||
    ""
  ).trim();
  const [profile, setProfile] = useState(() => ({
    fullName: displayName,
    email: user?.email || "",
    phoneNumber: user?.phoneNumber || "",
    citizenId: user?.citizenId || "",
    dateOfBirth: user?.dateOfBirth
      ? String(user.dateOfBirth).split("T")[0]
      : "",
    address: user?.address || "",
  }));
  useEffect(
    () =>
      setProfile({
        fullName: displayName,
        email: user?.email || "",
        phoneNumber: user?.phoneNumber || "",
        citizenId: user?.citizenId || "",
        dateOfBirth: user?.dateOfBirth
          ? String(user.dateOfBirth).split("T")[0]
          : "",
        address: user?.address || "",
      }),
    [
      user?.id,
      user?.email,
      user?.phoneNumber,
      user?.citizenId,
      user?.dateOfBirth,
      user?.address,
      displayName,
    ],
  );
  const mine = (item) =>
    tenantName &&
    item?.tenant?.trim().toLocaleLowerCase("vi-VN") ===
      tenantName.toLocaleLowerCase("vi-VN");
  const myRooms = rooms.filter(
    (room) =>
      mine(room) ||
      (tenantName &&
        room.occupants?.some(
          (name) =>
            name.trim().toLocaleLowerCase("vi-VN") ===
            tenantName.toLocaleLowerCase("vi-VN"),
        )),
  );
  const room = myRooms[0];
  const property = properties.find((item) => item.id === room?.propertyId);
  const myInvoices = [...invoices, ...invoiceHistory]
    .filter(mine)
    .sort(
      (a, b) =>
        (dateOf(b.due)?.getTime() || 0) - (dateOf(a.due)?.getTime() || 0),
    );
  const myRequests = requests.filter(mine);
  const currentInvoice = myInvoices[0];
  const notices = useMemo(() => {
    const result = tenantMockNotices
      .filter(
        (notice) =>
          mockTenant &&
          notice.audienceEmail.toLowerCase() === mockTenant.email.toLowerCase(),
      )
      .map((notice) => ({
        ...notice,
        icon: Bell,
        meta: `${notice.category} · ${notice.date}`,
        label: notice.important ? "Quan trọng" : "Thông tin",
        tone: notice.important ? "warning" : "neutral",
      }));
    myInvoices
      .filter((invoice) => balanceOf(invoice) > 0)
      .forEach((invoice) =>
        result.push({
          id: invoice.id,
          icon: ReceiptText,
          title: `Hóa đơn kỳ ${invoice.month} còn phải thu`,
          description: `${money(balanceOf(invoice))} · hạn thanh toán ${invoice.due}.`,
          meta: `Phòng ${invoice.room} · ${invoice.id}`,
          label: invoiceStatus(invoice).label,
          tone: invoiceStatus(invoice).tone,
          target: "billing",
        }),
      );
    myRequests
      .filter((request) => request.status === "progress")
      .forEach((request) =>
        result.push({
          id: request.id,
          icon: Wrench,
          title: `Yêu cầu đang được xử lý: ${request.title}`,
          description: "Theo dõi tiến độ xử lý trong mục Yêu cầu.",
          meta: `${request.id} · ${request.date}`,
          label: "Đang xử lý",
          tone: "warning",
          target: "requests",
        }),
      );
    return result;
  }, [mockTenant, myInvoices, myRequests]);
  const unreadNotices = notices.filter(
    (notice) => !readIds.includes(notice.id),
  );
  const markRead = (id) =>
    setReadIds((current) =>
      current.includes(id) ? current : [...current, id],
    );

  if (page === "room")
    return (
      <div className="tn-page">
        <RoomPage room={room} property={property} navigate={navigate} />
      </div>
    );
  if (page === "billing")
    return (
      <div className="tn-page">
        <BillingPage invoices={myInvoices} notify={notify} />
      </div>
    );
  if (page === "contracts")
    return (
      <div className="tn-page">
        <ContractsPage notify={notify} />
      </div>
    );
  if (page === "requests")
    return (
      <div className="tn-page">
        <RequestsPage notify={notify} />
      </div>
    );
  if (page === "notices" || page === "notifications")
    return (
      <div className="tn-page">
        <NoticesPage notify={notify} />
      </div>
    );
  if (page === "profile")
    return (
      <div className="tn-page">
        <ProfilePage
          user={user}
          profile={profile}
          onSave={setProfile}
          updateUser={updateUser}
          notify={notify}
        />
      </div>
    );
  return (
    <div className="tn-page">
      <TenantOverview
        name={profile.fullName || displayName}
        navigate={navigate}
      />
    </div>
  );
}

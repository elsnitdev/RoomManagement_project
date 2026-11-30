import { useEffect, useRef, useState } from "react";
import { Bell, Check, CircleAlert, Save, X } from "lucide-react";
import { listProperties } from "../services/api/PropertyApi";
import { requestApi } from "../services/api/requestApi";
import {
  getRequestDisplayTitle,
  matchesRequestTitleFilter,
  REQUEST_TITLE_LABELS,
} from "../utils/requestTitles";
import { Badge, Empty, Heading, Icon } from "../ui";

const statusInfo = {
  Open: { label: "Chờ xử lý", badge: "rejected" },
  InProgress: { label: "Đang xử lý", badge: "pending" },
  Resolved: { label: "Đã giải quyết", badge: "approved" },
  Closed: { label: "Đã đóng", badge: "vacant" },
};

function formatDateTime(value) {
  if (!value) return "—";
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
}

function StatusConfirmationToast({ pending, busy, onCancel, onConfirm }) {
  const cancelRef = useRef(null);
  const open = Boolean(pending);

  useEffect(() => {
    if (open) cancelRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onEscape = (event) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [open, busy, onCancel]);

  if (!pending) return null;

  const fromLabel = statusInfo[pending.fromStatus]?.label || pending.fromStatus;
  const toLabel = statusInfo[pending.toStatus]?.label || pending.toStatus;

  return (
    <div
      className="confirm-toast"
      role="alertdialog"
      aria-labelledby="request-status-confirm-title"
      aria-describedby="request-status-confirm-desc"
      aria-modal="false"
    >
      <div className="confirm-toast__icon">
        <CircleAlert size={22} aria-hidden="true" />
      </div>
      <div className="confirm-toast__body">
        <h2 id="request-status-confirm-title">
          Xác nhận cập nhật trạng thái xử lý?
        </h2>
        <p id="request-status-confirm-desc">
          Chuyển yêu cầu <strong>{pending.requestTitle}</strong> từ{" "}
          <strong>{fromLabel}</strong> sang <strong>{toLabel}</strong>.
        </p>
        {pending.error && (
          <p className="confirm-toast__error" role="alert">
            {pending.error}
          </p>
        )}
        <div className="confirm-toast__actions">
          <button
            ref={cancelRef}
            type="button"
            className="confirm-toast__cancel"
            onClick={onCancel}
            disabled={busy}
          >
            <X size={16} aria-hidden="true" /> Hủy
          </button>
          <button
            type="button"
            className="confirm-toast__confirm"
            onClick={onConfirm}
            disabled={busy}
          >
            <Check size={16} aria-hidden="true" />{" "}
            {busy ? "Đang lưu..." : "Xác nhận lưu"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function LandlordRequestsPage({ notify, navigate }) {
  const [properties, setProperties] = useState([]);

  const [filterPropertyId, setFilterPropertyId] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterRead, setFilterRead] = useState("");
  const [titleFilter, setTitleFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [requests, setRequests] = useState([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [requestError, setRequestError] = useState("");
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [draftStatus, setDraftStatus] = useState("");
  const [confirmStatusChange, setConfirmStatusChange] = useState(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  useEffect(() => {
    listProperties({ page: 1, pageSize: 100, isActive: true })
      .then((res) => {
        setProperties(res?.data || []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingRequests(true);
    setRequestError("");
    requestApi
      .getLandlordRequests({
        propertyId: filterPropertyId || undefined,
        status: filterStatus || undefined,
        isRead: filterRead === "" ? undefined : filterRead === "true",
        search: searchQuery || undefined,
        page: 1,
        pageSize: 50,
        allPages: Boolean(titleFilter),
        signal: controller.signal,
      })
      .then((res) => {
        if (controller.signal.aborted) return;
        const items = res?.data || [];
        setRequests(items);
        if (selectedRequest) {
          const match = items.find((x) => x.id === selectedRequest.id);
          if (match) setSelectedRequest(match);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setRequestError(e.message || "Không thể tải danh sách yêu cầu.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingRequests(false);
        }
      });
    return () => controller.abort();
  }, [filterPropertyId, filterStatus, filterRead, searchQuery, titleFilter]);

  const visibleRequests = requests.filter((item) =>
    matchesRequestTitleFilter(item.title, titleFilter),
  );

  useEffect(() => {
    setDraftStatus(selectedRequest?.status || "");
    setConfirmStatusChange(null);
  }, [selectedRequest?.id, selectedRequest?.status]);

  const hasStatusChanged = Boolean(
    selectedRequest && draftStatus && draftStatus !== selectedRequest.status,
  );

  async function handleSelectRequest(item) {
    setSelectedRequest(item);
    setDraftStatus(item.status || "");
    setConfirmStatusChange(null);
    try {
      const detail = await requestApi.getLandlordRequestById(item.id);
      setSelectedRequest(detail);
      setRequests((current) =>
        current.map((r) => (r.id === detail.id ? detail : r)),
      );
    } catch (e) {
      notify?.(e.message || "Không thể tải chi tiết yêu cầu.");
    }
  }

  function handleRequestSaveStatus() {
    if (!selectedRequest || !hasStatusChanged || updatingStatus) return;
    setConfirmStatusChange({
      requestId: selectedRequest.id,
      requestTitle: getRequestDisplayTitle(selectedRequest.title),
      fromStatus: selectedRequest.status,
      toStatus: draftStatus,
      error: "",
    });
  }

  async function handleConfirmStatusUpdate() {
    if (!confirmStatusChange || updatingStatus) return;
    const { requestId, toStatus } = confirmStatusChange;
    setUpdatingStatus(true);
    setConfirmStatusChange((current) =>
      current ? { ...current, error: "" } : null,
    );
    try {
      const updated = await requestApi.updateLandlordRequestStatus(
        requestId,
        toStatus,
      );
      setSelectedRequest(updated);
      setDraftStatus(updated.status || toStatus);
      setRequests((current) =>
        current.map((r) => (r.id === updated.id ? updated : r)),
      );
      setConfirmStatusChange(null);
      notify?.(
        `Đã cập nhật trạng thái xử lý: ${statusInfo[toStatus]?.label || toStatus}.`,
      );
    } catch (e) {
      const message = e.message || "Không thể cập nhật trạng thái.";
      setConfirmStatusChange((current) =>
        current ? { ...current, error: message } : null,
      );
      notify?.(message);
    } finally {
      setUpdatingStatus(false);
    }
  }

  return (
    <>
      <Heading
        eyebrow="TIẾP NHẬN & XỬ LÝ"
        title="Yêu cầu từ người thuê"
        description="Theo dõi, phản hồi và cập nhật trạng thái xử lý các yêu cầu hỗ trợ gửi từ người thuê."
        action={
          navigate ? (
            <button
              type="button"
              className="button"
              onClick={() => navigate("landlord/notifications")}
            >
              <Bell size={16} aria-hidden="true" />
              <span>Trung tâm Thông báo</span>
            </button>
          ) : null
        }
      />

      <div
        style={{
          display: "grid",
          gridTemplateColumns: selectedRequest
            ? "minmax(0, 1.35fr) minmax(320px, 1fr)"
            : "1fr",
          gap: "18px",
          alignItems: "start",
        }}
      >
        <section className="content-card">
          <div
            className="card-toolbar card-toolbar--wrap"
            style={{ marginBottom: "16px" }}
          >
            <label className="filter-select">
              <Icon name="building" size={16} />
              <select
                value={filterPropertyId}
                onChange={(e) => setFilterPropertyId(e.target.value)}
              >
                <option value="">Tất cả khu trọ</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <Icon name="down" size={14} />
            </label>

            <label className="filter-select">
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option value="">Mọi trạng thái xử lý</option>
                <option value="Open">Chờ xử lý (Open)</option>
                <option value="InProgress">Đang xử lý (InProgress)</option>
                <option value="Resolved">Đã giải quyết (Resolved)</option>
                <option value="Closed">Đã đóng (Closed)</option>
              </select>
              <Icon name="down" size={14} />
            </label>

            <label className="filter-select">
              <select
                value={filterRead}
                onChange={(e) => setFilterRead(e.target.value)}
              >
                <option value="">Tất cả (Chưa đọc & Đã đọc)</option>
                <option value="false">Chưa xem</option>
                <option value="true">Đã xem</option>
              </select>
              <Icon name="down" size={14} />
            </label>

            <label className="filter-select">
              <select
                aria-label="Lọc theo loại yêu cầu"
                value={titleFilter}
                onChange={(e) => {
                  setTitleFilter(e.target.value);
                  setSelectedRequest(null);
                }}
              >
                <option value="">Tất cả loại yêu cầu</option>
                {Object.entries(REQUEST_TITLE_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>{label}</option>
                ))}
                <option value="other">Khác</option>
              </select>
              <Icon name="down" size={14} />
            </label>

            <div className="search-box">
              <Icon name="search" size={17} />
              <input
                placeholder="Tìm theo tiêu đề, tên, SĐT..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          {loadingRequests ? (
            <Empty
              title="Đang tải danh sách yêu cầu..."
              description="Vui lòng chờ trong giây lát."
            />
          ) : requestError ? (
            <Empty title="Không thể tải yêu cầu" description={requestError} />
          ) : visibleRequests.length ? (
            <div className="request-grid">
              {visibleRequests.map((item) => {
                const st = statusInfo[item.status] || {
                  label: item.status,
                  badge: "pending",
                };
                const isSelected = selectedRequest?.id === item.id;
                return (
                  <article
                    className="request-card"
                    key={item.id}
                    onClick={() => handleSelectRequest(item)}
                    style={{
                      cursor: "pointer",
                      border: isSelected ? "2px solid #2563eb" : undefined,
                      background: !item.isRead ? "#f8fbff" : undefined,
                    }}
                  >
                    <div className="request-top">
                      <span className="request-id">
                        {item.propertyName} · Phòng {item.roomName}
                      </span>
                      <div
                        style={{
                          display: "flex",
                          gap: "6px",
                          alignItems: "center",
                        }}
                      >
                        <Badge kind={item.isRead ? "vacant" : "rejected"}>
                          {item.isRead ? "Đã xem" : "Mới / Chưa xem"}
                        </Badge>
                        <Badge kind={st.badge}>{st.label}</Badge>
                      </div>
                    </div>
                    <h2>{getRequestDisplayTitle(item.title)}</h2>
                    <p style={{ margin: "6px 0", color: "#475569" }}>
                      Người gửi: <strong>{item.senderFullName}</strong>
                      {item.senderPhoneNumber
                        ? ` (${item.senderPhoneNumber})`
                        : ""}
                    </p>
                    <p
                      style={{
                        fontSize: "13px",
                        color: "#64748b",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                    >
                      {item.content}
                    </p>
                    <div className="request-bottom">
                      <span>Gửi lúc {formatDateTime(item.createdAt)}</span>
                      <button
                        type="button"
                        className="text-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectRequest(item);
                        }}
                      >
                        Xem & xử lý <Icon name="chevron" size={15} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <Empty
              title="Không có yêu cầu nào"
              description="Hiện chưa có yêu cầu nào từ người thuê khớp với bộ lọc."
            />
          )}
        </section>

        {selectedRequest && (
          <aside
            className="content-card"
            style={{ position: "sticky", top: "20px" }}
          >
            <div className="detail-header" style={{ marginBottom: "12px" }}>
              <div>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    color: "#2563eb",
                  }}
                >
                  CHI TIẾT YÊU CẦU
                </span>
                <h2 style={{ margin: "4px 0 0" }}>{getRequestDisplayTitle(selectedRequest.title)}</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Đóng chi tiết"
                onClick={() => setSelectedRequest(null)}
              >
                <Icon name="close" />
              </button>
            </div>

            <div
              style={{
                display: "flex",
                gap: "8px",
                flexWrap: "wrap",
                marginBottom: "14px",
              }}
            >
              <Badge kind={selectedRequest.isRead ? "approved" : "pending"}>
                {selectedRequest.isRead
                  ? `Đã xem lúc ${formatDateTime(selectedRequest.readAt)}`
                  : "Đang đánh dấu đã xem..."}
              </Badge>
              <Badge
                kind={statusInfo[selectedRequest.status]?.badge || "pending"}
              >
                {statusInfo[selectedRequest.status]?.label ||
                  selectedRequest.status}
              </Badge>
            </div>

            <div
              style={{
                display: "grid",
                gap: "8px",
                fontSize: "13px",
                padding: "12px",
                background: "#f8fafc",
                borderRadius: "8px",
                marginBottom: "14px",
              }}
            >
              <div>
                <strong>Khu trọ:</strong> {selectedRequest.propertyName}
              </div>
              <div>
                <strong>Phòng:</strong> {selectedRequest.roomName}
              </div>
              <div>
                <strong>Người gửi:</strong> {selectedRequest.senderFullName}{" "}
                {selectedRequest.senderPhoneNumber
                  ? `· ${selectedRequest.senderPhoneNumber}`
                  : ""}
              </div>
              <div>
                <strong>Thời gian gửi:</strong>{" "}
                {formatDateTime(selectedRequest.createdAt)}
              </div>
            </div>

            <div style={{ marginBottom: "18px" }}>
              <strong
                style={{
                  display: "block",
                  fontSize: "12px",
                  marginBottom: "6px",
                  color: "#475569",
                }}
              >
                NỘI DUNG CHI TIẾT
              </strong>
              <div
                style={{
                  padding: "14px",
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  whiteSpace: "pre-wrap",
                  fontSize: "13px",
                  lineHeight: 1.6,
                }}
              >
                {selectedRequest.content}
              </div>
            </div>

            <div>
              <strong
                style={{
                  display: "block",
                  fontSize: "12px",
                  marginBottom: "8px",
                  color: "#475569",
                }}
              >
                CẬP NHẬT TRẠNG THÁI XỬ LÝ
              </strong>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, 1fr)",
                  gap: "8px",
                }}
              >
                {["Open", "InProgress", "Resolved", "Closed"].map((stKey) => {
                  const isSelectedStatus = draftStatus === stKey;
                  const isCurrentSaved = selectedRequest.status === stKey;
                  return (
                    <button
                      key={stKey}
                      type="button"
                      disabled={updatingStatus}
                      aria-pressed={isSelectedStatus}
                      className={
                        isSelectedStatus ? "button button--primary" : "button"
                      }
                      style={{
                        padding: "8px 10px",
                        fontSize: "12px",
                        opacity: isSelectedStatus ? 1 : 0.9,
                        borderColor:
                          !isSelectedStatus && isCurrentSaved
                            ? "#93c5fd"
                            : undefined,
                      }}
                      onClick={() => {
                        setDraftStatus(stKey);
                        setConfirmStatusChange(null);
                      }}
                    >
                      {statusInfo[stKey]?.label || stKey}
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  marginTop: "12px",
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: "8px",
                }}
              >
                <button
                  type="button"
                  className="button button--primary full-width"
                  disabled={!hasStatusChanged || updatingStatus}
                  onClick={handleRequestSaveStatus}
                  style={{
                    minHeight: "40px",
                    fontSize: "13px",
                    opacity: !hasStatusChanged || updatingStatus ? 0.55 : 1,
                    cursor:
                      !hasStatusChanged || updatingStatus
                        ? "not-allowed"
                        : "pointer",
                  }}
                >
                  <Save size={15} aria-hidden="true" />
                  <span>{updatingStatus ? "Đang lưu..." : "Lưu"}</span>
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      <StatusConfirmationToast
        pending={confirmStatusChange}
        busy={updatingStatus}
        onCancel={() => setConfirmStatusChange(null)}
        onConfirm={handleConfirmStatusUpdate}
      />
    </>
  );
}

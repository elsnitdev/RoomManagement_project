import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  CheckCircle2,
  DoorClosed,
  DoorOpen,
  FilePlus2,
  FileText,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Users,
  Wrench,
  X,
  Ban,
} from "lucide-react";
import { listProperties, listRoomRows, listRooms } from "../services/api";
import "./RoomDirectoryPage.css";

const PAGE_SIZE = 12;

const money = (value) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);

const STATUS_META = {
  Available: {
    label: "Phòng trống",
    short: "Còn trống",
    tone: "available",
    icon: DoorOpen,
  },
  Occupied: {
    label: "Đã được thuê",
    short: "Đã thuê",
    tone: "occupied",
    icon: CheckCircle2,
  },
  Maintenance: {
    label: "Đang bảo trì",
    short: "Bảo trì",
    tone: "maintenance",
    icon: Wrench,
  },
  Inactive: {
    label: "Ngừng sử dụng",
    short: "Ngừng dùng",
    tone: "inactive",
    icon: Ban,
  },
};

function floorLabel(floor) {
  if (floor === null || floor === undefined || floor === "") return "Chưa gán tầng";
  const num = Number(floor);
  if (num === 0) return "Tầng trệt";
  return `Tầng ${num}`;
}

async function fetchAllProperties(signal) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const res = await listProperties({ page, pageSize: 100 }, { signal });
    const batch = res?.data || [];
    items.push(...batch);
    const totalPages = res?.meta?.totalPages;
    if (
      (totalPages ? page >= totalPages : batch.length < 100) ||
      batch.length === 0
    ) {
      return items;
    }
  }
}

async function fetchAllPropertyRooms(propertyId, signal) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const res = await listRooms(propertyId, { page, pageSize: 100 }, { signal });
    const batch = res?.data || [];
    items.push(...batch);
    const totalPages = res?.meta?.totalPages;
    if (
      (totalPages ? page >= totalPages : batch.length < 100) ||
      batch.length === 0
    ) {
      return items;
    }
  }
}

export default function RoomDirectoryPage({ navigate }) {
  const [properties, setProperties] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  const [propertyFilter, setPropertyFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [rowFilter, setRowFilter] = useState("all");
  const [floorFilter, setFloorFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState("table");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchAllProperties(controller.signal)
      .then(async (propsList) => {
        if (controller.signal.aborted) return;
        setProperties(propsList);

        const roomBatches = await Promise.all(
          propsList.map(async (prop) => {
            const [propRooms, propRows] = await Promise.all([
              fetchAllPropertyRooms(prop.id, controller.signal),
              listRoomRows(prop.id).catch(() => []),
            ]);
            const rowList = Array.isArray(propRows)
              ? propRows
              : propRows?.data || [];
            const rowMap = new Map(rowList.map((r) => [r.id, r]));
            return {
              rows: rowList.map((r) => ({
                ...r,
                propertyId: prop.id,
                propertyName: prop.name,
              })),
              rooms: propRooms.map((rm) => {
                const matchedRow = rm.rowId ? rowMap.get(rm.rowId) : null;
                return {
                  ...rm,
                  propertyId: prop.id,
                  propertyName: prop.name,
                  propertyIsActive: prop.isActive,
                  rowName:
                    matchedRow?.name ||
                    matchedRow?.code ||
                    rm.rowName ||
                    "",
                  rowCode: matchedRow?.code || "",
                };
              }),
            };
          }),
        );
        if (controller.signal.aborted) return;
        setRooms(roomBatches.flatMap((b) => b.rooms));
        setRows(roomBatches.flatMap((b) => b.rows));
      })
      .catch((cause) => {
        if (!controller.signal.aborted && cause?.name !== "AbortError") {
          setError(cause?.message || "Không thể tải danh sách phòng.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    setRowFilter("all");
    setFloorFilter("all");
    setPage(1);
  }, [propertyFilter]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, rowFilter, floorFilter, search]);

  const roomsInProperty = useMemo(
    () =>
      propertyFilter === "all"
        ? rooms
        : rooms.filter((r) => r.propertyId === propertyFilter),
    [rooms, propertyFilter],
  );

  const availableRows = useMemo(() => {
    const filtered =
      propertyFilter === "all"
        ? rows
        : rows.filter((r) => r.propertyId === propertyFilter);
    return [...filtered].sort((a, b) =>
      `${a.propertyName} ${a.code || a.name}`.localeCompare(
        `${b.propertyName} ${b.code || b.name}`,
        "vi",
      ),
    );
  }, [rows, propertyFilter]);

  const availableFloors = useMemo(() => {
    const set = new Set();
    let hasUnassigned = false;
    for (const room of roomsInProperty) {
      if (room.floor === null || room.floor === undefined || room.floor === "") {
        hasUnassigned = true;
      } else {
        set.add(Number(room.floor));
      }
    }
    const sorted = [...set].sort((a, b) => a - b);
    return { sorted, hasUnassigned };
  }, [roomsInProperty]);

  const stats = useMemo(() => {
    const counts = {
      all: roomsInProperty.length,
      Available: 0,
      Occupied: 0,
      Maintenance: 0,
      Inactive: 0,
    };
    for (const room of roomsInProperty) {
      if (counts[room.status] !== undefined) {
        counts[room.status] += 1;
      }
    }
    return counts;
  }, [roomsInProperty]);

  const filteredRooms = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase("vi-VN");
    return roomsInProperty.filter((room) => {
      if (statusFilter !== "all" && room.status !== statusFilter) return false;
      if (rowFilter === "__none__" && room.rowId) return false;
      if (rowFilter !== "all" && rowFilter !== "__none__" && room.rowId !== rowFilter)
        return false;
      if (
        floorFilter === "__none__" &&
        room.floor !== null &&
        room.floor !== undefined &&
        room.floor !== ""
      )
        return false;
      if (
        floorFilter !== "all" &&
        floorFilter !== "__none__" &&
        String(room.floor) !== String(floorFilter)
      )
        return false;
      if (!keyword) return true;
      const occupantNames = (room.occupants || [])
        .map((p) => p.fullName)
        .join(" ");
      const haystack = [
        room.roomNumber,
        room.roomName,
        room.propertyName,
        room.rowName,
        room.rowCode,
        floorLabel(room.floor),
        STATUS_META[room.status]?.label || room.status,
        occupantNames,
      ]
        .join(" ")
        .toLocaleLowerCase("vi-VN");
      return haystack.includes(keyword);
    });
  }, [roomsInProperty, statusFilter, rowFilter, floorFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRooms.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRooms = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRooms.slice(start, start + PAGE_SIZE);
  }, [filteredRooms, safePage]);

  const hasActiveFilters =
    propertyFilter !== "all" ||
    statusFilter !== "all" ||
    rowFilter !== "all" ||
    floorFilter !== "all" ||
    Boolean(search.trim());

  const activeProperty = properties.find((p) => p.id === propertyFilter) || null;

  const roomCountByProperty = useMemo(() => {
    const map = new Map();
    for (const rm of rooms) {
      map.set(rm.propertyId, (map.get(rm.propertyId) || 0) + 1);
    }
    return map;
  }, [rooms]);

  function resetFilters() {
    setPropertyFilter("all");
    setStatusFilter("all");
    setRowFilter("all");
    setFloorFilter("all");
    setSearch("");
    setPage(1);
  }

  return (
    <div className="rd-page">
      <header className="rd-header">
        <div>
          <span className="rd-eyebrow">QUẢN LÝ PHÒNG TRỌ</span>
          <h1>Danh sách phòng</h1>
          <p>
            Theo dõi toàn bộ phòng theo khu trọ, lọc nhanh theo trạng thái, dãy,
            tầng và thao tác trực tiếp.
          </p>
        </div>
        <div className="rd-header-actions">
          <button
            type="button"
            className="rd-btn rd-btn--secondary"
            disabled={loading}
            onClick={() => setRevision((v) => v + 1)}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Làm mới
          </button>
          {activeProperty ? (
            <button
              type="button"
              className="rd-btn rd-btn--primary"
              disabled={!activeProperty.isActive}
              onClick={() =>
                navigate(`landlord/properties/${activeProperty.id}/rooms/new`)
              }
            >
              <Plus size={15} aria-hidden="true" />
              Tạo phòng mới
            </button>
          ) : (
            properties.length === 1 && (
              <button
                type="button"
                className="rd-btn rd-btn--primary"
                disabled={!properties[0].isActive}
                onClick={() =>
                  navigate(`landlord/properties/${properties[0].id}/rooms/new`)
                }
              >
                <Plus size={15} aria-hidden="true" />
                Tạo phòng mới
              </button>
            )
          )}
        </div>
      </header>

      {!loading && !error && properties.length > 0 && (
        <section
          className="rd-property-switcher"
          aria-label="Chuyển đổi khu trọ đang quản lý"
        >
          <div className="rd-property-tabs" role="tablist">
            {properties.length > 1 && (
              <button
                type="button"
                role="tab"
                aria-selected={propertyFilter === "all"}
                className={`rd-property-tab ${propertyFilter === "all" ? "is-active" : ""}`}
                onClick={() => setPropertyFilter("all")}
              >
                <Building2 size={14} aria-hidden="true" />
                <span>Tất cả khu trọ</span>
                <em>{rooms.length}</em>
              </button>
            )}
            {properties.map((prop) => (
              <button
                key={prop.id}
                type="button"
                role="tab"
                aria-selected={propertyFilter === prop.id}
                className={`rd-property-tab ${propertyFilter === prop.id ? "is-active" : ""}`}
                onClick={() => setPropertyFilter(prop.id)}
              >
                <Building2 size={14} aria-hidden="true" />
                <span>{prop.name}</span>
                <em>{roomCountByProperty.get(prop.id) || 0}</em>
              </button>
            ))}
          </div>
          {activeProperty && (
            <button
              type="button"
              className="rd-btn rd-btn--ghost rd-btn--sm"
              onClick={() => navigate(`landlord/properties/${activeProperty.id}`)}
            >
              Xem chi tiết khu trọ
            </button>
          )}
        </section>
      )}

      {!loading && !error && (
        <section className="rd-kpis" aria-label="Thống kê trạng thái phòng">
          <button
            type="button"
            className={`rd-kpi ${statusFilter === "all" ? "is-active" : ""}`}
            onClick={() => setStatusFilter("all")}
          >
            <span className="rd-kpi__icon rd-kpi__icon--all" aria-hidden="true">
              <Building2 size={18} />
            </span>
            <div>
              <small>Tổng số phòng</small>
              <strong>{stats.all}</strong>
            </div>
          </button>

          <button
            type="button"
            className={`rd-kpi ${statusFilter === "Available" ? "is-active" : ""}`}
            onClick={() =>
              setStatusFilter((cur) => (cur === "Available" ? "all" : "Available"))
            }
          >
            <span className="rd-kpi__icon rd-kpi__icon--available" aria-hidden="true">
              <DoorOpen size={18} />
            </span>
            <div>
              <small>Phòng trống</small>
              <strong>{stats.Available}</strong>
            </div>
          </button>

          <button
            type="button"
            className={`rd-kpi ${statusFilter === "Occupied" ? "is-active" : ""}`}
            onClick={() =>
              setStatusFilter((cur) => (cur === "Occupied" ? "all" : "Occupied"))
            }
          >
            <span className="rd-kpi__icon rd-kpi__icon--occupied" aria-hidden="true">
              <CheckCircle2 size={18} />
            </span>
            <div>
              <small>Đã được thuê</small>
              <strong>{stats.Occupied}</strong>
            </div>
          </button>

          <button
            type="button"
            className={`rd-kpi ${statusFilter === "Maintenance" ? "is-active" : ""}`}
            onClick={() =>
              setStatusFilter((cur) =>
                cur === "Maintenance" ? "all" : "Maintenance",
              )
            }
          >
            <span className="rd-kpi__icon rd-kpi__icon--maintenance" aria-hidden="true">
              <Wrench size={18} />
            </span>
            <div>
              <small>Đang bảo trì</small>
              <strong>{stats.Maintenance}</strong>
            </div>
          </button>

          <button
            type="button"
            className={`rd-kpi ${statusFilter === "Inactive" ? "is-active" : ""}`}
            onClick={() =>
              setStatusFilter((cur) => (cur === "Inactive" ? "all" : "Inactive"))
            }
          >
            <span className="rd-kpi__icon rd-kpi__icon--inactive" aria-hidden="true">
              <Ban size={18} />
            </span>
            <div>
              <small>Ngừng sử dụng</small>
              <strong>{stats.Inactive}</strong>
            </div>
          </button>
        </section>
      )}

      <section className="rd-card" aria-label="Bộ lọc và danh sách phòng">
        <div className="rd-toolbar">
          <div className="rd-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm số phòng, tên phòng, người ở, khu trọ…"
              aria-label="Tìm kiếm phòng"
            />
            {search && (
              <button
                type="button"
                className="rd-search-clear"
                aria-label="Xóa từ khóa"
                onClick={() => setSearch("")}
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="rd-filters">
            {properties.length > 1 && (
              <label className="rd-select">
                <span>Khu trọ</span>
                <select
                  value={propertyFilter}
                  onChange={(e) => setPropertyFilter(e.target.value)}
                >
                  <option value="all">Tất cả khu trọ ({properties.length})</option>
                  {properties.map((prop) => (
                    <option key={prop.id} value={prop.id}>
                      {prop.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="rd-select">
              <span>Trạng thái</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="Available">Phòng trống ({stats.Available})</option>
                <option value="Occupied">Đã được thuê ({stats.Occupied})</option>
                <option value="Maintenance">
                  Đang bảo trì ({stats.Maintenance})
                </option>
                <option value="Inactive">Ngừng sử dụng ({stats.Inactive})</option>
              </select>
            </label>

            <label className="rd-select">
              <span>Dãy</span>
              <select
                value={rowFilter}
                onChange={(e) => setRowFilter(e.target.value)}
              >
                <option value="all">Tất cả dãy</option>
                {availableRows.map((row) => (
                  <option key={row.id} value={row.id}>
                    {propertyFilter === "all" && properties.length > 1
                      ? `${row.propertyName} · Dãy ${row.code || row.name}`
                      : `Dãy ${row.code || row.name}`}
                  </option>
                ))}
                <option value="__none__">Chưa gán dãy</option>
              </select>
            </label>

            <label className="rd-select">
              <span>Tầng</span>
              <select
                value={floorFilter}
                onChange={(e) => setFloorFilter(e.target.value)}
              >
                <option value="all">Tất cả tầng</option>
                {availableFloors.sorted.map((fl) => (
                  <option key={fl} value={String(fl)}>
                    {floorLabel(fl)}
                  </option>
                ))}
                {availableFloors.hasUnassigned && (
                  <option value="__none__">Chưa gán tầng</option>
                )}
              </select>
            </label>
          </div>
        </div>

        <div className="rd-subbar">
          <p className="rd-count">
            Hiển thị <strong>{filteredRooms.length}</strong> /{" "}
            <strong>{roomsInProperty.length}</strong> phòng
          </p>
          <div className="rd-subbar-actions">
            {hasActiveFilters && (
              <button
                type="button"
                className="rd-btn rd-btn--ghost rd-btn--sm"
                onClick={resetFilters}
              >
                <RotateCcw size={13} aria-hidden="true" />
                Đặt lại bộ lọc
              </button>
            )}
            <div className="rd-view-toggle" role="group" aria-label="Chế độ hiển thị">
              <button
                type="button"
                className={viewMode === "table" ? "is-active" : ""}
                onClick={() => setViewMode("table")}
                aria-pressed={viewMode === "table"}
                title="Hiển thị dạng bảng"
              >
                <List size={15} aria-hidden="true" />
                Danh sách
              </button>
              <button
                type="button"
                className={viewMode === "grid" ? "is-active" : ""}
                onClick={() => setViewMode("grid")}
                aria-pressed={viewMode === "grid"}
                title="Hiển thị dạng lưới thẻ"
              >
                <LayoutGrid size={15} aria-hidden="true" />
                Lưới
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="rd-state" role="status">
            <DoorClosed size={28} aria-hidden="true" />
            <strong>Đang tải danh sách phòng…</strong>
          </div>
        ) : error ? (
          <div className="rd-state" role="alert">
            <strong>Không thể tải danh sách phòng</strong>
            <p>{error}</p>
            <button
              type="button"
              className="rd-btn rd-btn--secondary"
              onClick={() => setRevision((v) => v + 1)}
            >
              Thử lại
            </button>
          </div>
        ) : pagedRooms.length === 0 ? (
          <div className="rd-state">
            <DoorOpen size={28} aria-hidden="true" />
            <strong>
              {rooms.length === 0
                ? "Chưa có phòng nào"
                : "Không tìm thấy phòng phù hợp"}
            </strong>
            <p>
              {rooms.length === 0
                ? "Hãy vào mục Khu trọ để tạo phòng mới cho khu trọ của bạn."
                : "Thử thay đổi bộ lọc trạng thái, dãy, tầng hoặc từ khóa tìm kiếm."}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                className="rd-btn rd-btn--secondary"
                onClick={resetFilters}
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        ) : viewMode === "table" ? (
          <div className="rd-table-wrap">
            <table className="rd-table">
              <thead>
                <tr>
                  <th>Phòng</th>
                  <th>Khu trọ · Dãy · Tầng</th>
                  <th>Giá thuê / tháng</th>
                  <th>Sức chứa &amp; Người ở</th>
                  <th>Trạng thái</th>
                  <th style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {pagedRooms.map((room) => {
                  const meta = STATUS_META[room.status] || {
                    label: room.status,
                    tone: "inactive",
                  };
                  const occupants = room.occupants || [];
                  return (
                    <tr
                      key={room.id}
                      className="rd-row"
                      onClick={() =>
                        navigate(
                          `landlord/properties/${room.propertyId}/rooms/${room.id}`,
                        )
                      }
                    >
                      <td>
                        <strong>Phòng {room.roomNumber}</strong>
                        <small>{room.roomName || "Chưa đặt tên phòng"}</small>
                      </td>
                      <td>
                        <span>{room.propertyName}</span>
                        <small>
                          {room.rowName ? `Dãy ${room.rowName}` : "Chưa gán dãy"} ·{" "}
                          {floorLabel(room.floor)}
                          {room.area != null ? ` · ${room.area} m²` : ""}
                        </small>
                      </td>
                      <td>
                        <strong>{money(room.basePrice)}</strong>
                      </td>
                      <td>
                        <div className="rd-occupants">
                          <span className="rd-occupants__cap">
                            <Users size={13} aria-hidden="true" />
                            {occupants.length}/{room.maxOccupants} người
                          </span>
                          {occupants.length > 0 && (
                            <small>
                              {occupants.map((p) => p.fullName).join(", ")}
                            </small>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className={`rd-badge rd-badge--${meta.tone}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td
                        style={{ textAlign: "right" }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="rd-row-actions">
                          {room.status === "Available" && (
                            <button
                              type="button"
                              className="rd-action-link rd-action-link--primary"
                              onClick={() =>
                                navigate(
                                  `landlord/contracts/new/${room.propertyId}/${room.id}`,
                                )
                              }
                            >
                              <FilePlus2 size={13} aria-hidden="true" />
                              Tạo HĐ
                            </button>
                          )}
                          {room.contractId && (
                            <button
                              type="button"
                              className="rd-action-link"
                              onClick={() =>
                                navigate(
                                  `landlord/contracts/${room.propertyId}/${room.contractId}`,
                                )
                              }
                            >
                              <FileText size={13} aria-hidden="true" />
                              Hợp đồng
                            </button>
                          )}
                          <button
                            type="button"
                            className="rd-action-link"
                            onClick={() =>
                              navigate(
                                `landlord/properties/${room.propertyId}/rooms/${room.id}`,
                              )
                            }
                          >
                            Chi tiết
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rd-grid">
            {pagedRooms.map((room) => {
              const meta = STATUS_META[room.status] || {
                label: room.status,
                tone: "inactive",
              };
              const occupants = room.occupants || [];
              return (
                <article
                  key={room.id}
                  className={`rd-room-card rd-room-card--${meta.tone}`}
                  onClick={() =>
                    navigate(
                      `landlord/properties/${room.propertyId}/rooms/${room.id}`,
                    )
                  }
                >
                  <div className="rd-room-card__top">
                    <div>
                      <strong>Phòng {room.roomNumber}</strong>
                      <small>{room.roomName || room.propertyName}</small>
                    </div>
                    <span className={`rd-badge rd-badge--${meta.tone}`}>
                      {meta.label}
                    </span>
                  </div>
                  <div className="rd-room-card__meta">
                    <span>{room.propertyName}</span>
                    <span>
                      {room.rowName ? `Dãy ${room.rowName}` : "Chưa gán dãy"} ·{" "}
                      {floorLabel(room.floor)}
                      {room.area != null ? ` · ${room.area} m²` : ""}
                    </span>
                  </div>
                  <div className="rd-room-card__price">
                    <strong>{money(room.basePrice)}</strong>
                    <span>
                      <Users size={13} aria-hidden="true" /> {occupants.length}/
                      {room.maxOccupants}
                    </span>
                  </div>
                  {occupants.length > 0 && (
                    <p className="rd-room-card__tenants">
                      Đang ở: {occupants.map((p) => p.fullName).join(", ")}
                    </p>
                  )}
                  <div
                    className="rd-room-card__actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {room.status === "Available" && (
                      <button
                        type="button"
                        className="rd-action-link rd-action-link--primary"
                        onClick={() =>
                          navigate(
                            `landlord/contracts/new/${room.propertyId}/${room.id}`,
                          )
                        }
                      >
                        Tạo hợp đồng
                      </button>
                    )}
                    {room.contractId && (
                      <button
                        type="button"
                        className="rd-action-link"
                        onClick={() =>
                          navigate(
                            `landlord/contracts/${room.propertyId}/${room.contractId}`,
                          )
                        }
                      >
                        Xem hợp đồng
                      </button>
                    )}
                    <button
                      type="button"
                      className="rd-action-link"
                      onClick={() =>
                        navigate(
                          `landlord/properties/${room.propertyId}/rooms/${room.id}`,
                        )
                      }
                    >
                      Chi tiết
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div className="rd-pagination">
            <button
              type="button"
              className="rd-btn rd-btn--secondary rd-btn--sm"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Trang trước
            </button>
            <span>
              Trang {safePage} / {totalPages}
            </span>
            <button
              type="button"
              className="rd-btn rd-btn--secondary rd-btn--sm"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Trang sau
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

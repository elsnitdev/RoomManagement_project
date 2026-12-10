import { useMemo, useState } from "react";
import { Button, Empty, Heading, Icon, Stat } from "./ui";
import { useApiQuery } from "./hooks/useApiQuery";
import {
  createUser as createAdminUser,
  deleteUser as deleteAdminUser,
  getAdminOverview,
  listUsers as listAdminUsers,
  lockUser as lockAdminUser,
  unlockUser as unlockAdminUser,
  updateUser as updateAdminUser,
} from "./services/api/adminUserApi";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  DoorOpen,
  Edit3,
  Home,
  Lock,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import "./styles/admin-users.css";

const todayLabel = new Intl.DateTimeFormat("vi-VN", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
})
  .format(new Date())
  .toLocaleUpperCase("vi-VN");

const initials = (name) =>
  name
    .split(" ")
    .slice(-2)
    .map((word) => word[0])
    .join("");
export default function Admin({ page, reviewSummary, navigate, notify }) {
  const [showCreate, setShowCreate] = useState(false);
  const [draft, setDraft] = useState({
    userName: "",
    email: "",
    password: "",
    role: "Landlord",
  });
  const [userRoleFilter, setUserRoleFilter] = useState("");
  const [userActiveFilter, setUserActiveFilter] = useState("");
  const [lockTargetUser, setLockTargetUser] = useState(null);
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(10);
  const [userKeyword, setUserKeyword] = useState("");
  const [userBusy, setUserBusy] = useState(false);
  const [userFormError, setUserFormError] = useState("");
  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({
    fullName: "",
    phoneNumber: "",
    email: "",
    citizenId: "",
    dateOfBirth: "",
    address: "",
  });
  const [editError, setEditError] = useState("");
  const [editBusy, setEditBusy] = useState(false);

  const {
    data: overviewRes,
    error: overviewError,
    isLoading: overviewLoading,
    reload: reloadOverview,
  } = useApiQuery("admin:overview", () => getAdminOverview(), {
    enabled: page !== "users",
    ttlMs: 0,
  });
  const overview = overviewRes?.data || null;

  const activeParam =
    userActiveFilter === "active"
      ? true
      : userActiveFilter === "locked"
        ? false
        : null;
  const {
    data: adminUsersRes,
    error: adminUsersError,
    isLoading: adminUsersLoading,
    reload: reloadAdminUsers,
  } = useApiQuery(
    `admin:users:${userRoleFilter}:${userActiveFilter}:${userKeyword.trim()}:${userPage}:${userPageSize}`,
    () =>
      listAdminUsers({
        role: userRoleFilter,
        keyword: userKeyword.trim(),
        isActive: activeParam,
        page: userPage,
        pageSize: userPageSize,
      }),
    { enabled: page === "users" },
  );
  const apiUsers = useMemo(() => {
    if (!Array.isArray(adminUsersRes?.data)) return [];
    return adminUsersRes.data.filter((u) => u.role !== "Admin");
  }, [adminUsersRes]);
  const adminUsersMeta = adminUsersRes?.meta;
  const filteredUsers = useMemo(() => {
    return apiUsers.filter((u) => {
      if (userActiveFilter === "active" && !u.isActive) return false;
      if (userActiveFilter === "locked" && u.isActive) return false;
      return true;
    });
  }, [apiUsers, userActiveFilter]);
  const hasActiveFilters = Boolean(
    userRoleFilter || userActiveFilter || userKeyword.trim(),
  );
  function resetUserFilters() {
    setUserRoleFilter("");
    setUserActiveFilter("");
    setUserKeyword("");
    setUserPage(1);
  }
  async function addUser(event) {
    event.preventDefault();
    setUserFormError("");
    setUserBusy(true);
    try {
      await createAdminUser({
        userName: draft.userName.trim(),
        email: draft.email.trim(),
        password: draft.password,
        role: draft.role,
      });
      setDraft({ userName: "", email: "", password: "", role: "Landlord" });
      setShowCreate(false);
      reloadAdminUsers();
      notify("Đã tạo tài khoản người dùng mới thành công.");
    } catch (err) {
      setUserFormError(err.message || "Không thể tạo tài khoản.");
    } finally {
      setUserBusy(false);
    }
  }

  function openEditUser(u) {
    setEditingUser(u);
    setEditError("");
    setEditForm({
      fullName: u.fullName || "",
      phoneNumber: u.phoneNumber || "",
      email: u.email || "",
      citizenId: u.citizenId || "",
      dateOfBirth: u.dateOfBirth ? String(u.dateOfBirth).split("T")[0] : "",
      address: u.address || "",
    });
  }

  function closeEditUser() {
    setEditingUser(null);
    setEditError("");
    setEditBusy(false);
  }

  async function handleSaveEditUser(e) {
    e.preventDefault();
    if (!editingUser) return;
    setEditError("");
    setEditBusy(true);
    try {
      await updateAdminUser(editingUser.id, {
        fullName: editForm.fullName.trim(),
        phoneNumber: editForm.phoneNumber.trim() || null,
        email: editForm.email.trim() || null,
        citizenId: editForm.citizenId.trim() || null,
        dateOfBirth: editForm.dateOfBirth ? editForm.dateOfBirth : null,
        address: editForm.address.trim() || null,
      });
      notify(`Đã cập nhật thông tin tài khoản ${editingUser.userName}.`);
      closeEditUser();
      reloadAdminUsers();
    } catch (err) {
      setEditError(err.message || "Không thể cập nhật thông tin người dùng.");
    } finally {
      setEditBusy(false);
    }
  }

  const stats = useMemo(() => {
    return {
      total: apiUsers.length,
      landlords: apiUsers.filter((u) => u.role === "Landlord").length,
      tenants: apiUsers.filter((u) => u.role === "Tenant").length,
      managers: apiUsers.filter((u) => u.role === "Manager").length,
    };
  }, [apiUsers]);

  const formatDate = (isoString) => {
    if (!isoString) return "—";
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
    } catch {
      return isoString;
    }
  };

  function openLockConfirm(u) {
    setLockTargetUser(u);
  }

  function closeLockConfirm() {
    if (!userBusy) setLockTargetUser(null);
  }

  async function confirmToggleUserLock() {
    if (!lockTargetUser) return;
    const u = lockTargetUser;
    setUserBusy(true);
    try {
      if (u.isActive) {
        await lockAdminUser(u.id);
        notify(`Đã khóa tài khoản ${u.userName}.`);
      } else {
        await unlockAdminUser(u.id);
        notify(`Đã mở khóa tài khoản ${u.userName}.`);
      }
      setLockTargetUser(null);
      reloadAdminUsers();
    } catch (err) {
      notify(err.message || "Không thể cập nhật trạng thái tài khoản.");
    } finally {
      setUserBusy(false);
    }
  }

  async function handleDeleteUser(u) {
    if (
      !window.confirm(
        `Xóa / vô hiệu hóa tài khoản "${u.fullName || u.userName}"? Hệ thống sẽ giữ lại toàn bộ lịch sử hợp đồng và chứng từ.`,
      )
    ) {
      return;
    }
    setUserBusy(true);
    try {
      await deleteAdminUser(u.id);
      reloadAdminUsers();
      notify(`Đã xử lý xóa tài khoản ${u.userName}.`);
    } catch (err) {
      notify(err.message || "Không thể xóa tài khoản.");
    } finally {
      setUserBusy(false);
    }
  }
  if (page === "users")
    return (
      <div className="admin-users-page">
        <Heading
          eyebrow="QUẢN TRỊ HỆ THỐNG"
          title="Tài khoản người dùng"
          description="Quản trị toàn diện vòng đời tài khoản (Chủ trọ, Người thuê, Quản lý), phân quyền, chỉnh sửa thông tin cá nhân và kiểm soát trạng thái hoạt động an toàn."
          action={
            <Button
              icon="plus"
              onClick={() => {
                setUserFormError("");
                setShowCreate(true);
              }}
            >
              Tạo tài khoản
            </Button>
          }
        />

        {/* 1. KPI Summary Stat Cards */}
        <section
          className="admin-stats-grid"
          aria-label="Thống kê tài khoản theo vai trò"
        >
          <div
            role="button"
            tabIndex={0}
            className={`admin-stat-card ${userRoleFilter === "" ? "is-active" : ""}`}
            onClick={() => {
              setUserRoleFilter("");
              setUserPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                setUserRoleFilter("");
                setUserPage(1);
              }
            }}
          >
            <div className="admin-stat-card__top">
              <span className="admin-stat-card__label">Tài khoản</span>
              <div className="admin-stat-icon admin-stat-icon--total">
                <Users size={19} />
              </div>
            </div>
            {/* <div className="admin-stat-card__value">{stats.total}</div> */}
            <div className="admin-stat-card__footer">
              Toàn bộ người dùng trong danh sách
            </div>
          </div>

          <div
            role="button"
            tabIndex={0}
            className={`admin-stat-card ${userRoleFilter === "Tenant" ? "is-active" : ""}`}
            onClick={() => {
              setUserRoleFilter(userRoleFilter === "Tenant" ? "" : "Tenant");
              setUserPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                setUserRoleFilter(userRoleFilter === "Tenant" ? "" : "Tenant");
                setUserPage(1);
              }
            }}
          >
            <div className="admin-stat-card__top">
              <span className="admin-stat-card__label">Người thuê</span>
              <div className="admin-stat-icon admin-stat-icon--tenant">
                <UserCheck size={19} />
              </div>
            </div>
            {/* <div className="admin-stat-card__value">{stats.tenants}</div> */}
            <div className="admin-stat-card__footer">
              Khách thuê phòng & cư trú
            </div>
          </div>

          <div
            role="button"
            tabIndex={0}
            className={`admin-stat-card ${userRoleFilter === "Landlord" ? "is-active" : ""}`}
            onClick={() => {
              setUserRoleFilter(
                userRoleFilter === "Landlord" ? "" : "Landlord",
              );
              setUserPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                setUserRoleFilter(
                  userRoleFilter === "Landlord" ? "" : "Landlord",
                );
                setUserPage(1);
              }
            }}
          >
            <div className="admin-stat-card__top">
              <span className="admin-stat-card__label">Chủ trọ</span>
              <div className="admin-stat-icon admin-stat-icon--landlord">
                <Home size={19} />
              </div>
            </div>
            {/* <div className="admin-stat-card__value">{stats.landlords}</div> */}
            <div className="admin-stat-card__footer">
              Quản lý khu trọ & phòng cho thuê
            </div>
          </div>

          <div
            role="button"
            tabIndex={0}
            className={`admin-stat-card ${userRoleFilter === "Manager" ? "is-active" : ""}`}
            onClick={() => {
              setUserRoleFilter(userRoleFilter === "Manager" ? "" : "Manager");
              setUserPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                setUserRoleFilter(
                  userRoleFilter === "Manager" ? "" : "Manager",
                );
                setUserPage(1);
              }
            }}
          >
            <div className="admin-stat-card__top">
              <span className="admin-stat-card__label">Quản lý</span>
              <div className="admin-stat-icon admin-stat-icon--manager">
                <Shield size={19} />
              </div>
            </div>
            {/* <div className="admin-stat-card__value">{stats.managers}</div> */}
            <div className="admin-stat-card__footer">
              Nhân viên hỗ trợ vận hành
            </div>
          </div>
        </section>

        {/* 2. Modern Filter Toolbar */}
        <section className="admin-toolbar-card">
          <div className="admin-toolbar">
            <div
              className="admin-role-pills"
              role="group"
              aria-label="Lọc theo vai trò người dùng"
            >
              {[
                { val: "", label: "Tất cả", count: stats.total },
                { val: "Tenant", label: "Người thuê", count: stats.tenants },
                { val: "Landlord", label: "Chủ trọ", count: stats.landlords },
                { val: "Manager", label: "Quản lý", count: stats.managers },
              ].map(({ val, label, count }) => (
                <button
                  key={val || "all"}
                  type="button"
                  className={`admin-role-pill ${userRoleFilter === val ? "is-active" : ""}`}
                  onClick={() => {
                    setUserRoleFilter(val);
                    setUserPage(1);
                  }}
                >
                  <span>{label}</span>
                  <span className="admin-pill-badge">{count}</span>
                </button>
              ))}
            </div>

            <div className="admin-toolbar__controls">
              <div className="admin-search-wrap">
                <Search className="admin-search-icon" size={16} />
                <input
                  className="admin-search-input"
                  aria-label="Tìm tài khoản người dùng"
                  placeholder="Tìm tên, username, email, CCCD, SĐT..."
                  value={userKeyword}
                  onChange={(e) => {
                    setUserKeyword(e.target.value);
                    setUserPage(1);
                  }}
                />
                {userKeyword && (
                  <button
                    type="button"
                    className="admin-search-clear"
                    aria-label="Xóa từ khóa tìm kiếm"
                    onClick={() => {
                      setUserKeyword("");
                      setUserPage(1);
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <button
                type="button"
                className="admin-btn-action-refresh"
                title="Làm mới danh sách"
                aria-label="Làm mới danh sách người dùng"
                onClick={() => reloadAdminUsers()}
                disabled={adminUsersLoading}
              >
                <RefreshCw
                  size={16}
                  className={adminUsersLoading ? "spin" : ""}
                />
              </button>
            </div>
          </div>
          <div className="admin-toolbar-filters">
            <div className="admin-filter-group">
              <label htmlFor="admin-user-active-filter">
                Trạng thái tài khoản
              </label>
              <select
                id="admin-user-active-filter"
                className="admin-filter-select"
                value={userActiveFilter}
                onChange={(e) => {
                  setUserActiveFilter(e.target.value);
                  setUserPage(1);
                }}
              >
                <option value="">Tất cả</option>
                <option value="active">Đang hoạt động</option>
                <option value="locked">Đã khóa</option>
              </select>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                className="admin-filter-clear"
                onClick={resetUserFilters}
              >
                <X size={14} />
                <span>Xóa bộ lọc</span>
              </button>
            )}
          </div>
        </section>

        {/* 3. Redesigned User Data Table */}
        <section className="admin-table-card">
          {adminUsersLoading ? (
            <div style={{ padding: "48px 24px", textAlign: "center" }}>
              <p className="muted-copy">
                Đang tải danh sách tài khoản người dùng...
              </p>
            </div>
          ) : adminUsersError ? (
            <div style={{ padding: "24px" }}>
              <p className="form-error">
                {adminUsersError.message ||
                  "Không thể tải danh sách tài khoản."}
              </p>
            </div>
          ) : filteredUsers.length ? (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Người dùng</th>
                    <th>Liên hệ</th>
                    <th>Vai trò</th>
                    <th>Trạng thái</th>
                    <th>Ngày tham gia</th>
                    <th style={{ textAlign: "right" }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div className="admin-user-cell">
                          <span className="admin-avatar">
                            {initials(u.fullName || u.userName || "U")}
                          </span>
                          <div className="admin-user-info">
                            <span className="admin-user-name">
                              {u.fullName || u.userName || "Người dùng"}
                            </span>
                            <span className="admin-user-handle">
                              @{u.userName}
                            </span>
                            {u.citizenId && (
                              <span
                                className="admin-cccd-pill"
                                title="Số Căn cước công dân / CMND"
                              >
                                CCCD: {u.citizenId}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td>
                        <div className="admin-contact-cell">
                          {u.email ? (
                            <a
                              href={`mailto:${u.email}`}
                              className="admin-contact-link"
                              title={`Gửi email đến ${u.email}`}
                            >
                              <Mail size={12} />
                              <span>{u.email}</span>
                            </a>
                          ) : null}
                          {u.phoneNumber ? (
                            <a
                              href={`tel:${u.phoneNumber}`}
                              className="admin-contact-link"
                              title={`Gọi số ${u.phoneNumber}`}
                            >
                              <Phone size={12} />
                              <span>{u.phoneNumber}</span>
                            </a>
                          ) : null}
                          {!u.email && !u.phoneNumber && (
                            <span
                              className="muted-copy"
                              style={{ fontSize: 12 }}
                            >
                              Chưa có thông tin
                            </span>
                          )}
                        </div>
                      </td>

                      <td>
                        {u.role === "Landlord" && (
                          <span className="admin-badge admin-badge--role-landlord">
                            <Home size={12} /> Chủ trọ
                          </span>
                        )}
                        {u.role === "Tenant" && (
                          <span className="admin-badge admin-badge--role-tenant">
                            <UserCheck size={12} /> Người thuê
                          </span>
                        )}
                        {u.role === "Manager" && (
                          <span className="admin-badge admin-badge--role-manager">
                            <Shield size={12} /> Quản lý
                          </span>
                        )}
                        {!["Landlord", "Tenant", "Manager"].includes(
                          u.role,
                        ) && (
                          <span className="admin-badge admin-badge--unverified">
                            {u.role}
                          </span>
                        )}
                      </td>

                      <td>
                        {u.isActive ? (
                          <span className="admin-badge admin-badge--active">
                            <Check size={12} /> Hoạt động
                          </span>
                        ) : (
                          <span className="admin-badge admin-badge--locked">
                            <Lock size={12} /> Đã khóa
                          </span>
                        )}
                      </td>

                      <td
                        style={{
                          color: "#64748b",
                          fontSize: "12px",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {formatDate(u.createdAtUtc || u.createdAt)}
                      </td>

                      <td>
                        <div className="admin-actions-group">
                          <button
                            type="button"
                            className="admin-btn admin-btn--edit"
                            title="Chỉnh sửa thông tin người dùng"
                            onClick={() => openEditUser(u)}
                            disabled={userBusy}
                          >
                            <Edit3 size={13} />
                            <span>Sửa</span>
                          </button>

                          <button
                            type="button"
                            className={`admin-btn ${
                              u.isActive
                                ? "admin-btn--lock"
                                : "admin-btn--unlock"
                            }`}
                            title={
                              u.isActive
                                ? "Khóa tài khoản"
                                : "Mở khóa tài khoản"
                            }
                            onClick={() => openLockConfirm(u)}
                            disabled={userBusy}
                          >
                            {u.isActive ? (
                              <Lock size={13} />
                            ) : (
                              <Unlock size={13} />
                            )}
                            <span>
                              {u.isActive ? "Khóa tài khoản" : "Mở khóa"}
                            </span>
                          </button>

                          <button
                            type="button"
                            className="admin-btn admin-btn--delete"
                            title="Xóa / vô hiệu hóa tài khoản"
                            onClick={() => handleDeleteUser(u)}
                            disabled={userBusy}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ padding: "48px 20px" }}>
              <Empty
                icon="users"
                title="Không có tài khoản phù hợp"
                description="Thử thay đổi bộ lọc vai trò hoặc tìm kiếm với từ khóa khác."
              />
            </div>
          )}
          {adminUsersMeta &&
            (adminUsersMeta.totalItems ?? 0) > 0 &&
            (() => {
              const totalItems =
                adminUsersMeta.totalItems ?? filteredUsers.length;
              const totalPages = Math.max(1, adminUsersMeta.totalPages || 1);
              const startIdx = (userPage - 1) * userPageSize + 1;
              const endIdx = Math.min(userPage * userPageSize, totalItems);
              const pageNumbers = [];
              for (let i = 1; i <= totalPages; i += 1) {
                if (
                  i === 1 ||
                  i === totalPages ||
                  (i >= userPage - 1 && i <= userPage + 1)
                ) {
                  pageNumbers.push(i);
                } else if (pageNumbers[pageNumbers.length - 1] !== "...") {
                  pageNumbers.push("...");
                }
              }
              return (
                <div
                  className="admin-pagination"
                  aria-label="Phân trang tài khoản"
                >
                  <div className="admin-pagination__left">
                    <span>
                      Hiển thị{" "}
                      <strong>
                        {startIdx}–{endIdx}
                      </strong>{" "}
                      / <strong>{totalItems}</strong> tài khoản
                    </span>
                    <label className="admin-pagination__size">
                      <span>Hiển thị</span>
                      <select
                        value={userPageSize}
                        onChange={(e) => {
                          setUserPageSize(Number(e.target.value));
                          setUserPage(1);
                        }}
                      >
                        <option value={10}>10 / trang</option>
                        <option value={20}>20 / trang</option>
                        <option value={50}>50 / trang</option>
                      </select>
                    </label>
                  </div>
                  <div className="admin-pagination__controls">
                    <button
                      type="button"
                      className="admin-pagination__btn"
                      disabled={adminUsersLoading || userPage <= 1}
                      onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                    >
                      Trang trước
                    </button>
                    <div className="admin-pagination__pages">
                      {pageNumbers.map((item, idx) =>
                        item === "..." ? (
                          <span
                            key={`dots-${idx}`}
                            className="admin-pagination__ellipsis"
                          >
                            …
                          </span>
                        ) : (
                          <button
                            key={item}
                            type="button"
                            className={`admin-pagination__num${userPage === item ? " is-active" : ""}`}
                            disabled={adminUsersLoading}
                            aria-current={
                              userPage === item ? "page" : undefined
                            }
                            onClick={() => setUserPage(item)}
                          >
                            {item}
                          </button>
                        ),
                      )}
                    </div>
                    <button
                      type="button"
                      className="admin-pagination__btn"
                      disabled={adminUsersLoading || userPage >= totalPages}
                      onClick={() =>
                        setUserPage((p) => Math.min(totalPages, p + 1))
                      }
                    >
                      Trang sau
                    </button>
                  </div>
                </div>
              );
            })()}
        </section>

        {/* 4. Edit User Modal */}
        {editingUser && (
          <div
            className="admin-modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget && !editBusy) closeEditUser();
            }}
          >
            <div
              className="admin-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="modal-edit-title"
            >
              <div className="admin-modal__header">
                <div className="admin-modal__title-wrap">
                  <div className="admin-modal__icon">
                    <Edit3 size={20} />
                  </div>
                  <div>
                    <h2 id="modal-edit-title">
                      Chỉnh sửa thông tin người dùng
                    </h2>
                    <p>
                      Tài khoản: <strong>@{editingUser.userName}</strong> • Vai
                      trò: <strong>{editingUser.role}</strong>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="admin-modal__close"
                  aria-label="Đóng cửa sổ"
                  onClick={closeEditUser}
                  disabled={editBusy}
                >
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={handleSaveEditUser}
                style={{ display: "contents" }}
              >
                <div className="admin-modal__body">
                  <div className="admin-form-grid">
                    <div className="admin-field">
                      <label htmlFor="edit-fullname">
                        Họ và tên <span style={{ color: "#e11d48" }}>*</span>
                      </label>
                      <input
                        id="edit-fullname"
                        required
                        value={editForm.fullName}
                        onChange={(e) =>
                          setEditForm({ ...editForm, fullName: e.target.value })
                        }
                        placeholder="Nguyễn Văn A"
                      />
                    </div>

                    <div className="admin-field">
                      <label htmlFor="edit-username">
                        Tên đăng nhập (Chỉ xem)
                      </label>
                      <input
                        id="edit-username"
                        disabled
                        value={editingUser.userName}
                      />
                    </div>

                    <div className="admin-field">
                      <label htmlFor="edit-phone">Số điện thoại</label>
                      <input
                        id="edit-phone"
                        type="tel"
                        value={editForm.phoneNumber}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            phoneNumber: e.target.value,
                          })
                        }
                        placeholder="0912345678"
                      />
                    </div>

                    <div className="admin-field">
                      <label htmlFor="edit-email">Email liên hệ</label>
                      <input
                        id="edit-email"
                        type="email"
                        value={editForm.email}
                        onChange={(e) =>
                          setEditForm({ ...editForm, email: e.target.value })
                        }
                        placeholder="user@example.com"
                      />
                    </div>

                    <div className="admin-field">
                      <label htmlFor="edit-citizen">Số CCCD / CMND</label>
                      <input
                        id="edit-citizen"
                        maxLength={12}
                        value={editForm.citizenId}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            citizenId: e.target.value,
                          })
                        }
                        placeholder="12 chữ số CCCD"
                      />
                    </div>

                    <div className="admin-field">
                      <label htmlFor="edit-dob">Ngày sinh</label>
                      <input
                        id="edit-dob"
                        type="date"
                        value={editForm.dateOfBirth}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            dateOfBirth: e.target.value,
                          })
                        }
                      />
                    </div>

                    <div className="admin-field admin-field--wide">
                      <label htmlFor="edit-address">
                        Địa chỉ thường trú / liên hệ
                      </label>
                      <input
                        id="edit-address"
                        value={editForm.address}
                        onChange={(e) =>
                          setEditForm({ ...editForm, address: e.target.value })
                        }
                        placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố"
                      />
                    </div>
                  </div>

                  <div className="admin-modal-note">
                    <CheckCircle2
                      size={16}
                      style={{ flexShrink: 0, marginTop: 2 }}
                    />
                    <span>
                      Dữ liệu người dùng sẽ được tự động đồng bộ sang hồ sơ
                      người thuê (Tenant Profile), thông tin hợp đồng và các
                      chứng từ liên quan trong toàn hệ thống.
                    </span>
                  </div>

                  {editError && (
                    <div className="admin-modal-error" role="alert">
                      <AlertCircle size={16} style={{ flexShrink: 0 }} />
                      <span>{editError}</span>
                    </div>
                  )}
                </div>

                <div className="admin-modal__footer">
                  <button
                    type="button"
                    className="button button--secondary"
                    onClick={closeEditUser}
                    disabled={editBusy}
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="submit"
                    className="button button--primary"
                    disabled={editBusy}
                    style={{ minWidth: 120 }}
                  >
                    {editBusy ? "Đang lưu..." : "Lưu thay đổi"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* 5. Create User Modal */}
        {showCreate && (
          <div
            className="admin-modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget && !userBusy)
                setShowCreate(false);
            }}
          >
            <div
              className="admin-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="modal-create-title"
            >
              <div className="admin-modal__header">
                <div className="admin-modal__title-wrap">
                  <div className="admin-modal__icon">
                    <UserPlus size={20} />
                  </div>
                  <div>
                    <h2 id="modal-create-title">
                      Tạo tài khoản người dùng mới
                    </h2>
                    <p>
                      Khởi tạo tài khoản trực tiếp cho Chủ trọ, Người thuê hoặc
                      Quản lý
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="admin-modal__close"
                  aria-label="Đóng cửa sổ"
                  onClick={() => setShowCreate(false)}
                  disabled={userBusy}
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={addUser} style={{ display: "contents" }}>
                <div className="admin-modal__body">
                  <div className="admin-form-grid">
                    <div className="admin-field">
                      <label htmlFor="create-username">
                        Tên đăng nhập{" "}
                        <span style={{ color: "#e11d48" }}>*</span>
                      </label>
                      <input
                        id="create-username"
                        required
                        minLength={3}
                        value={draft.userName}
                        onChange={(e) =>
                          setDraft({ ...draft, userName: e.target.value })
                        }
                        placeholder="nguyenvana"
                      />
                    </div>

                    <div className="admin-field">
                      <label htmlFor="create-email">
                        Email <span style={{ color: "#e11d48" }}>*</span>
                      </label>
                      <input
                        id="create-email"
                        required
                        type="email"
                        value={draft.email}
                        onChange={(e) =>
                          setDraft({ ...draft, email: e.target.value })
                        }
                        placeholder="email@example.com"
                      />
                    </div>

                    <div className="admin-field">
                      <label htmlFor="create-pass">
                        Mật khẩu ban đầu{" "}
                        <span style={{ color: "#e11d48" }}>*</span>
                      </label>
                      <input
                        id="create-pass"
                        required
                        type="password"
                        minLength={6}
                        value={draft.password}
                        onChange={(e) =>
                          setDraft({ ...draft, password: e.target.value })
                        }
                        placeholder="Tối thiểu 6 ký tự"
                      />
                    </div>

                    <div className="admin-field">
                      <label htmlFor="create-role">
                        Vai trò tài khoản{" "}
                        <span style={{ color: "#e11d48" }}>*</span>
                      </label>
                      <select
                        id="create-role"
                        value={draft.role}
                        onChange={(e) =>
                          setDraft({ ...draft, role: e.target.value })
                        }
                      >
                        <option value="Landlord">Chủ trọ (Landlord)</option>
                        <option value="Tenant">Người thuê (Tenant)</option>
                        <option value="Manager">Quản lý (Manager)</option>
                      </select>
                    </div>
                  </div>

                  {userFormError && (
                    <div className="admin-modal-error" role="alert">
                      <AlertCircle size={16} style={{ flexShrink: 0 }} />
                      <span>{userFormError}</span>
                    </div>
                  )}
                </div>

                <div className="admin-modal__footer">
                  <button
                    type="button"
                    className="button button--secondary"
                    onClick={() => setShowCreate(false)}
                    disabled={userBusy}
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="submit"
                    className="button button--primary"
                    disabled={userBusy}
                    style={{ minWidth: 120 }}
                  >
                    {userBusy ? "Đang tạo..." : "Tạo tài khoản"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* 6. Lock / Unlock Account Confirmation Modal */}
        {lockTargetUser && (
          <div
            className="admin-modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget && !userBusy) closeLockConfirm();
            }}
          >
            <div
              className="admin-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="modal-lock-title"
              style={{ maxWidth: 480 }}
            >
              <div className="admin-modal__header">
                <div className="admin-modal__title-wrap">
                  <div className="admin-modal__icon">
                    {lockTargetUser.isActive ? (
                      <Lock size={20} />
                    ) : (
                      <Unlock size={20} />
                    )}
                  </div>
                  <div>
                    <h2 id="modal-lock-title">
                      {lockTargetUser.isActive
                        ? "Xác nhận khóa tài khoản"
                        : "Xác nhận mở khóa tài khoản"}
                    </h2>
                    <p>
                      Tài khoản: <strong>@{lockTargetUser.userName}</strong>
                      {lockTargetUser.fullName
                        ? ` • ${lockTargetUser.fullName}`
                        : ""}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="admin-modal__close"
                  aria-label="Đóng cửa sổ"
                  onClick={closeLockConfirm}
                  disabled={userBusy}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="admin-modal__body">
                {lockTargetUser.isActive ? (
                  <p style={{ margin: 0, lineHeight: 1.6, color: "#334155" }}>
                    Tài khoản{" "}
                    <strong>
                      {lockTargetUser.fullName || lockTargetUser.userName}
                    </strong>{" "}
                    sẽ bị khóa ngay lập tức và không thể đăng nhập hay sử dụng
                    hệ thống cho đến khi được quản trị viên mở khóa.
                    {lockTargetUser.role === "Landlord"
                      ? " Các tài khoản quản lý trực thuộc chủ trọ này cũng sẽ tạm thời không thể đăng nhập."
                      : ""}
                  </p>
                ) : (
                  <p style={{ margin: 0, lineHeight: 1.6, color: "#334155" }}>
                    Tài khoản{" "}
                    <strong>
                      {lockTargetUser.fullName || lockTargetUser.userName}
                    </strong>{" "}
                    sẽ được mở khóa và có thể đăng nhập lại vào hệ thống bình
                    thường.
                  </p>
                )}
              </div>

              <div className="admin-modal__footer">
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={closeLockConfirm}
                  disabled={userBusy}
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  className={`admin-btn ${lockTargetUser.isActive ? "admin-btn--lock" : "admin-btn--unlock"}`}
                  onClick={confirmToggleUserLock}
                  disabled={userBusy}
                  style={{ minHeight: 38, padding: "0 16px" }}
                >
                  {lockTargetUser.isActive ? (
                    <Lock size={14} />
                  ) : (
                    <Unlock size={14} />
                  )}
                  <span>
                    {userBusy
                      ? "Đang xử lý..."
                      : lockTargetUser.isActive
                        ? "Xác nhận khóa"
                        : "Xác nhận mở khóa"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  const pendingLandlords =
    overview?.pendingLandlords ?? reviewSummary?.pending ?? null;
  const approvedLandlords =
    overview?.approvedLandlords ?? reviewSummary?.approved ?? 0;
  const rejectedLandlords =
    overview?.rejectedLandlords ?? reviewSummary?.rejected ?? 0;
  const totalUsers = overview?.totalUsers ?? null;
  const totalProperties = overview?.totalProperties ?? null;
  const activeProperties = overview?.activeProperties ?? 0;
  const occupiedActiveRooms = overview?.occupiedActiveRooms ?? null;
  const totalActiveRooms = overview?.totalActiveRooms ?? 0;
  const availableRooms = overview?.availableRooms ?? 0;
  const recentPending = Array.isArray(overview?.recentPendingLandlords)
    ? overview.recentPendingLandlords
    : [];

  return (
    <div className="admin-ov-page">
      <Heading
        eyebrow={todayLabel}
        title="Tổng quan hệ thống"
        description="Theo dõi tập trung hồ sơ chủ trọ chờ duyệt, quy mô tài khoản, khu trọ đã khởi tạo và số phòng đang thuê hoạt động."
        action={
          <div className="admin-ov-head-actions">
            <button
              type="button"
              className="button button--secondary"
              onClick={reloadOverview}
              disabled={overviewLoading}
            >
              <RefreshCw
                size={15}
                className={overviewLoading ? "admin-spin" : ""}
              />
              <span>Làm mới</span>
            </button>
            <Button onClick={() => navigate("admin/approvals")}>
              Duyệt chủ trọ <ArrowRight size={15} />
            </Button>
          </div>
        }
      />

      {overviewError && (
        <div className="admin-ov-error" role="alert">
          <AlertCircle size={16} />
          <span>
            Không thể tải dữ liệu tổng quan hệ thống. Vui lòng thử làm mới lại.
          </span>
        </div>
      )}

      <section
        className="admin-ov-kpi-grid"
        aria-label="Chỉ số tổng quan hệ thống"
      >
        <div
          role="button"
          tabIndex={0}
          className={`admin-ov-kpi-card${(pendingLandlords ?? 0) > 0 ? " admin-ov-kpi-card--attention" : ""}`}
          onClick={() => navigate("admin/approvals")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") navigate("admin/approvals");
          }}
        >
          <div className="admin-ov-kpi-top">
            <span className="admin-ov-kpi-label">Hồ sơ chủ trọ cần duyệt</span>
            <span className="admin-ov-kpi-icon admin-ov-kpi-icon--amber">
              <Clock size={19} />
            </span>
          </div>
          <div className="admin-ov-kpi-value">
            {overviewLoading && pendingLandlords === null
              ? "…"
              : (pendingLandlords ?? "—")}
          </div>
          <div className="admin-ov-kpi-sub">
            Đã duyệt: {approvedLandlords} · Từ chối: {rejectedLandlords}
          </div>
        </div>

        <div
          role="button"
          tabIndex={0}
          className="admin-ov-kpi-card"
          onClick={() => navigate("admin/users")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") navigate("admin/users");
          }}
        >
          <div className="admin-ov-kpi-top">
            <span className="admin-ov-kpi-label">Tài khoản trong hệ thống</span>
            <span className="admin-ov-kpi-icon admin-ov-kpi-icon--blue">
              <Users size={19} />
            </span>
          </div>
          <div className="admin-ov-kpi-value">
            {overviewLoading && totalUsers === null ? "…" : (totalUsers ?? "—")}
          </div>
          <div className="admin-ov-kpi-sub">
            {overview
              ? `${overview.landlordUsers} chủ trọ · ${overview.tenantUsers} người thuê · ${overview.managerUsers} quản lý`
              : "Toàn bộ người dùng trong hệ thống"}
          </div>
        </div>

        <div className="admin-ov-kpi-card admin-ov-kpi-card--static">
          <div className="admin-ov-kpi-top">
            <span className="admin-ov-kpi-label">Khu trọ đã tạo</span>
            <span className="admin-ov-kpi-icon admin-ov-kpi-icon--indigo">
              <Building2 size={19} />
            </span>
          </div>
          <div className="admin-ov-kpi-value">
            {overviewLoading && totalProperties === null
              ? "…"
              : (totalProperties ?? "—")}
          </div>
          <div className="admin-ov-kpi-sub">
            {overview
              ? `${activeProperties} khu trọ đang hoạt động`
              : "Tổng số khu trọ trên toàn hệ thống"}
          </div>
        </div>

        <div className="admin-ov-kpi-card admin-ov-kpi-card--static">
          <div className="admin-ov-kpi-top">
            <span className="admin-ov-kpi-label">
              Phòng đang thuê hoạt động
            </span>
            <span className="admin-ov-kpi-icon admin-ov-kpi-icon--green">
              <DoorOpen size={19} />
            </span>
          </div>
          <div className="admin-ov-kpi-value">
            {overviewLoading && occupiedActiveRooms === null
              ? "…"
              : (occupiedActiveRooms ?? "—")}
          </div>
          <div className="admin-ov-kpi-sub">
            {overview
              ? `Trên ${totalActiveRooms} phòng vận hành · ${availableRooms} phòng trống`
              : "Phòng có hợp đồng thuê đang hoạt động"}
          </div>
        </div>
      </section>

      <div className="admin-ov-grid">
        <section className="admin-ov-panel">
          <div className="admin-ov-panel-head">
            <div>
              <h2>Hồ sơ chủ trọ chờ duyệt gần đây</h2>
              <p>Xử lý nhanh các tài khoản chủ trọ mới đăng ký.</p>
            </div>
            <button
              className="text-link"
              type="button"
              onClick={() => navigate("admin/approvals")}
            >
              Xem tất cả <ArrowRight size={15} />
            </button>
          </div>

          {overviewLoading && !overview ? (
            <p className="admin-ov-empty">
              Đang tải danh sách hồ sơ chờ duyệt…
            </p>
          ) : recentPending.length > 0 ? (
            <ul className="admin-ov-pending-list">
              {recentPending.map((item) => (
                <li key={item.id} className="admin-ov-pending-item">
                  <div className="admin-ov-pending-person">
                    <span className="person-avatar">
                      {initials(item.fullName || item.userName || "CT")}
                    </span>
                    <div className="admin-ov-pending-copy">
                      <strong>{item.fullName || item.userName}</strong>
                      <small>
                        {item.email || "Chưa có email"}
                        {item.phoneNumber ? ` · ${item.phoneNumber}` : ""}
                      </small>
                    </div>
                  </div>
                  <div className="admin-ov-pending-meta">
                    <span>{formatDate(item.createdAt)}</span>
                    <button
                      type="button"
                      className="admin-ov-mini-btn"
                      onClick={() => navigate("admin/approvals")}
                    >
                      Xem duyệt
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="admin-ov-empty-box">
              <CheckCircle2 size={22} />
              <div>
                <strong>Không có hồ sơ chờ duyệt</strong>
                <p>Tất cả hồ sơ đăng ký chủ trọ hiện đã được xử lý.</p>
              </div>
            </div>
          )}
        </section>

        <section className="admin-ov-panel">
          <div className="admin-ov-panel-head">
            <div>
              <h2>Tóm tắt vận hành & Truy cập nhanh</h2>
              <p>Phân bổ tài khoản và các tác vụ quản trị thường dùng.</p>
            </div>
          </div>

          <div className="admin-ov-summary-list">
            <div className="admin-ov-summary-row">
              <span>Tài khoản đang hoạt động</span>
              <strong>{overview ? overview.activeUsers : "—"}</strong>
            </div>
            <div className="admin-ov-summary-row">
              <span>Tài khoản đang bị khóa</span>
              <strong>{overview ? overview.lockedUsers : "—"}</strong>
            </div>
            <div className="admin-ov-summary-row">
              <span>Phòng đang bảo trì</span>
              <strong>{overview ? overview.maintenanceRooms : "—"}</strong>
            </div>
          </div>

          <div className="admin-ov-quick-actions">
            <button
              type="button"
              className="admin-ov-quick-btn"
              onClick={() => navigate("admin/users")}
            >
              <Users size={16} />
              <span>Quản lý tài khoản</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

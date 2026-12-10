import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  Building2,
  Check,
  ChevronRight,
  CircleAlert,
  DoorOpen,
  FileText,
  House,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  ReceiptText,
  UserCog,
  UserRound,
  Users,
  X,
  Zap,
} from "lucide-react";
import { useAuth } from "./contexts/AuthContext";
import { NotFoundContext } from "./contexts/NotFoundContext";
import NotFoundPage from "./components/common/NotFoundPage";
import Admin from "./Admin";
import AdminUserReviews from "./components/AdminUserReviews";
import { useApiQuery } from "./hooks/useApiQuery";
import { apiRequest } from "./services/apiClient";
import Auth from "./Auth";
import Landlord from "./Landlord";
import Tenant from "./Tenant";
import Profile from "./Profile";
import PropertyManagement from "./components/PropertyManagement";
import ManagerManagement from "./components/ManagerManagement";
import RoomManagementPage from "./pages/RoomManagementPage";
import RoomDirectoryPage from "./pages/RoomDirectoryPage";
import RoomDetailPage from "./pages/RoomDetailPage";
import CreateRoomPage from "./pages/CreateRoomPage";
import MonthlyBatchBillingPage from "./pages/MonthlyBatchBillingPage";
import LandlordBilling from "./components/billing/LandlordBilling";
import LandlordContracts from "./components/contracts/LandlordContracts";
import { PropertyRules } from "./components/contracts/ContractRules";
import TenantBilling from "./components/billing/TenantBilling";
import NotificationCenter from "./components/NotificationCenter";
import NotificationBellDropdown from "./components/NotificationBellDropdown";
import { notificationApi } from "./services/api/notificationApi";
import { Brand } from "./ui";
import "./App.css";

const LandlordUtilities = lazy(
  () => import("./components/billing/LandlordUtilities"),
);

const adminNavGroups = [
  {
    label: "Quản trị hệ thống",
    items: [
      { id: "overview", label: "Tổng quan", icon: LayoutDashboard },
      { id: "approvals", label: "Duyệt chủ trọ", icon: Users },
      { id: "users", label: "Tài khoản", icon: UserCog },
      { id: "notifications", label: "Thông báo", icon: Bell },
    ],
  },
  {
    label: "Tài khoản",
    items: [{ id: "profile", label: "Hồ sơ", icon: UserRound }],
  },
];

const landlordNavGroups = [
  {
    label: "Vận hành",
    items: [
      { id: "overview", label: "Tổng quan", icon: LayoutDashboard },
      { id: "properties", label: "Khu trọ", icon: Building2 },
      { id: "rooms", label: "Danh sách phòng", icon: DoorOpen },
      { id: "tenants", label: "Người ở", icon: Users },
      { id: "requests", label: "Yêu cầu", icon: MessageSquareText },
      { id: "notifications", label: "Thông báo", icon: Bell },
    ],
  },
  {
    label: "Tài chính & Hợp đồng",
    items: [
      { id: "contracts", label: "Hợp đồng", icon: FileText },
      { id: "billing", label: "Hóa đơn", icon: ReceiptText },
      { id: "utilities", label: "Điện nước và dịch vụ", icon: Zap },
    ],
  },
  {
    label: "Quản trị & Tài khoản",
    items: [
      { id: "managers", label: "Quản lý nhân sự", icon: UserCog },
      { id: "profile", label: "Hồ sơ", icon: UserRound },
    ],
  },
];

const managerNavGroups = landlordNavGroups
  .map((group) => ({
    ...group,
    items: group.items.filter((item) => item.id !== "managers"),
  }))
  .filter((group) => group.items.length > 0);

const tenantNavGroups = [
  {
    label: "Chỗ ở & Giao dịch",
    items: [
      { id: "overview", label: "Tổng quan", icon: LayoutDashboard },
      // { id: "room", label: "Chỗ ở của tôi", icon: House },
      { id: "billing", label: "Hóa đơn", icon: ReceiptText },
      { id: "contracts", label: "Hợp đồng", icon: FileText },
    ],
  },
  {
    label: "Hỗ trợ & Tài khoản",
    items: [
      { id: "requests", label: "Yêu cầu", icon: MessageSquareText },
      { id: "notices", label: "Thông báo", icon: Bell },
      { id: "profile", label: "Tài khoản", icon: UserRound },
    ],
  },
];
const titleMap = {
  overview: "Tổng quan",
  approvals: "Duyệt chủ trọ",
  users: "Tài khoản người dùng",
  properties: "Khu trọ",
  managers: "Quản lý nhân sự",
  rooms: "Danh sách phòng",
  room: "Chi tiết phòng",
  tenants: "Hồ sơ người ở",
  notices: "Thông báo quan trọng",
  notifications: "Thông báo",
  contracts: "Hợp đồng",
  billing: "Hóa đơn & công nợ",
  utilities: "Điện nước và dịch vụ",
  requests: "Yêu cầu người thuê",
  profile: "Hồ sơ của tôi",
};
const PUBLIC_ROUTES = new Set([
  "login",
  "register",
  "tenant-register",
  "pending",
  "verify-email",
  "change-password",
  "forgot-password",
]);
function getAllowedPages(routeRole, actualRole) {
  if (routeRole === "admin") {
    return new Set([
      "overview",
      "approvals",
      "users",
      "notifications",
      "profile",
      "services",
      "identity",
    ]);
  }
  if (routeRole === "tenant") {
    return new Set([
      "overview",
      "room",
      "billing",
      "contracts",
      "requests",
      "notices",
      "notifications",
      "profile",
    ]);
  }
  if (routeRole === "landlord") {
    const pages = new Set([
      "overview",
      "properties",
      "rooms",
      "room",
      "tenants",
      "requests",
      "notifications",
      "contracts",
      "billing",
      "utilities",
      "profile",
    ]);
    if (actualRole === "Landlord") pages.add("managers");
    return pages;
  }
  return new Set();
}
const fromHash = () => window.location.hash.replace(/^#\/?/, "") || "login";

export default function App() {
  const { user, isAuthenticated, signOut, updateUser } = useAuth();
  const [route, setRoute] = useState(fromHash);
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState("");
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [resourceNotFound, setResourceNotFound] = useState(null);
  const notFoundContextValue = useMemo(
    () => ({
      reportNotFound: (info) => setResourceNotFound(info || {}),
      clearNotFound: () => setResourceNotFound(null),
    }),
    [],
  );
  const reviewSummary = useApiQuery(
    "admin:reviews:summary",
    () => apiRequest("/api/admin/user-reviews/summary"),
    { enabled: isAuthenticated && user?.role === "Admin", ttlMs: 0 },
  );
  const [selectedProperty, setSelectedProperty] = useState("all");
  const toastTimer = useRef(null);
  const [routeRole, rawPage, roomId, propertySection, roomAction] =
    route.split("/");
  const protectedRoute = ["admin", "landlord", "tenant"].includes(routeRole);
  const userRoute =
    user?.role === "Admin"
      ? "admin"
      : user?.role === "Landlord" || user?.role === "Manager"
        ? "landlord"
        : user?.role === "Tenant"
          ? "tenant"
          : null;
  const mustChangePassword = Boolean(
    isAuthenticated && user?.mustChangePassword,
  );
  const canAccess =
    isAuthenticated && !mustChangePassword && routeRole === userRoute;
  const isPublic = !protectedRoute;
  const normalizedRoutePage = rawPage === "contract" ? "contracts" : rawPage;
  const allowedPages = getAllowedPages(routeRole, user?.role);
  const isUnknownPublicRoute = isPublic && !PUBLIC_ROUTES.has(route);
  const isUnknownProtectedPage =
    canAccess && Boolean(normalizedRoutePage) && !allowedPages.has(normalizedRoutePage);
  const isNotFound =
    isUnknownPublicRoute || isUnknownProtectedPage || Boolean(resourceNotFound);
  useEffect(() => {
    setResourceNotFound(null);
  }, [route]);
  useEffect(() => {
    const onHash = () => {
      setRoute(fromHash());
      setMobileNav(false);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (isNotFound) {
      document.title = `${resourceNotFound?.title || "Không tìm thấy trang"} | Nhà Trọ Xanh`;
      return;
    }
    const [, rawRoutePage, detailId, section, action] = route.split("/");
    const page = rawRoutePage === "contract" ? "contracts" : rawRoutePage;
    const title =
      page === "properties" && section === "rooms"
        ? action === "new"
          ? "Tạo phòng"
          : action
            ? "Chi tiết phòng"
            : "Quản lý phòng"
        : page === "billing" && detailId === "monthly"
          ? "Chốt kỳ & tạo hóa đơn hàng loạt"
          : page === "billing" && detailId && detailId !== "rooms" && detailId !== "status"
            ? "Chi tiết hóa đơn"
          : page === "tenants" && detailId
            ? "Chi tiết người thuê"
            : titleMap[page] ||
              (route === "register"
                ? "Đăng ký chủ trọ"
                : route === "tenant-register"
                  ? "Đăng ký người thuê"
                  : route === "verify-email"
                    ? "Xác minh email"
                    : route === "change-password"
                      ? "Đổi mật khẩu tạm"
                      : route === "forgot-password"
                        ? "Quên mật khẩu"
                        : "Đăng nhập");
    document.title = `${route.startsWith("tenant/room") ? "Chỗ ở của tôi" : title} | Nhà Trọ Xanh`;
  }, [route, isNotFound, resourceNotFound]);
  useEffect(() => {
    if (mustChangePassword && route !== "change-password") {
      window.location.hash = "/change-password";
      return;
    }
    if (protectedRoute && !canAccess) {
      window.location.hash = userRoute ? `/${userRoute}/overview` : "/login";
    }
  }, [mustChangePassword, route, protectedRoute, canAccess, userRoute]);
  useEffect(() => {
    if (canAccess && routeRole === "landlord" && rawPage === "room") {
      window.location.hash = "/landlord/rooms";
    }
    if (canAccess && routeRole === "admin" && rawPage === "services") {
      window.location.hash = "/admin/overview";
    }
    if (canAccess && routeRole === "admin" && rawPage === "identity") {
      window.location.hash = "/admin/users";
    }
  }, [canAccess, routeRole, rawPage]);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  async function refreshUnreadNotifications() {
    try {
      const result = await notificationApi.unreadCount();
      setUnreadNotifications(result.data?.count || 0);
    } catch {
      /* Keep navigation usable if the API is unavailable. */
    }
  }
  useEffect(() => {
    if (!isAuthenticated) {
      setUnreadNotifications(0);
      return;
    }
    refreshUnreadNotifications();
    const timer = setInterval(refreshUnreadNotifications, 30000);
    return () => clearInterval(timer);
  }, [isAuthenticated, route]);
  function notify(message) {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 4200);
  }
  function navigate(path) {
    const next = `/${path}`;
    if (window.location.hash === next) {
      setMobileNav(false);
      window.scrollTo(0, 0);
    } else window.location.hash = next;
  }
  function logout() {
    signOut();
    navigate("login");
    notify("Đã đăng xuất.");
  }
  if (protectedRoute && !canAccess) return null;
  if (isNotFound) {
    const homePath = userRoute ? `${userRoute}/overview` : "login";
    const homeLabel = userRoute ? "Về trang tổng quan" : "Về trang đăng nhập";
    return (
      <NotFoundPage
        title={
          resourceNotFound?.title ||
          "Không tìm thấy trang"
        }
        description={
          resourceNotFound?.description ||
          "Đường dẫn bạn truy cập không tồn tại hoặc đã thay đổi."
        }
        backLabel={resourceNotFound?.backLabel || "Quay lại trang trước"}
        homeLabel={homeLabel}
        onBack={
          resourceNotFound?.backPath
            ? () => navigate(resourceNotFound.backPath)
            : undefined
        }
        onHome={() => navigate(homePath)}
      />
    );
  }
  if (isPublic)
    return (
      <>
        <Auth route={route} navigate={navigate} />
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </>
    );
  const activeRole = routeRole;
  const normalizedPage = rawPage === "contract" ? "contracts" : rawPage;
  const page = titleMap[normalizedPage] ? normalizedPage : "overview";
  const propertyPageTitle =
    propertySection === "rooms"
      ? roomAction === "new"
        ? "Tạo phòng"
        : roomAction
          ? "Chi tiết phòng"
          : "Quản lý phòng"
      : titleMap[page];
  const navGroups =
    activeRole === "admin"
      ? adminNavGroups
      : activeRole === "tenant"
        ? tenantNavGroups
        : user?.role === "Manager"
          ? managerNavGroups
          : landlordNavGroups;
  const pendingApprovalCount = reviewSummary.data?.data?.pending || 0;
  return (
    <NotFoundContext.Provider value={notFoundContextValue}>
    <div className="app-shell">
      {/* <button
        className="skip-link"
        type="button"
        onClick={() => document.getElementById("main-content")?.focus()}
      >
        Bỏ qua menu
      </button> */}
      {mobileNav && (
        <button
          className="sidebar-backdrop"
          type="button"
          aria-label="Đóng menu"
          onClick={() => setMobileNav(false)}
        />
      )}
      <aside
        className={`sidebar ${mobileNav ? "sidebar--open" : ""}`}
        aria-label="Điều hướng chính"
      >
        <div className="sidebar-top">
          <Brand />
          <button
            className="icon-button sidebar-close"
            type="button"
            onClick={() => setMobileNav(false)}
            aria-label="Đóng menu"
          >
            <X size={19} strokeWidth={1.85} aria-hidden="true" />
          </button>
        </div>
        <nav
          className="sidebar-nav"
          aria-label={
            activeRole === "admin"
              ? "Menu quản trị"
              : activeRole === "tenant"
                ? "Menu người thuê"
                : "Menu chủ trọ"
          }
        >
          {navGroups.map((group) => (
            <div key={group.label} className="sidebar-group">
              <div className="sidebar-section-label">{group.label}</div>
              <div className="nav-list">
                {group.items.map((item) => {
                  const NavIcon = item.icon;
                  const isActive =
                    page === item.id ||
                    (page === "room" && item.id === "rooms");
                  return (
                    <button
                      key={item.id}
                      className={`nav-item ${isActive ? "nav-item--active" : ""}`}
                      type="button"
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => navigate(`${activeRole}/${item.id}`)}
                    >
                      <NavIcon
                        size={18}
                        strokeWidth={1.85}
                        aria-hidden="true"
                      />
                      <span>{item.label}</span>
                      {item.id === "approvals" && pendingApprovalCount > 0 && (
                        <span className="nav-count">
                          {pendingApprovalCount}
                        </span>
                      )}
                      {(item.id === "notifications" || item.id === "notices") &&
                        unreadNotifications > 0 && (
                          <span className="nav-count">
                            {unreadNotifications > 99
                              ? "99+"
                              : unreadNotifications}
                          </span>
                        )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {page !== "properties" &&
            page !== "billing" &&
            page !== "services" &&
            page !== "contracts" &&
            page !== "managers" &&
            page !== "users"}
          <button
            className="nav-item logout-button"
            type="button"
            onClick={logout}
          >
            <LogOut size={18} strokeWidth={1.85} aria-hidden="true" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-button mobile-menu"
              type="button"
              aria-label="Mở menu"
              aria-expanded={mobileNav}
              onClick={() => setMobileNav(true)}
            >
              <Menu size={20} strokeWidth={1.85} aria-hidden="true" />
            </button>
            <span className="breadcrumb">
              <span>Không gian làm việc</span>
              <ChevronRight size={15} strokeWidth={1.85} aria-hidden="true" />
              <strong>
                {activeRole === "tenant" && page === "room"
                  ? "Chỗ ở của tôi"
                  : page === "properties"
                    ? propertyPageTitle
                    : page === "billing" && roomId === "monthly"
                      ? "Chốt kỳ & tạo hóa đơn hàng loạt"
                      : page === "billing" && roomId && roomId !== "rooms" && roomId !== "status"
                        ? "Chi tiết hóa đơn"
                      : titleMap[page]}
              </strong>
            </span>
          </div>
          <div className="topbar-right">
            <NotificationBellDropdown
              unreadCount={unreadNotifications}
              activeRole={activeRole}
              onNavigate={navigate}
              onReadChange={refreshUnreadNotifications}
            />
            {/* {user?.role === "Landlord" && user?.landlordCode && (
              <span className="topbar-code-chip">
                Mã chủ trọ: <strong>{user.landlordCode}</strong>
              </span>
            )} */}
            {page !== "properties" &&
              page !== "billing" &&
              page !== "services" &&
              page !== "contracts" &&
              page !== "managers" &&
              page !== "users"}
            <button
              type="button"
              className="topbar-profile"
              onClick={() => navigate(`${activeRole}/profile`)}
              aria-label="Mở hồ sơ tài khoản"
            >
              <span className="avatar">
                {activeRole === "admin"
                  ? "AD"
                  : activeRole === "tenant"
                    ? "NT"
                    : user?.role === "Manager"
                      ? "QL"
                      : "NA"}
              </span>
              <span className="topbar-profile__meta">
                <strong>{user?.userName || "Người dùng"}</strong>
                <small>
                  {activeRole === "admin"
                    ? "Admin"
                    : activeRole === "tenant"
                      ? "Người thuê"
                      : user?.role === "Manager"
                        ? "Quản lý khu trọ"
                        : "Chủ trọ"}
                </small>
              </span>
            </button>
          </div>
        </header>
        <main
          id="main-content"
          tabIndex="-1"
          className={`main-content${page === "properties" && propertySection === "rooms" && roomAction === "new" ? " main-content--room-batch" : ""}`}
        >
          {page === "notifications" || page === "notices" ? (
            <NotificationCenter
              role={user?.role}
              initialNotificationId={roomId}
              navigate={navigate}
              onReadChange={refreshUnreadNotifications}
              notify={notify}
            />
          ) : activeRole === "tenant" && page === "billing" ? (
            <TenantBilling
              key={roomId || "list"}
              invoiceId={roomId}
              initialInvoiceId={roomId}
              navigate={navigate}
            />
          ) : activeRole === "tenant" ? (
            <Tenant
              page={page}
              detailId={roomId}
              user={user}
              updateUser={updateUser}
              navigate={navigate}
              notify={notify}
            />
          ) : page === "profile" ? (
            <Profile role={activeRole} notify={notify} />
          ) : activeRole === "admin" && page === "approvals" ? (
            <AdminUserReviews
              key={page + (roomId || "")}
              kind="approval"
              initialId={roomId || null}
              notify={notify}
              onChange={reviewSummary.reload}
            />
          ) : activeRole === "admin" ? (
            <Admin
              page={page}
              reviewSummary={reviewSummary.data?.data}
              navigate={navigate}
              notify={notify}
            />
          ) : activeRole === "landlord" &&
            page === "managers" &&
            user?.role === "Landlord" ? (
            <ManagerManagement notify={notify} />
          ) : activeRole === "landlord" &&
            page === "billing" &&
            roomId === "monthly" ? (
            <MonthlyBatchBillingPage
              key={`${propertySection || ""}:${roomAction || ""}`}
              initialPropertyId={propertySection}
              initialPeriod={roomAction}
              navigate={navigate}
              notify={notify}
            />
          ) : activeRole === "landlord" && page === "billing" ? (
            <LandlordBilling
              invoiceId={
                roomId === "rooms" || roomId === "status" ? undefined : roomId
              }
              initialPropertyId={
                roomId === "rooms"
                  ? propertySection
                  : roomId === "status"
                    ? roomAction
                    : undefined
              }
              initialRoomId={roomId === "rooms" ? roomAction : undefined}
              initialStatus={roomId === "status" ? propertySection : undefined}
              navigate={navigate}
            />
          ) : activeRole === "landlord" && page === "utilities" ? (
            <Suspense
              fallback={
                <p role="status">Đang mở trang điện nước và dịch vụ…</p>
              }
            >
              <LandlordUtilities
                key={route}
                initialPropertyId={roomId}
                initialTab={propertySection}
                context={roomAction}
                navigate={navigate}
              />
            </Suspense>
          ) : activeRole === "landlord" && page === "rooms" ? (
            <RoomDirectoryPage navigate={navigate} notify={notify} />
          ) : activeRole === "landlord" && page === "contracts" ? (
            <LandlordContracts
              key={route}
              routeParts={[roomId, propertySection, roomAction]}
              navigate={navigate}
              notify={notify}
            />
          ) : page === "properties" ? (
            propertySection === "rules" && roomId ? (
              <PropertyRules
                key={roomId}
                propertyId={roomId}
                navigate={navigate}
              />
            ) : propertySection === "rooms" && roomId ? (
              roomAction === "new" ? (
                <CreateRoomPage
                  key={roomId}
                  propertyId={roomId}
                  navigate={navigate}
                  notify={notify}
                />
              ) : roomAction ? (
                <RoomDetailPage
                  key={`${roomId}:${roomAction}`}
                  propertyId={roomId}
                  roomId={roomAction}
                  navigate={navigate}
                  notify={notify}
                />
              ) : (
                <RoomManagementPage
                  key={roomId}
                  propertyId={roomId}
                  navigate={navigate}
                  notify={notify}
                />
              )
            ) : (
              <PropertyManagement
                propertyId={roomId}
                navigate={navigate}
                notify={notify}
              />
            )
          ) : (
            <Landlord
              page={page}
              roomId={roomId}
              selectedProperty={selectedProperty}
              setSelectedProperty={setSelectedProperty}
              navigate={navigate}
              notify={notify}
            />
          )}
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <Check size={18} strokeWidth={1.85} aria-hidden="true" />
          {toast}
        </div>
      )}
    </div>
    </NotFoundContext.Provider>
  );
}

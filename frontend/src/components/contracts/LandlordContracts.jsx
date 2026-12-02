import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Info,
  Plus,
  Search,
  Star,
  Users,
  X,
} from "lucide-react";
import { billingApi } from "../../services/api/billingApi";
import { contractApi } from "../../services/api/contractApi";
import { useNotFound } from "../../contexts/NotFoundContext";
import { isNotFoundError } from "../../utils/isNotFoundError";
import ContractDocuments from "./ContractDocuments";
import ContractFilePicker from "./ContractFilePicker";
import { validateContractFiles } from "./contractDocumentFiles";
import { LandlordRules } from "./ContractRules";
import CancelWithDepositFlow from "./CancelWithDepositFlow";
import EarlyExitFlow, { SettlementRefundEvidencePanel } from "./EarlyExitFlow";
import ContractServicesModal from "./ContractServicesModal";
import StartEarlyExitModal from "./earlyExit/StartEarlyExitModal";
import EarlyExitSettlementPage from "./earlyExit/EarlyExitSettlementPage";
import {
  getLandlordTenants,
  lookupTenantExact,
} from "../../services/api/landlordTenantApi";
import { listRoomRows } from "../../services/api/RoomRowApi";
import {
  buildAddContractMemberCall,
  canCancelPendingMember,
  canEditContractTerms,
  endOfMonth,
  isPendingInvitationMember,
  isSoleActiveMember,
  occupiedRoomsByMember,
  summarizeContractMembers,
  toCreateContractMembers,
  toUpdateContractOfferRequest,
} from "./contractForm";
import "./contracts.css";
import "./contractPages.css";

const today = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const money = (value) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
const displayDate = (value) =>
  value ? value.split("-").reverse().join("/") : "—";
const initials = (name) => {
  if (!name) return "?";
  const words = name.trim().split(/\s+/);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
};
const statusText = {
  Draft: "Bản nháp",
  PendingTenantConfirmation: "Chờ người thuê xác nhận",
  PendingOperatorConfirmation: "Chờ chủ trọ đối ký",
  PendingStart: "Chờ ngày bắt đầu",
  PendingCancelSettlement: "Chờ xử lý hủy & cọc",
  Active: "Đang hiệu lực",
  PendingMoveOut: "Chờ bàn giao",
  PendingSettlement: "Chờ tất toán",
  Expired: "Hết hạn",
  Terminated: "Đã kết thúc",
  Cancelled: "Đã hủy",
};
const PENDING_STATUSES = [
  "Draft",
  "PendingTenantConfirmation",
  "PendingOperatorConfirmation",
  "PendingStart",
  "PendingCancelSettlement",
];
const daysUntil = (dateStr) => {
  if (!dateStr) return null;
  const now = new Date(`${today()}T00:00:00`);
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  return Math.round((target - now) / 86400000);
};
const isExpiringSoon = (contract) => {
  if (contract?.status !== "Active" || !contract.endDate) return false;
  const diff = daysUntil(contract.endDate);
  return diff !== null && diff >= 0 && diff <= 30;
};
const isUpcoming = (contract) =>
  contract?.status === "PendingStart" ||
  (contract?.status === "Active" && contract.startDate > today());
const needsSettlement = (contract) =>
  ["PendingSettlement", "Expired", "Terminated"].includes(contract?.status) &&
  (Number(contract.outstandingAmount) > 0 ||
    Number(contract.depositHeld) > 0 ||
    contract.hasDraftInvoices ||
    !contract.hasSettlement);
const settlementReasons = (contract) => {
  const parts = [];
  if (Number(contract.outstandingAmount) > 0) {
    parts.push(`Còn nợ ${money(contract.outstandingAmount)}`);
  }
  if (Number(contract.depositHeld) > 0) {
    parts.push(`Giữ cọc ${money(contract.depositHeld)}`);
  }
  if (contract.hasDraftInvoices) {
    parts.push("Có hóa đơn nháp");
  }
  return parts.length ? parts.join(" · ") : "Chưa tất toán";
};
const errorText = (error) =>
  error?.message || "Không thể thực hiện thao tác. Vui lòng thử lại.";
const newForm = () => ({
  roomId: "",
  startDate: today(),
  endMonth: "",
  monthlyRent: "",
  depositAmount: "0",
  depositPaymentStatus: "Unpaid",
  depositPaymentMethod: "Cash",
  paymentDueDay: "5",
  tenantId: "",
  tenancyMode: "CoTenancy",
  additionalTenantIds: [],
  roomServices: [],
  servicesConfirmed: false,
  note: "",
});
const routeTo = (navigate, path) => navigate(`landlord/contracts${path}`);

async function allTenants(signal) {
  const result = [];
  for (let page = 1; ; page += 1) {
    const response = await getLandlordTenants(
      { page, pageSize: 100 },
      { signal },
    );
    result.push(...(response.data || []));
    if (
      result.length >= (response.meta?.total ?? result.length) ||
      !response.data?.length
    )
      return result;
  }
}

function DatePicker({ value, onChange, min }) {
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(displayDate(value));
  const [month, setMonth] = useState(value?.slice(0, 7) || today().slice(0, 7));
  useEffect(() => {
    setManual(displayDate(value));
    if (value) setMonth(value.slice(0, 7));
  }, [value]);
  const [year, mm] = month.split("-").map(Number);
  const firstWeekday = (new Date(year, mm - 1, 1).getDay() + 6) % 7;
  const days = new Date(year, mm, 0).getDate();
  const monthLabel = new Intl.DateTimeFormat("vi-VN", {
    month: "long",
    year: "numeric",
  }).format(new Date(year, mm - 1, 1));
  function shift(amount) {
    const next = new Date(year, mm - 1 + amount, 1);
    setMonth(
      `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`,
    );
  }
  function commitManual() {
    const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(manual.trim());
    if (!match) {
      setManual(displayDate(value));
      return;
    }
    const iso = `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
    const check = new Date(`${iso}T12:00:00`);
    if (
      Number.isNaN(check.getTime()) ||
      check.getDate() !== Number(match[1]) ||
      check.getMonth() + 1 !== Number(match[2]) ||
      (min && iso < min)
    ) {
      setManual(displayDate(value));
      return;
    }
    onChange(iso);
  }
  return (
    <div className="ct-date">
      <div className="ct-date-input">
        <input
          aria-label="Ngày, định dạng ngày/tháng/năm"
          value={manual}
          onChange={(event) => setManual(event.target.value)}
          onBlur={commitManual}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitManual();
              setOpen(false);
            }
          }}
          placeholder="dd/mm/yyyy"
        />
        <button
          type="button"
          aria-label="Mở lịch"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <CalendarDays size={18} />
        </button>
      </div>
      {open && (
        <div
          className="ct-calendar"
          role="group"
          aria-label="Chọn ngày bắt đầu"
        >
          <div className="ct-calendar-head">
            <button
              type="button"
              aria-label="Tháng trước"
              onClick={() => shift(-1)}
            >
              <ChevronLeft size={17} />
            </button>
            <strong>{monthLabel}</strong>
            <button
              type="button"
              aria-label="Tháng sau"
              onClick={() => shift(1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="ct-calendar-grid">
            {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((label) => (
              <span key={label}>{label}</span>
            ))}
            {Array.from({ length: firstWeekday }, (_, index) => (
              <span key={`empty-${index}`} />
            ))}
            {Array.from({ length: days }, (_, index) => {
              const iso = `${month}-${String(index + 1).padStart(2, "0")}`;
              return (
                <button
                  key={iso}
                  type="button"
                  aria-label={displayDate(iso)}
                  aria-pressed={value === iso}
                  disabled={Boolean(min && iso < min)}
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                >
                  {index + 1}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="ct-calendar-today"
            disabled={Boolean(min && today() < min)}
            onClick={() => {
              onChange(today());
              setOpen(false);
            }}
          >
            Hôm nay
          </button>
        </div>
      )}
    </div>
  );
}

function MonthPicker({ value, min, onChange }) {
  const currentYear = Number(today().slice(0, 4));
  const minYear = Number(min?.slice(0, 4) || currentYear);
  const [year, setYear] = useState(() => Number(value?.slice(0, 4) || minYear));
  const month = value?.slice(5, 7) || "";
  useEffect(() => {
    if (value) setYear(Number(value.slice(0, 4)));
    else setYear((previous) => Math.max(previous, minYear));
  }, [value, minYear]);
  const startYear = Math.min(minYear, year);
  const endYear = Math.min(9999, Math.max(minYear + 15, year));
  const years = Array.from(
    { length: endYear - startYear + 1 },
    (_, index) => startYear + index,
  );
  return (
    <div className="ct-month">
      <select
        aria-label="Tháng kết thúc"
        value={month}
        onChange={(event) =>
          onChange(event.target.value ? `${year}-${event.target.value}` : "")
        }
      >
        <option value="">Chọn tháng</option>
        {Array.from({ length: 12 }, (_, index) =>
          String(index + 1).padStart(2, "0"),
        ).map((item) => (
          <option
            key={item}
            value={item}
            disabled={Boolean(min && `${year}-${item}` < min)}
          >
            Tháng {Number(item)}
          </option>
        ))}
      </select>
      <select
        aria-label="Năm kết thúc"
        value={year}
        onChange={(event) => {
          const next = Number(event.target.value);
          setYear(next);
          onChange(
            month && (!min || `${next}-${month}` >= min)
              ? `${next}-${month}`
              : "",
          );
        }}
      >
        {years.map((item) => (
          <option key={item} value={item} disabled={item < minYear}>
            {item}
          </option>
        ))}
      </select>
    </div>
  );
}

function Status({ contract }) {
  const upcoming = isUpcoming(contract);
  // console.log(contract);
  return (
    <span
      className={`ct-status ct-status--${upcoming ? "upcoming" : contract?.status?.toLowerCase()}`}
    >
      {upcoming
        ? "Sắp bắt đầu"
        : statusText[contract?.status] || contract?.status}
    </span>
  );
}
function Back({ navigate }) {
  return (
    <button
      className="ct-back"
      type="button"
      onClick={() => routeTo(navigate, "")}
    >
      <ArrowLeft size={17} /> Danh sách hợp đồng
    </button>
  );
}
function RoomLabel({ room, rows, property }) {
  const row = rows.find((item) => item.id === room?.rowId);
  return (
    <>
      {room?.roomNumber || "—"}
      {room?.roomName && ` · ${room.roomName}`} ·{" "}
      {row ? `Dãy ${row.code || row.name}` : "Chưa có dãy"} ·{" "}
      {room?.floor == null
        ? "Chưa có tầng"
        : room.floor === 0
          ? "Tầng trệt"
          : `Tầng ${room.floor}`}
      {property && ` · ${property.name}`}
    </>
  );
}

export default function LandlordContracts(props) {
  const [first, second, third] = props.routeParts || [];
  if (first && first !== "new" && second && third === "settlement") {
    return (
      <EarlyExitSettlementPage
        propertyId={first}
        contractId={second}
        navigate={props.navigate}
        notify={props.notify}
      />
    );
  }
  return <LandlordContractsView {...props} />;
}

function LandlordContractsView({ notify, navigate, routeParts = [] }) {
  const { reportNotFound } = useNotFound();
  const [first, second, third] = routeParts;
  const mode =
    first === "new"
      ? "new"
      : second
        ? third === "edit"
          ? "edit"
          : "detail"
        : "list";
  const routePropertyId =
    mode === "new" ? second : mode === "list" ? "" : first;
  const routeRoomId = mode === "new" ? third : "";
  const contractId = mode === "detail" || mode === "edit" ? second : "";
  const [properties, setProperties] = useState([]);
  const [propertyId, setPropertyId] = useState(routePropertyId || "");
  const [rooms, setRooms] = useState([]);
  const [rows, setRows] = useState([]);
  const [contracts, setContracts] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [serviceCatalog, setServiceCatalog] = useState([]);
  const [roomServiceLoading, setRoomServiceLoading] = useState(false);
  const [serviceLoadError, setServiceLoadError] = useState("");
  const [showAddTenant, setShowAddTenant] = useState(false);
  const [detail, setDetail] = useState(null);
  const [depositInvoice, setDepositInvoice] = useState(null);
  const [depositInvoiceLoading, setDepositInvoiceLoading] = useState(false);
  const [depositInvoiceError, setDepositInvoiceError] = useState(false);
  const [depositRevision, setDepositRevision] = useState(0);
  const [startExitOpen, setStartExitOpen] = useState(false);
  const [cancelDepositOpen, setCancelDepositOpen] = useState(false);
  const [servicesModalOpen, setServicesModalOpen] = useState(false);
  const [form, setForm] = useState(newForm);
  const [contractFiles, setContractFiles] = useState([]);
  const [roomSearch, setRoomSearch] = useState("");
  const [roomRow, setRoomRow] = useState("");
  const [roomFloor, setRoomFloor] = useState("");
  const [tenantSearch, setTenantSearch] = useState("");
  const [lookupPhone, setLookupPhone] = useState("");
  const [lookupCitizenId, setLookupCitizenId] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [lookedUpTenants, setLookedUpTenants] = useState([]);
  const [showLookupBox, setShowLookupBox] = useState(false);
  const [extraTenantId, setExtraTenantId] = useState("");
  const [extraTenantRole, setExtraTenantRole] = useState("ContractParty");
  const [extraJoinDate, setExtraJoinDate] = useState(today);
  const [addTenantStep, setAddTenantStep] = useState("select");
  const [showDetailLookup, setShowDetailLookup] = useState(false);
  const [detailLookupPhone, setDetailLookupPhone] = useState("");
  const [detailLookupCitizenId, setDetailLookupCitizenId] = useState("");
  const [detailLookupBusy, setDetailLookupBusy] = useState(false);
  const [detailLookupError, setDetailLookupError] = useState("");
  const [confirmCancelMemberId, setConfirmCancelMemberId] = useState("");
  const [confirmToast, setConfirmToast] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [contractSearch, setContractSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [listPage, setListPage] = useState(1);
  const [listPageSize, setListPageSize] = useState(10);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [conflictingContract, setConflictingContract] = useState(null);

  useEffect(() => {
    setConfirmToast(null);
    setConfirmCancelMemberId("");
    setCancelDepositOpen(false);
  }, [contractId, mode]);
  useEffect(() => {
    if (!confirmToast) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !busy) setConfirmToast(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmToast, busy]);

  useEffect(() => {
    setPropertyId(routePropertyId || "");
  }, [routePropertyId]);
  useEffect(() => {
    const controller = new AbortController();
    billingApi
      .properties(controller.signal)
      .then((response) => {
        const items = response.data || [];
        setProperties(items);
        setPropertyId((current) => current || items[0]?.id || "");
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(errorText(cause));
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!propertyId) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      billingApi.rooms(propertyId, controller.signal),
      listRoomRows(propertyId),
      contractApi.list(propertyId, controller.signal),
      mode !== "list" ? allTenants(controller.signal) : Promise.resolve([]),
    ])
      .then(([roomResponse, roomRows, contractResponse, tenantItems]) => {
        if (controller.signal.aborted) return;
        setRooms(roomResponse.data || []);
        setRows(roomRows || []);
        setContracts(contractResponse.data || []);
        setTenants(tenantItems);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(errorText(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [propertyId, mode]);
  useEffect(() => {
    if (!propertyId || mode !== "new") return;
    const controller = new AbortController();
    setServiceLoadError("");
    billingApi
      .propertyServices(propertyId, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setServiceCatalog(items || []);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setServiceLoadError(errorText(cause));
      });
    return () => controller.abort();
  }, [propertyId, mode]);
  useEffect(() => {
    if (!propertyId || !form.roomId || mode !== "new") return;
    const controller = new AbortController();
    setServiceLoadError("");
    setRoomServiceLoading(true);
    billingApi
      .roomServices(propertyId, form.roomId, controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        const selected = (items || []).filter(
          (item) =>
            item.startDate <= form.startDate &&
            (!item.endDate || item.endDate >= form.startDate),
        );
        setForm((current) => ({
          ...current,
          roomServices: selected.map((item) => ({
            serviceId: item.serviceId,
            quantity: String(item.quantity),
            customPrice:
              item.customPrice == null ? "" : String(item.customPrice),
          })),
          servicesConfirmed: false,
        }));
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setServiceLoadError(errorText(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setRoomServiceLoading(false);
      });
    return () => controller.abort();
  }, [propertyId, form.roomId, form.startDate, mode]);
  useEffect(() => {
    if (!propertyId || !contractId) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    contractApi
      .detail(propertyId, contractId, controller.signal)
      .then((item) => {
        if (!controller.signal.aborted) {
          setDetail(item);
          setEditForm({
            startDate: item.startDate,
            endMonth: item.endDate?.slice(0, 7) || "",
            monthlyRent: String(item.monthlyRent),
            depositAmount: String(item.depositAmount),
            paymentDueDay: String(item.paymentDueDay || ""),
            tenancyMode: item.tenancyMode || "CoTenancy",
            note: item.note || "",
          });
          setExtraJoinDate(item.startDate > today() ? item.startDate : today());
        }
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        if (isNotFoundError(cause)) {
          reportNotFound({
            title: "Không tìm thấy hợp đồng",
            description:
              cause?.message ||
              "Hợp đồng không tồn tại, đã bị xóa hoặc bạn không có quyền truy cập.",
            backLabel: "Về danh sách hợp đồng",
            backPath: "landlord/contracts",
          });
          return;
        }
        setError(errorText(cause));
      });
    return () => controller.abort();
  }, [propertyId, contractId]);
  useEffect(() => {
    if (!contractId || !detail || Number(detail.depositAmount) <= 0) {
      setDepositInvoice(null);
      return;
    }
    const controller = new AbortController();
    setDepositInvoiceLoading(true);
    setDepositInvoiceError(false);
    setDepositInvoice(null);
    billingApi
      .depositInvoice(contractId, controller.signal)
      .then((invoice) => {
        if (!controller.signal.aborted) setDepositInvoice(invoice);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setDepositInvoiceError(true);
          setError(errorText(cause));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setDepositInvoiceLoading(false);
      });
    return () => controller.abort();
  }, [contractId, detail?.depositAmount, depositRevision]);
  useEffect(() => {
    setForm((current) => ({
      ...current,
      roomId: routeRoomId || current.roomId,
    }));
  }, [routeRoomId]);
  useEffect(() => {
    if (!routeRoomId || !rooms.length) return;
    const routeRoom = rooms.find((item) => item.id === routeRoomId);
    if (routeRoom)
      setForm((current) => ({
        ...current,
        roomId: routeRoomId,
        monthlyRent: current.monthlyRent || String(routeRoom.basePrice || 0),
      }));
  }, [routeRoomId, rooms]);

  const property = properties.find((item) => item.id === propertyId);
  const chosenRoom = rooms.find((item) => item.id === form.roomId);
  const detailRoom = rooms.find((item) => item.id === detail?.roomId);
  const matchingRooms = useMemo(
    () =>
      rooms.filter(
        (room) =>
          room.status === "Available" &&
          (!roomRow || room.rowId === roomRow) &&
          (!roomFloor || String(room.floor) === roomFloor) &&
          `${room.roomNumber} ${room.roomName || ""}`
            .toLocaleLowerCase("vi-VN")
            .includes(roomSearch.trim().toLocaleLowerCase("vi-VN")),
      ),
    [rooms, roomRow, roomFloor, roomSearch],
  );
  const allAvailableTenants = useMemo(() => {
    const map = new Map();
    for (const t of lookedUpTenants) {
      map.set(t.id, t);
    }
    for (const t of tenants) {
      if (!map.has(t.id)) map.set(t.id, t);
    }
    return Array.from(map.values());
  }, [lookedUpTenants, tenants]);
  const matchingTenants = useMemo(
    () =>
      allAvailableTenants.filter(
        (item) =>
          !tenantSearch.trim() ||
          `${item.fullName} ${item.email || ""} ${item.phoneNumber || ""} ${item.citizenId || ""}`
            .toLocaleLowerCase("vi-VN")
            .includes(tenantSearch.trim().toLocaleLowerCase("vi-VN")),
      ),
    [allAvailableTenants, tenantSearch],
  );
  const chosenTenant = allAvailableTenants.find(
    (item) => item.id === form.tenantId,
  );
  const extraTenant = allAvailableTenants.find(
    (item) => item.id === extraTenantId,
  );
  const alreadyInContract = (item) =>
    item &&
    detail?.tenants?.some(
      (tenant) =>
        !tenant.leaveDate &&
        (tenant.tenantId === item.id ||
          (item.userId && tenant.userId === item.userId)),
    );
  const familyMode = form.tenancyMode === "PrimaryTenantWithFamily";
  const selectedAdditional = allAvailableTenants.filter((item) =>
    form.additionalTenantIds.includes(item.id),
  );
  const selectedMembers = [chosenTenant, ...selectedAdditional].filter(Boolean);
  const availableCandidates =
    mode === "new"
      ? matchingTenants
          .filter(
            (item) =>
              !selectedMembers.some(
                (member) =>
                  member.id === item.id ||
                  (item.userId && member.userId === item.userId),
              ),
          )
          .slice(0, 20)
      : [];

  const sortedTenantCandidates = useMemo(() => {
    const source = mode === "new" ? lookedUpTenants : matchingTenants;
    return [...source].sort((a, b) => {
      const aSelected =
        a.id === form.tenantId || form.additionalTenantIds.includes(a.id);
      const bSelected =
        b.id === form.tenantId || form.additionalTenantIds.includes(b.id);
      if (aSelected && !bSelected) return -1;
      if (!aSelected && bSelected) return 1;
      if (aSelected && bSelected) {
        if (a.id === form.tenantId) return -1;
        if (b.id === form.tenantId) return 1;
      }
      return (a.fullName || "").localeCompare(b.fullName || "", "vi");
    });
  }, [
    mode,
    lookedUpTenants,
    matchingTenants,
    form.tenantId,
    form.additionalTenantIds,
  ]);

  const detailFamilyMode = detail?.tenancyMode === "PrimaryTenantWithFamily";
  const detailHasParty = detail?.tenants?.some(
    (item) => !item.leaveDate && item.role === "ContractParty",
  );
  const detailMemberSummary = summarizeContractMembers(detail);
  const detailAtCapacity = Boolean(
    detailRoom?.maxOccupants &&
    detailMemberSummary.activeSlotCount >= detailRoom.maxOccupants,
  );
  const roomNumberOf = (item) =>
    item.roomNumber ||
    rooms.find((room) => room.id === item.roomId)?.roomNumber ||
    "—";
  const activeCount = contracts.filter(
    (item) => item.status === "Active",
  ).length;
  const pendingCount = contracts.filter((item) =>
    PENDING_STATUSES.includes(item.status),
  ).length;
  const expiringOrMoveOutCount = contracts.filter(
    (item) => isExpiringSoon(item) || item.status === "PendingMoveOut",
  ).length;
  const pendingSettlementCount = contracts.filter(
    (item) => item.status === "PendingSettlement",
  ).length;
  const alertContracts = contracts.filter(needsSettlement);
  const matchesFilter = (item) => {
    if (filter === "all") return true;
    if (filter === "active") return item.status === "Active";
    if (filter === "pending") return PENDING_STATUSES.includes(item.status);
    if (filter === "expiring")
      return isExpiringSoon(item) || item.status === "PendingMoveOut";
    if (filter === "settlement") return needsSettlement(item);
    return item.status === filter;
  };
  const shownContracts = contracts
    .filter(
      (item) =>
        matchesFilter(item) &&
        `${item.contractCode} ${roomNumberOf(item)} ${item.tenants?.map((tenant) => tenant.fullName).join(" ") || ""}`
          .toLocaleLowerCase("vi-VN")
          .includes(contractSearch.trim().toLocaleLowerCase("vi-VN")),
    )
    .slice()
    .sort((a, b) => {
      if (sortBy === "room") {
        return String(roomNumberOf(a)).localeCompare(
          String(roomNumberOf(b)),
          "vi",
          { numeric: true },
        );
      }
      if (sortBy === "expiring") {
        if (!a.endDate && !b.endDate) return 0;
        if (!a.endDate) return 1;
        if (!b.endDate) return -1;
        return a.endDate.localeCompare(b.endDate);
      }
      return (b.startDate || "").localeCompare(a.startDate || "");
    });
  useEffect(() => {
    setListPage(1);
  }, [propertyId, filter, contractSearch, sortBy, listPageSize]);
  const totalContractPages = Math.max(
    1,
    Math.ceil(shownContracts.length / listPageSize),
  );
  const safeListPage = Math.min(listPage, totalContractPages);
  const pageStartIndex = (safeListPage - 1) * listPageSize;
  const pagedContracts = shownContracts.slice(
    pageStartIndex,
    pageStartIndex + listPageSize,
  );
  const pageStart = shownContracts.length ? pageStartIndex + 1 : 0;
  const pageEnd = Math.min(
    pageStartIndex + listPageSize,
    shownContracts.length,
  );
  const paginationPages = useMemo(() => {
    if (totalContractPages <= 7) {
      return Array.from({ length: totalContractPages }, (_, idx) => idx + 1);
    }
    const pages = [1];
    const start = Math.max(2, safeListPage - 1);
    const end = Math.min(totalContractPages - 1, safeListPage + 1);
    if (start > 2) pages.push("ellipsis-left");
    for (let p = start; p <= end; p += 1) pages.push(p);
    if (end < totalContractPages - 1) pages.push("ellipsis-right");
    pages.push(totalContractPages);
    return pages;
  }, [safeListPage, totalContractPages]);
  const patchForm = (key, value) =>
    setForm((current) => ({ ...current, [key]: value }));

  const toggleTenant = (id) => {
    setForm((current) => {
      const isRep = current.tenantId === id;
      const isAdditional = current.additionalTenantIds.includes(id);
      const isSelected = isRep || isAdditional;

      if (isSelected) {
        if (isRep) {
          // Representative removed: promote first remaining tenant as representative
          const nextRep = current.additionalTenantIds[0] || "";
          const nextAdditional = current.additionalTenantIds.slice(1);
          return {
            ...current,
            tenantId: nextRep,
            additionalTenantIds: nextAdditional,
          };
        } else {
          return {
            ...current,
            additionalTenantIds: current.additionalTenantIds.filter(
              (x) => x !== id,
            ),
          };
        }
      } else {
        // Selecting: If no representative yet, this FIRST one becomes representative!
        if (!current.tenantId) {
          return {
            ...current,
            tenantId: id,
          };
        } else {
          return {
            ...current,
            additionalTenantIds: current.additionalTenantIds.includes(id)
              ? current.additionalTenantIds
              : [...current.additionalTenantIds, id],
          };
        }
      }
    });
  };

  const designateRepresentative = (id) => {
    setForm((current) => {
      if (current.tenantId === id) return current;

      const allSelected = [
        current.tenantId,
        ...current.additionalTenantIds,
      ].filter(Boolean);

      // Make `id` the representative, all others become additional
      const nextAdditional = allSelected.filter((x) => x !== id);
      return {
        ...current,
        tenantId: id,
        additionalTenantIds: nextAdditional,
      };
    });
  };

  const addMember = (id) => {
    toggleTenant(id);
  };

  const removeMember = (id) => {
    toggleTenant(id);
  };

  const setRepresentative = (id, checked) => {
    if (checked) {
      designateRepresentative(id);
    } else {
      setForm((current) => {
        if (current.tenantId !== id) return current;
        const nextRep = current.additionalTenantIds[0] || "";
        const nextAdditional = current.additionalTenantIds.slice(1);
        return {
          ...current,
          tenantId: nextRep,
          additionalTenantIds: nextAdditional,
        };
      });
    }
  };

  const handleLookupAndAdd = async () => {
    setLookupBusy(true);
    setLookupError("");
    try {
      const res = await lookupTenantExact({
        propertyId: propertyId || null,
        phoneNumber: lookupPhone.trim(),
        citizenId: lookupCitizenId.trim(),
      });
      const acc = res?.data;
      if (acc?.userId) {
        const entry = {
          id: `user:${acc.userId}`,
          userId: acc.userId,
          fullName: acc.fullName || acc.userName || "Người thuê",
          phoneNumber: acc.phoneNumber,
          email: acc.email,
          citizenId: acc.citizenId || lookupCitizenId.trim(),
          identityVerificationStatus: acc.identityVerificationStatus,
          isLookupAccount: true,
        };
        if (selectedMembers.some((item) => item.userId === entry.userId)) {
          setLookupError("Người thuê này đã được chọn trong hợp đồng.");
          return;
        }
        if (chosenRoom && selectedMembers.length >= chosenRoom.maxOccupants) {
          setLookupError("Phòng đã đủ số người theo sức chứa.");
          return;
        }
        setLookedUpTenants((cur) => [
          entry,
          ...cur.filter((x) => x.id !== entry.id),
        ]);
        toggleTenant(entry.id);
        setLookupPhone("");
        setLookupCitizenId("");
      }
    } catch (err) {
      setLookupError(
        err.message || "Không tìm thấy tài khoản khớp SĐT và CCCD.",
      );
    } finally {
      setLookupBusy(false);
    }
  };

  const handleDetailLookup = async () => {
    setDetailLookupBusy(true);
    setDetailLookupError("");
    try {
      const res = await lookupTenantExact({
        propertyId: propertyId || null,
        phoneNumber: detailLookupPhone.trim(),
        citizenId: detailLookupCitizenId.trim(),
      });
      const acc = res?.data;
      if (acc?.userId) {
        const entry = {
          id: `user:${acc.userId}`,
          userId: acc.userId,
          fullName: acc.fullName || acc.userName || "Người thuê",
          phoneNumber: acc.phoneNumber,
          email: acc.email,
          citizenId: acc.citizenId || detailLookupCitizenId.trim(),
          identityVerificationStatus: acc.identityVerificationStatus,
          isLookupAccount: true,
        };
        if (alreadyInContract(entry)) {
          setDetailLookupError(
            "Người thuê này đã có trong hợp đồng hoặc đang chờ xác nhận.",
          );
          return;
        }
        setLookedUpTenants((cur) => [
          entry,
          ...cur.filter((x) => x.id !== entry.id && x.userId !== entry.userId),
        ]);
        setExtraTenantId(entry.id);
        setDetailLookupPhone("");
        setDetailLookupCitizenId("");
        setShowDetailLookup(false);
      }
    } catch (err) {
      setDetailLookupError(
        err.message || "Không tìm thấy tài khoản khớp SĐT và CCCD.",
      );
    } finally {
      setDetailLookupBusy(false);
    }
  };

  const footerErrorRef = useRef(null);

  const reportError = (message, conflict = null) => {
    setError(message);
    setConflictingContract(conflict);
    setTimeout(() => {
      footerErrorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }, 50);
  };

  async function create(event) {
    event.preventDefault();
    if (busy) return;
    if (!chosenRoom) {
      reportError("Vui lòng chọn một phòng còn trống ở Bước 1 trước khi lưu.");
      return;
    }
    if (!form.startDate) {
      reportError("Vui lòng chọn Ngày bắt đầu hợp đồng ở Bước 2.");
      return;
    }
    if (form.startDate < today()) {
      reportError("Ngày bắt đầu hợp đồng không được trước hôm nay.");
      return;
    }
    if (!form.endMonth) {
      reportError("Vui lòng chọn Tháng kết thúc hợp đồng ở Bước 2.");
      return;
    }
    if (form.endMonth < form.startDate.slice(0, 7)) {
      reportError("Tháng kết thúc phải từ tháng bắt đầu trở đi.");
      return;
    }
    if (!chosenTenant) {
      reportError(
        "Vui lòng chọn ít nhất một người thuê làm Người đứng tên đại diện ở Bước 3.",
      );
      return;
    }
    if (selectedMembers.length > chosenRoom.maxOccupants) {
      reportError(
        `Số người được chọn (${selectedMembers.length}) vượt quá sức chứa tối đa của phòng (${chosenRoom.maxOccupants} người).`,
      );
      return;
    }
    if (selectedMembers.some((item) => !item.userId)) {
      reportError(
        "Mỗi người được mời cần có tài khoản để tự xác nhận tham gia hợp đồng.",
      );
      return;
    }
    const fileProblem = validateContractFiles(contractFiles);
    if (fileProblem) {
      reportError(fileProblem);
      return;
    }
    if (roomServiceLoading) {
      reportError(
        "Đang tải danh mục dịch vụ của phòng, vui lòng đợi trong giây lát.",
      );
      return;
    }
    if (serviceLoadError) {
      reportError("Không thể tải danh mục dịch vụ phòng: " + serviceLoadError);
      return;
    }
    if (
      form.roomServices.some(
        (item) =>
          !Number.isFinite(Number(item.quantity)) ||
          Number(item.quantity) <= 0 ||
          (item.customPrice !== "" &&
            (!Number.isFinite(Number(item.customPrice)) ||
              Number(item.customPrice) < 0)),
      )
    ) {
      reportError("Số lượng hoặc đơn giá dịch vụ không hợp lệ ở Bước 4.");
      return;
    }
    if (!form.servicesConfirmed) {
      reportError(
        "Vui lòng tích chọn xác nhận đã kiểm tra cấu hình dịch vụ phòng trước khi lưu.",
      );
      return;
    }
    setBusy(true);
    setError("");
    setConflictingContract(null);
    let rentalNotice = "";
    try {
      const { data } = await contractApi.list(propertyId);
      const occupied = occupiedRoomsByMember(
        data || [],
        selectedMembers,
        today(),
      );
      if (occupied.length) {
        rentalNotice = occupied
          .map(
            ({ name, rooms }) =>
              `Lưu ý: ${name} đang thuê ${rooms.length} phòng trong khu này (${rooms.join(", ")}).`,
          )
          .join("\n");
      }
    } catch {
      rentalNotice =
        "Lưu ý: Chưa kiểm tra được phòng đang thuê của các thành viên trong khu này.";
    } finally {
      setBusy(false);
    }

    const summary = `Phòng ${chosenRoom.roomNumber} · ${displayDate(form.startDate)} – ${displayDate(endOfMonth(form.endMonth))} · Thuê ${money(form.monthlyRent)}/tháng · Cọc ${money(form.depositAmount)} · ${selectedMembers.length} người tham gia.`;
    const depositNote =
      Number(form.depositAmount) > 0
        ? "\nHệ thống sẽ tự động phát hành hóa đơn tiền cọc khi lưu."
        : "";
    setConfirmToast({
      tone: "primary",
      title: "Xác nhận tạo hợp đồng",
      message: `${summary}${depositNote}${rentalNotice ? `\n\n${rentalNotice}` : ""}`,
      confirmLabel: "Xác nhận tạo hợp đồng",
      cancelLabel: "Kiểm tra lại",
      onConfirm: executeCreate,
    });
  }

  async function executeCreate() {
    if (busy || !chosenRoom) return;
    setBusy(true);
    setError("");
    setConflictingContract(null);
    try {
      // The API still requires ContractCode. Generate it without asking the landlord to enter it.
      const code =
        `HD-${chosenRoom.roomNumber.replace(/[^a-zA-Z0-9]/g, "").toUpperCase()}-${form.startDate.slice(0, 4)}-${Date.now().toString(36).toUpperCase()}`.slice(
          0,
          50,
        );
      const depositPaid =
        Number(form.depositAmount) > 0 && form.depositPaymentStatus === "Paid";
      const created = await contractApi.create(propertyId, {
        roomId: form.roomId,
        contractCode: code,
        startDate: form.startDate,
        endDate: endOfMonth(form.endMonth),
        monthlyRent: Number(form.monthlyRent),
        depositAmount: Number(form.depositAmount),
        depositPaymentStatus: depositPaid ? "Paid" : "Unpaid",
        depositPaymentMethod: depositPaid ? form.depositPaymentMethod : null,
        paymentDueDay: form.paymentDueDay ? Number(form.paymentDueDay) : null,
        note: form.note.trim() || null,
        tenancyMode: form.tenancyMode,
        members: toCreateContractMembers(selectedMembers, familyMode),
        roomServices: form.roomServices.map((item) => ({
          serviceId: item.serviceId,
          quantity: Number(item.quantity),
          customPrice:
            item.customPrice === "" ? null : Number(item.customPrice),
        })),
      });
      try {
        for (const file of contractFiles)
          await contractApi.uploadDocument(propertyId, created.id, file);
      } catch (cause) {
        notify?.(
          `Đã tạo bản nháp, nhưng chưa tải đủ tệp hợp đồng: ${errorText(cause)}. Bạn có thể tải tiếp trong chi tiết hợp đồng.`,
        );
        routeTo(navigate, `/${propertyId}/${created.id}`);
        return;
      }
      notify?.(
        created.depositInvoiceId
          ? "Đã tạo hợp đồng và phát hành hóa đơn cọc."
          : "Đã tạo hợp đồng nháp.",
      );
      if (created.depositInvoiceId)
        navigate(`landlord/billing/${created.depositInvoiceId}`);
      else routeTo(navigate, `/${propertyId}/${created.id}`);
    } catch (cause) {
      const conflict =
        cause?.details?.code === "CONTRACT_PERIOD_OVERLAP"
          ? cause.details.conflictingContract
          : null;
      reportError(
        conflict
          ? `Thời gian thuê trùng với hợp đồng ${conflict.code} (${displayDate(conflict.startDate)}–${displayDate(conflict.endDate)}).`
          : errorText(cause),
        conflict,
      );
    } finally {
      setBusy(false);
    }
  }

  async function run(action, message) {
    setBusy(true);
    setError("");
    try {
      await action();
      setDetail(await contractApi.detail(propertyId, contractId));
      setDepositRevision((value) => value + 1);
      notify?.(message);
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(sendOfferAfterSave = false) {
    if (busy || !detail || !editForm) return;
    if (!canEditContractTerms(detail)) {
      reportError("Chỉ có thể chỉnh sửa hợp đồng trước khi kích hoạt.");
      return;
    }
    if (!editForm.startDate) {
      reportError("Vui lòng chọn Ngày bắt đầu hợp đồng.");
      return;
    }
    if (editForm.startDate < today()) {
      reportError("Ngày bắt đầu hợp đồng không được trước hôm nay.");
      return;
    }
    if (!editForm.endMonth) {
      reportError("Vui lòng chọn Tháng kết thúc hợp đồng.");
      return;
    }
    if (editForm.endMonth < editForm.startDate.slice(0, 7)) {
      reportError("Tháng kết thúc phải từ tháng bắt đầu trở đi.");
      return;
    }
    if (
      editForm.monthlyRent === "" ||
      !Number.isFinite(Number(editForm.monthlyRent)) ||
      Number(editForm.monthlyRent) < 0
    ) {
      reportError("Tiền thuê/tháng không hợp lệ.");
      return;
    }
    if (
      editForm.depositAmount === "" ||
      !Number.isFinite(Number(editForm.depositAmount)) ||
      Number(editForm.depositAmount) < 0
    ) {
      reportError("Tiền cọc không hợp lệ.");
      return;
    }
    const wasSent = detail.status !== "Draft";
    if (wasSent) {
      const hasConfirmed =
        detail.status === "PendingStart" ||
        detail.status === "PendingOperatorConfirmation";
      const prompt = sendOfferAfterSave
        ? hasConfirmed
          ? "Hợp đồng đã có người thuê xác nhận. Lưu và gửi lại lời mời sẽ hủy xác nhận cũ và yêu cầu người thuê xác nhận phiên bản mới. Tiếp tục?"
          : "Lưu thay đổi và gửi lại lời mời phiên bản mới cho người thuê?"
        : hasConfirmed
          ? "Hợp đồng đã có người thuê xác nhận. Lưu thay đổi sẽ hủy xác nhận cũ và đưa hợp đồng về bản nháp. Tiếp tục?"
          : "Lưu thay đổi sẽ thu hồi lời mời hiện tại về bản nháp. Tiếp tục?";
      if (!window.confirm(prompt)) return;
    }

    setBusy(true);
    setError("");
    setConflictingContract(null);
    try {
      const payload = toUpdateContractOfferRequest(editForm);
      await contractApi.update(propertyId, contractId, payload);

      if (sendOfferAfterSave) {
        try {
          await contractApi.sendOffer(propertyId, contractId);
          setDetail(await contractApi.detail(propertyId, contractId));
          setDepositRevision((value) => value + 1);
          notify?.(
            wasSent
              ? "Đã lưu thay đổi và gửi lại lời mời phiên bản mới cho người thuê."
              : "Đã lưu thay đổi và gửi lời mời cho người thuê.",
          );
          routeTo(navigate, `/${propertyId}/${contractId}`);
        } catch (sendCause) {
          setDetail(await contractApi.detail(propertyId, contractId));
          setDepositRevision((value) => value + 1);
          notify?.(
            `Đã lưu thay đổi về bản nháp, nhưng chưa gửi được lời mời: ${errorText(sendCause)}`,
          );
          routeTo(navigate, `/${propertyId}/${contractId}`);
        }
        return;
      }

      setDetail(await contractApi.detail(propertyId, contractId));
      setDepositRevision((value) => value + 1);
      notify?.(
        wasSent
          ? "Đã lưu thay đổi và đưa hợp đồng về bản nháp. Bạn có thể rà lại thành viên, dịch vụ, tệp đính kèm rồi gửi lại lời mời."
          : "Đã lưu thay đổi bản nháp hợp đồng.",
      );
      routeTo(navigate, `/${propertyId}/${contractId}`);
    } catch (cause) {
      const conflict =
        cause?.details?.code === "CONTRACT_PERIOD_OVERLAP"
          ? cause.details.conflictingContract
          : null;
      reportError(
        conflict
          ? `Thời gian thuê trùng với hợp đồng ${conflict.code} (${displayDate(conflict.startDate)}–${displayDate(conflict.endDate)}).`
          : errorText(cause),
        conflict,
      );
    } finally {
      setBusy(false);
    }
  }

  async function createLegacyDeposit() {
    setBusy(true);
    setError("");
    try {
      const invoice = await billingApi.createDeposit(contractId);
      notify?.("Đã tạo hóa đơn cọc nháp. Hãy kiểm tra rồi phát hành.");
      navigate(`landlord/billing/${invoice.id}`);
    } catch (cause) {
      setError(errorText(cause));
      setDepositRevision((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="contract-page ct-pages">
      {mode !== "list" && <Back navigate={navigate} />}
      {error && (
        <div className="contract-message contract-message--error" role="alert">
          {error}
          {(mode === "new" || mode === "edit") && conflictingContract && (
            <a
              href={`#/landlord/contracts/${propertyId}/${conflictingContract.id}`}
            >
              Xem hợp đồng {conflictingContract.code}
            </a>
          )}
        </div>
      )}
      {loading && (
        <p className="contract-loading" role="status">
          Đang tải dữ liệu…
        </p>
      )}
      {!loading && mode === "list" && (
        <>
          <header className="ct-page-head">
            <div>
              <span className="contract-eyebrow">QUẢN LÝ CHO THUÊ</span>
              <h1>Hợp đồng thuê</h1>
              <p>
                Theo dõi tình trạng hợp đồng, ký duyệt và tất toán theo khu trọ.
              </p>
            </div>
            <div className="ct-head-actions">
              <label className="ct-property-select">
                <span>Khu trọ</span>
                <select
                  aria-label="Chọn khu trọ"
                  value={propertyId}
                  onChange={(event) => setPropertyId(event.target.value)}
                >
                  {properties.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="contract-button contract-button--primary"
                type="button"
                onClick={() => routeTo(navigate, "/new")}
              >
                <Plus size={17} /> Tạo hợp đồng
              </button>
            </div>
          </header>

          {/* 4 Thẻ KPI tương tác */}
          <section
            className="ct-kpi-grid"
            aria-label="Tổng quan trạng thái hợp đồng"
          >
            {[
              {
                key: "active",
                label: "Đang hiệu lực",
                count: activeCount,
                sub: "Hợp đồng đang thuê",
                tone: "green",
              },
              {
                key: "pending",
                label: "Chờ xử lý / Ký duyệt",
                count: pendingCount,
                sub: "Nháp và các hợp đồng đang chờ xử lý",
                tone: "blue",
              },
              {
                key: "expiring",
                label: "Sắp hết hạn / Bàn giao",
                count: expiringOrMoveOutCount,
                sub: "Hạn ≤ 30 ngày hoặc trả phòng",
                tone: "amber",
              },
              {
                key: "settlement",
                label: "Cần đối chiếu tất toán",
                count: alertContracts.length,
                sub: "Nợ, giữ cọc hoặc hóa đơn nháp",
                tone: "amber",
              },
            ].map((kpi) => {
              const selected = filter === kpi.key;
              return (
                <button
                  key={kpi.key}
                  type="button"
                  aria-pressed={selected}
                  className={`ct-kpi-card ct-kpi-card--${kpi.tone}${selected ? " is-active" : ""}`}
                  onClick={() =>
                    setFilter((cur) => (cur === kpi.key ? "all" : kpi.key))
                  }
                >
                  <span className="ct-kpi-card__label">{kpi.label}</span>
                  <strong className="ct-kpi-card__value">{kpi.count}</strong>
                  <small className="ct-kpi-card__sub">{kpi.sub}</small>
                </button>
              );
            })}
          </section>

          {/* Thanh lọc & Tìm kiếm hiện đại */}
          <div className="ct-filter-bar">
            <div
              className="ct-pill-tabs"
              role="tablist"
              aria-label="Nhóm trạng thái hợp đồng"
            >
              {[
                { key: "all", label: "Tất cả", count: contracts.length },
                { key: "active", label: "Đang hiệu lực", count: activeCount },
                { key: "pending", label: "Chờ xử lý", count: pendingCount },
                {
                  key: "PendingSettlement",
                  label: "Chờ tất toán",
                  count: pendingSettlementCount,
                },
                {
                  key: "settlement",
                  label: "Cần đối chiếu",
                  count: alertContracts.length,
                },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.key}
                  className={`ct-pill-tab${filter === tab.key ? " is-active" : ""}`}
                  onClick={() => setFilter(tab.key)}
                >
                  <span>{tab.label}</span>
                  <span className="ct-pill-count">{tab.count}</span>
                </button>
              ))}
            </div>

            <div className="ct-filter-controls">
              <div className="ct-search-box">
                <Search
                  size={16}
                  className="ct-search-box__icon"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Tìm hợp đồng"
                  placeholder="Tìm mã HĐ, số phòng, người thuê…"
                  value={contractSearch}
                  onChange={(event) => setContractSearch(event.target.value)}
                />
                {contractSearch && (
                  <button
                    type="button"
                    className="ct-search-clear"
                    aria-label="Xóa từ khóa tìm kiếm"
                    onClick={() => setContractSearch("")}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <select
                className="ct-select-control"
                aria-label="Lọc trạng thái chi tiết"
                value={
                  Object.prototype.hasOwnProperty.call(statusText, filter)
                    ? filter
                    : ""
                }
                onChange={(event) => setFilter(event.target.value || "all")}
              >
                <option value="">Trạng thái chi tiết…</option>
                {Object.entries(statusText).map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </select>

              <select
                className="ct-select-control"
                aria-label="Sắp xếp danh sách"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value)}
              >
                <option value="newest">Mới nhất</option>
                <option value="room">Theo số phòng</option>
                <option value="expiring">Sắp hết hạn</option>
              </select>
            </div>
          </div>

          <section className="ct-list" aria-label="Danh sách hợp đồng">
            {pagedContracts.length ? (
              pagedContracts.map((item) => {
                const roomNo = roomNumberOf(item);
                const sortedTenants = item.tenants || [];
                const primaryTenant =
                  sortedTenants.find((t) => t.isContactPerson) ||
                  sortedTenants[0];
                const extraCount = Math.max(0, sortedTenants.length - 1);
                const expDays = isExpiringSoon(item)
                  ? daysUntil(item.endDate)
                  : null;
                const upcoming = isUpcoming(item);
                const hasWarning = needsSettlement(item);

                return (
                  <button
                    className="ct-list-card"
                    key={item.id}
                    type="button"
                    onClick={() =>
                      routeTo(navigate, `/${propertyId}/${item.id}`)
                    }
                  >
                    {/* Cụm trái: Badge phòng + Mã HĐ + Người thuê */}
                    <div className="ct-card-left">
                      <span className="ct-room-badge">P.{roomNo}</span>
                      <div className="ct-card-identity">
                        <strong className="ct-card-code">
                          {item.contractCode}
                        </strong>
                        <span className="ct-card-tenants">
                          <Users size={14} aria-hidden="true" />
                          <span>
                            {primaryTenant
                              ? `${primaryTenant.fullName}${extraCount > 0 ? ` (+${extraCount})` : ""}`
                              : "Chưa có người thuê"}
                            {sortedTenants.length > 0
                              ? ` · ${sortedTenants.length} người`
                              : ""}
                          </span>
                        </span>
                      </div>
                    </div>

                    {/* Cụm giữa: Thời hạn + Tag phụ / Lý do đối chiếu */}
                    <div className="ct-card-mid">
                      <span className="ct-card-dates">
                        <CalendarDays size={14} aria-hidden="true" />
                        <span>
                          {displayDate(item.startDate)} –{" "}
                          {displayDate(item.endDate)}
                        </span>
                      </span>
                      <div className="ct-card-tags">
                        {upcoming && (
                          <span className="ct-subtag ct-subtag--amber">
                            Chưa đến ngày ở
                          </span>
                        )}
                        {expDays !== null && (
                          <span className="ct-subtag ct-subtag--amber">
                            {expDays === 0
                              ? "Hết hạn hôm nay"
                              : `Sắp hết hạn · còn ${expDays} ngày`}
                          </span>
                        )}
                        {hasWarning && (
                          <span className="ct-list-warning">
                            {settlementReasons(item)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Cụm phải: Trạng thái + Giá thuê + Tiền cọc + Chevron */}
                    <div className="ct-card-right">
                      <div className="ct-card-status-wrap">
                        <Status contract={item} />
                      </div>
                      <div className="ct-card-money">
                        <strong>
                          {money(item.monthlyRent)}
                          <small>/tháng</small>
                        </strong>
                        {Number(item.depositAmount) > 0 && (
                          <span>Cọc {money(item.depositAmount)}</span>
                        )}
                      </div>
                      <ChevronRight
                        className="ct-card-chevron"
                        size={18}
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="contract-empty">
                <FileText size={28} />
                <strong>
                  {contracts.length
                    ? "Không tìm thấy hợp đồng phù hợp"
                    : "Chưa có hợp đồng"}
                </strong>
                <p>
                  {contracts.length
                    ? "Thử đổi thẻ lọc, trạng thái hoặc từ khóa tìm kiếm."
                    : "Tạo hợp đồng đầu tiên cho khu trọ."}
                </p>
                {contracts.length > 0 &&
                  (filter !== "all" || contractSearch) && (
                    <button
                      type="button"
                      className="contract-button contract-button--secondary"
                      onClick={() => {
                        setFilter("all");
                        setContractSearch("");
                      }}
                    >
                      Xem tất cả hợp đồng
                    </button>
                  )}
              </div>
            )}
          </section>

          {shownContracts.length > 0 && (
            <nav
              className="ct-pagination"
              aria-label="Phân trang danh sách hợp đồng"
            >
              <div className="ct-pagination__info">
                <span>
                  Hiển thị{" "}
                  <strong>
                    {pageStart}–{pageEnd}
                  </strong>{" "}
                  / <strong>{shownContracts.length}</strong> hợp đồng
                </span>
                <select
                  className="ct-pagination__size"
                  aria-label="Số hợp đồng mỗi trang"
                  value={listPageSize}
                  onChange={(event) =>
                    setListPageSize(Number(event.target.value))
                  }
                >
                  <option value={10}>10 / trang</option>
                  <option value={20}>20 / trang</option>
                  <option value={50}>50 / trang</option>
                </select>
              </div>

              <div className="ct-pagination__nav">
                <button
                  type="button"
                  className="ct-pagination__btn ct-pagination__btn--step"
                  disabled={safeListPage <= 1}
                  onClick={() => setListPage((value) => Math.max(1, value - 1))}
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                  <span>Trước</span>
                </button>

                {paginationPages.map((entry) =>
                  typeof entry === "number" ? (
                    <button
                      key={entry}
                      type="button"
                      className={`ct-pagination__btn${entry === safeListPage ? " is-active" : ""}`}
                      aria-current={entry === safeListPage ? "page" : undefined}
                      onClick={() => setListPage(entry)}
                    >
                      {entry}
                    </button>
                  ) : (
                    <span key={entry} className="ct-pagination__ellipsis">
                      …
                    </span>
                  ),
                )}

                <button
                  type="button"
                  className="ct-pagination__btn ct-pagination__btn--step"
                  disabled={safeListPage >= totalContractPages}
                  onClick={() =>
                    setListPage((value) =>
                      Math.min(totalContractPages, value + 1),
                    )
                  }
                >
                  <span>Sau</span>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>
            </nav>
          )}
        </>
      )}
      {!loading && mode === "new" && (
        <>
          <header className="ct-page-head">
            <div>
              <span className="contract-eyebrow">HỢP ĐỒNG MỚI</span>
              <h1>Tạo hợp đồng</h1>
              <p>Chọn phòng trước, sau đó điền điều khoản thuê.</p>
            </div>
          </header>
          <form className="ct-form" onSubmit={create}>
            <section className="ct-card">
              <div className="ct-card-head">
                <span className="ct-step">1</span>
                <div>
                  <h2>
                    Chọn phòng <em>*</em>
                  </h2>
                  <p>Vị trí phòng được hiển thị theo dãy và tầng.</p>
                </div>
              </div>
              <div className="ct-room-filters">
                <label>
                  Khu trọ
                  <select
                    value={propertyId}
                    onChange={(event) => {
                      setPropertyId(event.target.value);
                      setRoomRow("");
                      setRoomFloor("");
                      setRoomSearch("");
                      setForm((current) => ({
                        ...current,
                        roomId: "",
                        monthlyRent: "",
                      }));
                    }}
                    required
                  >
                    {properties.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Tìm phòng
                  <input
                    type="search"
                    placeholder="Mã hoặc tên phòng"
                    value={roomSearch}
                    onChange={(event) => setRoomSearch(event.target.value)}
                  />
                </label>
                <label>
                  Dãy
                  <select
                    value={roomRow}
                    onChange={(event) => setRoomRow(event.target.value)}
                  >
                    <option value="">Tất cả dãy</option>
                    {rows.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.code} · {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Tầng
                  <select
                    value={roomFloor}
                    onChange={(event) => setRoomFloor(event.target.value)}
                  >
                    <option value="">Tất cả tầng</option>
                    {[
                      ...new Set(
                        rooms
                          .map((item) => item.floor)
                          .filter((item) => item !== null),
                      ),
                    ]
                      .sort((a, b) => a - b)
                      .map((item) => (
                        <option key={item} value={item}>
                          {item === 0 ? "Tầng trệt" : `Tầng ${item}`}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              <div
                className="ct-room-list"
                role="radiogroup"
                aria-label="Phòng còn trống"
              >
                {matchingRooms.length ? (
                  matchingRooms.map((room) => (
                    <label
                      className={`ct-room-option${form.roomId === room.id ? " is-selected" : ""}`}
                      key={room.id}
                    >
                      <input
                        type="radio"
                        name="contract-room"
                        checked={form.roomId === room.id}
                        onChange={() =>
                          setForm((current) => ({
                            ...current,
                            roomId: room.id,
                            monthlyRent: String(room.basePrice || ""),
                          }))
                        }
                      />
                      <span>
                        <strong>
                          {room.roomNumber}
                          {room.roomName && ` · ${room.roomName}`}
                        </strong>
                        <small>
                          <RoomLabel room={room} rows={rows} /> ·{" "}
                          {room.area ? `${room.area} m²` : "Diện tích chưa có"}{" "}
                          · {money(room.basePrice)}/tháng
                        </small>
                      </span>
                      <b>Còn trống</b>
                    </label>
                  ))
                ) : (
                  <p className="ct-empty-text">Không có phòng trống phù hợp.</p>
                )}
              </div>
            </section>
            {!chosenRoom && (
              <div
                style={{
                  marginTop: "16px",
                  padding: "16px",
                  background: "#f8fafc",
                  borderRadius: "10px",
                  border: "1px dashed #cbd5e1",
                  textAlign: "center",
                  color: "#64748b",
                  fontSize: "13.5px",
                }}
              >
                Vui lòng nhấp chọn một phòng còn trống ở trên để tiếp tục điền
                thời hạn, người thuê và dịch vụ hợp đồng.
              </div>
            )}
            {chosenRoom && (
              <>
                <section className="ct-card">
                  <div className="ct-card-head">
                    <span className="ct-step">2</span>
                    <div>
                      <h2>Thời hạn</h2>
                      <p>
                        Phòng đã chọn:{" "}
                        <RoomLabel
                          room={chosenRoom}
                          rows={rows}
                          property={property}
                        />
                      </p>
                    </div>
                  </div>
                  <div className="ct-fields">
                    <label>
                      Ngày bắt đầu *
                      <DatePicker
                        value={form.startDate}
                        min={today()}
                        onChange={(value) =>
                          setForm((current) => ({
                            ...current,
                            startDate: value,
                            endMonth:
                              current.endMonth < value.slice(0, 7)
                                ? ""
                                : current.endMonth,
                          }))
                        }
                      />
                    </label>
                    <label>
                      Tháng kết thúc *
                      <MonthPicker
                        value={form.endMonth}
                        min={form.startDate.slice(0, 7)}
                        onChange={(value) => patchForm("endMonth", value)}
                      />
                      {form.endMonth && (
                        <small>
                          Hợp đồng kết thúc ngày{" "}
                          {displayDate(endOfMonth(form.endMonth))}
                        </small>
                      )}
                    </label>
                  </div>
                </section>
                <section className="ct-card ct-finance-card">
                  <h2>Tài chính</h2>
                  <div className="ct-fields">
                    <label>
                      Tiền thuê/tháng *
                      <input
                        type="number"
                        min="0"
                        step="1000"
                        required
                        value={form.monthlyRent}
                        onChange={(event) =>
                          patchForm("monthlyRent", event.target.value)
                        }
                      />
                      <small>Gợi ý từ giá niêm yết của phòng.</small>
                    </label>
                    <label>
                      Tiền cọc *
                      <input
                        type="number"
                        min="0"
                        step="1000"
                        required
                        value={form.depositAmount}
                        onChange={(event) =>
                          patchForm("depositAmount", event.target.value)
                        }
                      />
                      <small>
                        Cọc lớn hơn 0 sẽ tự phát hành hóa đơn khi lưu hợp đồng.
                      </small>
                    </label>
                    <label>
                      Hạn thanh toán
                      <select
                        value={form.paymentDueDay}
                        onChange={(event) =>
                          patchForm("paymentDueDay", event.target.value)
                        }
                      >
                        <option value="">Chưa thiết lập</option>
                        {Array.from(
                          { length: 15 },
                          (_, index) => index + 1,
                        ).map((day) => (
                          <option key={day} value={day}>
                            Ngày {String(day).padStart(2, "0")} hằng tháng
                          </option>
                        ))}
                      </select>
                    </label>
                    {Number(form.depositAmount) > 0 && (
                      <div className="ct-deposit-fields">
                        <label>
                          Trạng thái tiền cọc
                          <select
                            value={form.depositPaymentStatus}
                            onChange={(event) =>
                              patchForm(
                                "depositPaymentStatus",
                                event.target.value,
                              )
                            }
                          >
                            <option value="Unpaid">
                              Chưa thanh toán (mặc định)
                            </option>
                            <option value="Paid">Đã nhận đủ tiền cọc</option>
                          </select>
                        </label>
                        {form.depositPaymentStatus === "Paid" && (
                          <>
                            <label>
                              Phương thức đã nhận
                              <select
                                value={form.depositPaymentMethod}
                                onChange={(event) =>
                                  patchForm(
                                    "depositPaymentMethod",
                                    event.target.value,
                                  )
                                }
                              >
                                <option value="Cash">Tiền mặt</option>
                                <option value="BankTransfer">
                                  Chuyển khoản
                                </option>
                              </select>
                            </label>
                          </>
                        )}
                        <p>
                          {form.depositPaymentStatus === "Paid"
                            ? "Hóa đơn cọc sẽ được phát hành và ghi nhận đã thanh toán đủ."
                            : "Hóa đơn cọc sẽ được phát hành với số tiền còn phải thu bằng tiền cọc."}
                        </p>
                      </div>
                    )}
                  </div>
                </section>
                <section className="ct-card">
                  <h2>Người tham gia hợp đồng</h2>
                  <div className="ct-tenant-unified-box">
                    <div className="ct-member-heading">
                      <div>
                        <h3
                          style={{
                            margin: 0,
                            fontSize: "14px",
                            fontWeight: 700,
                            color: "#1e293b",
                          }}
                        >
                          Tra cứu người thuê tham gia hợp đồng
                        </h3>
                        <p
                          style={{
                            margin: "3px 0 0",
                            fontSize: "12px",
                            color: "#64748b",
                          }}
                        >
                          Tra cứu tài khoản người thuê qua SĐT và CCCD để thêm
                          vào hợp đồng.{" "}
                          <strong>
                            Người được thêm đầu tiên sẽ mặc định là Người đứng
                            tên (đại diện)
                          </strong>
                          ; bạn có thể tích chọn lại người đại diện bất kỳ lúc
                          nào.
                        </p>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        {chosenRoom && (
                          <span
                            className={`ct-capacity-pill ${
                              selectedMembers.length > chosenRoom.maxOccupants
                                ? "ct-capacity-pill--full"
                                : ""
                            }`}
                          >
                            <Users size={14} />
                            Đã chọn: {selectedMembers.length}/
                            {chosenRoom.maxOccupants} người
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Direct Lookup Box by Phone + CitizenId */}
                    <div className="ct-lookup-box" style={{ marginTop: "4px" }}>
                      <p
                        className="ct-member-note"
                        style={{ margin: "0 0 10px" }}
                      >
                        Nhập <strong>Số điện thoại</strong> và{" "}
                        <strong>Số CCCD</strong> để tra cứu tài khoản người thuê
                        trong hệ thống và đưa vào hợp đồng ngay.
                      </p>
                      <div className="ct-lookup-fields">
                        <label>
                          Số điện thoại
                          <input
                            type="tel"
                            inputMode="tel"
                            maxLength={10}
                            placeholder="0912345678"
                            value={lookupPhone}
                            onChange={(e) => {
                              setLookupPhone(e.target.value);
                              setLookupError("");
                            }}
                          />
                        </label>
                        <label>
                          Số CCCD (12 số)
                          <input
                            inputMode="numeric"
                            maxLength={12}
                            placeholder="12 chữ số"
                            value={lookupCitizenId}
                            onChange={(e) => {
                              setLookupCitizenId(e.target.value);
                              setLookupError("");
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          className="contract-button contract-button--secondary"
                          disabled={
                            lookupBusy ||
                            !lookupPhone.trim() ||
                            !lookupCitizenId.trim()
                          }
                          onClick={handleLookupAndAdd}
                        >
                          {lookupBusy
                            ? "Đang tra cứu..."
                            : "Thêm vào danh sách"}
                        </button>
                      </div>
                      {lookupError && (
                        <p
                          className="form-error"
                          role="alert"
                          style={{ marginTop: "8px" }}
                        >
                          {lookupError}
                        </p>
                      )}
                    </div>

                    {/* Warning if members selected without representative */}
                    {selectedMembers.length > 0 && !chosenTenant && (
                      <p className="ct-member-warning" role="status">
                        Vui lòng chỉ định một người làm{" "}
                        <strong>Người đứng tên (đại diện)</strong> hợp đồng.
                      </p>
                    )}

                    {/* Unified Candidate List */}
                    {sortedTenantCandidates.length ? (
                      <ul className="ct-unified-tenant-list">
                        {sortedTenantCandidates.map((item) => {
                          const isRepresentative = form.tenantId === item.id;
                          const isAdditional =
                            form.additionalTenantIds.includes(item.id);
                          const isSelected = isRepresentative || isAdditional;
                          const isMaxOccupantsReached =
                            Boolean(chosenRoom) &&
                            selectedMembers.length >= chosenRoom.maxOccupants;

                          return (
                            <li
                              key={item.id}
                              className={`ct-tenant-item-row ${
                                isSelected ? "is-selected" : ""
                              } ${isRepresentative ? "is-representative" : ""}`}
                            >
                              {/* 1. Selection Checkbox */}
                              <div className="ct-tenant-item__select-check">
                                <input
                                  type="checkbox"
                                  id={`select-tenant-${item.id}`}
                                  checked={isSelected}
                                  disabled={
                                    !isSelected && isMaxOccupantsReached
                                  }
                                  onChange={() => toggleTenant(item.id)}
                                  title={
                                    isSelected
                                      ? "Bỏ chọn người này khỏi hợp đồng"
                                      : isMaxOccupantsReached
                                        ? "Phòng đã đủ số người"
                                        : "Chọn người này vào hợp đồng"
                                  }
                                />
                              </div>

                              {/* 2. Avatar & Info */}
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "12px",
                                  minWidth: 0,
                                }}
                              >
                                <span className="ct-tenant-item__avatar">
                                  {initials(item.fullName)}
                                </span>
                                <div className="ct-tenant-item__info">
                                  <div className="ct-tenant-item__name-line">
                                    <label
                                      htmlFor={`select-tenant-${item.id}`}
                                      className="ct-tenant-item__name"
                                      style={{ cursor: "pointer" }}
                                    >
                                      {item.fullName}
                                    </label>
                                    {isRepresentative && (
                                      <span
                                        className="ct-rep-badge"
                                        title="Người liên hệ chính của hợp đồng"
                                      >
                                        <CheckCircle2 size={12} /> Người đứng
                                        tên đại diện
                                      </span>
                                    )}
                                    {isSelected && !isRepresentative && (
                                      <span className="ct-member-badge">
                                        {familyMode
                                          ? "Người thân cùng ở"
                                          : "Người đồng thuê"}
                                      </span>
                                    )}
                                  </div>
                                  <div className="ct-tenant-item__meta">
                                    <span>
                                      {item.phoneNumber || "Chưa có SĐT"}
                                    </span>
                                    {item.citizenId && (
                                      <span>· CCCD: {item.citizenId}</span>
                                    )}
                                    {item.email && <span>· {item.email}</span>}
                                    <span>·</span>
                                    <span
                                      style={{
                                        color: item.userId
                                          ? "#15803d"
                                          : "#80520b",
                                        fontWeight: 600,
                                      }}
                                    >
                                      {item.userId
                                        ? "Có tài khoản"
                                        : "Chưa có tài khoản"}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* 3. Representative Checkbox */}
                              {isSelected ? (
                                <label
                                  className={`ct-rep-control ${
                                    isRepresentative ? "is-active" : ""
                                  }`}
                                  title="Tích chọn để chỉ định người này làm Người đứng tên đại diện"
                                >
                                  <input
                                    type="checkbox"
                                    checked={isRepresentative}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        designateRepresentative(item.id);
                                      }
                                    }}
                                  />
                                  <span>Người đứng tên (đại diện)</span>
                                </label>
                              ) : (
                                <div
                                  style={{
                                    fontSize: "11.5px",
                                    color: "#94a3b8",
                                  }}
                                >
                                  {isMaxOccupantsReached ? (
                                    <span>Đủ sức chứa</span>
                                  ) : (
                                    <span>Chưa chọn</span>
                                  )}
                                </div>
                              )}

                              {/* 4. Action button */}
                              <div>
                                {isSelected ? (
                                  <button
                                    type="button"
                                    className="ct-selected-member__remove"
                                    onClick={() => toggleTenant(item.id)}
                                    aria-label={`Bỏ ${item.fullName} khỏi hợp đồng`}
                                    title="Bỏ người này khỏi hợp đồng"
                                  >
                                    Bỏ
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="contract-button contract-button--secondary"
                                    style={{
                                      minHeight: "32px",
                                      padding: "4px 10px",
                                      fontSize: "12px",
                                    }}
                                    disabled={isMaxOccupantsReached}
                                    onClick={() => toggleTenant(item.id)}
                                  >
                                    + Chọn
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <div className="ct-card ct-member-empty">
                        <p style={{ margin: 0, color: "#64748b" }}>
                          Chưa có người thuê nào được thêm. Vui lòng nhập SĐT và
                          CCCD ở trên để tra cứu tài khoản người thuê.
                        </p>
                      </div>
                    )}
                  </div>
                </section>
                <section className="ct-card ct-service-section">
                  <h2>Dịch vụ áp dụng cho phòng</h2>
                  <p className="ct-member-note">
                    Kiểm tra dịch vụ trước khi lưu hợp đồng. Nếu bắt đầu giữa
                    tháng, phí dịch vụ tháng đầu được tính đủ tháng.
                  </p>
                  {roomServiceLoading ? (
                    <p role="status">Đang tải dịch vụ của phòng…</p>
                  ) : (
                    serviceCatalog
                      .filter(
                        (item) =>
                          item.isActive ||
                          form.roomServices.some(
                            (entry) => entry.serviceId === item.id,
                          ),
                      )
                      .map((service) => {
                        const selected = form.roomServices.find(
                          (entry) => entry.serviceId === service.id,
                        );
                        return (
                          <div className="ct-service-row" key={service.id}>
                            <label>
                              <input
                                type="checkbox"
                                checked={!!selected}
                                onChange={(event) =>
                                  setForm((current) => ({
                                    ...current,
                                    servicesConfirmed: false,
                                    roomServices: event.target.checked
                                      ? [
                                          ...current.roomServices,
                                          {
                                            serviceId: service.id,
                                            quantity: "1",
                                            customPrice: String(
                                              service.defaultPrice ?? 0,
                                            ),
                                          },
                                        ]
                                      : current.roomServices.filter(
                                          (entry) =>
                                            entry.serviceId !== service.id,
                                        ),
                                  }))
                                }
                              />
                              <span>
                                {service.name} · {service.unit} ·{" "}
                                {money(service.defaultPrice)}
                              </span>
                            </label>
                            {selected && (
                              <>
                                <label>
                                  Số lượng
                                  <input
                                    type="number"
                                    min="1"
                                    step="0.01"
                                    required
                                    value={selected.quantity}
                                    onChange={(event) =>
                                      setForm((current) => ({
                                        ...current,
                                        servicesConfirmed: false,
                                        roomServices: current.roomServices.map(
                                          (entry) =>
                                            entry.serviceId === service.id
                                              ? {
                                                  ...entry,
                                                  quantity: event.target.value,
                                                }
                                              : entry,
                                        ),
                                      }))
                                    }
                                  />
                                </label>
                                <label>
                                  Đơn giá riêng
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={selected.customPrice}
                                    onChange={(event) =>
                                      setForm((current) => ({
                                        ...current,
                                        servicesConfirmed: false,
                                        roomServices: current.roomServices.map(
                                          (entry) =>
                                            entry.serviceId === service.id
                                              ? {
                                                  ...entry,
                                                  customPrice:
                                                    event.target.value,
                                                }
                                              : entry,
                                        ),
                                      }))
                                    }
                                  />
                                </label>
                              </>
                            )}
                          </div>
                        );
                      })
                  )}
                  {!serviceCatalog.length && !roomServiceLoading && (
                    <p>
                      Phòng chưa có danh mục dịch vụ. Bạn có thể xác nhận không
                      dùng dịch vụ.
                    </p>
                  )}
                  {serviceLoadError && (
                    <p
                      role="alert"
                      className="contract-message contract-message--warning"
                    >
                      Không tải được dịch vụ: {serviceLoadError}
                    </p>
                  )}
                  <label className="ct-service-confirm">
                    <input
                      type="checkbox"
                      checked={form.servicesConfirmed}
                      disabled={
                        roomServiceLoading || !!serviceLoadError || !form.roomId
                      }
                      onChange={(event) =>
                        patchForm("servicesConfirmed", event.target.checked)
                      }
                    />
                    <span>
                      Tôi đã kiểm tra cấu hình dịch vụ cho hợp đồng này.
                    </span>
                  </label>
                </section>
                <section className="ct-card">
                  <label>
                    Ghi chú
                    <textarea
                      rows={3}
                      maxLength={1000}
                      value={form.note}
                      onChange={(event) =>
                        patchForm("note", event.target.value)
                      }
                    />
                  </label>
                </section>
                <ContractFilePicker
                  files={contractFiles}
                  onChange={setContractFiles}
                  disabled={busy}
                />
                <div className="ct-form-footer" ref={footerErrorRef}>
                  {error && (
                    <div
                      className="contract-message contract-message--error"
                      role="alert"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        width: "100%",
                        marginBottom: "12px",
                      }}
                    >
                      <AlertCircle size={16} style={{ flexShrink: 0 }} />
                      <span>{error}</span>
                      {conflictingContract && (
                        <a
                          href={`#/landlord/contracts/${propertyId}/${conflictingContract.id}`}
                        >
                          Xem hợp đồng {conflictingContract.code}
                        </a>
                      )}
                    </div>
                  )}
                  <span>Mã hợp đồng được hệ thống tạo tự động khi lưu.</span>
                  <div>
                    <button
                      type="button"
                      className="contract-button contract-button--ghost"
                      onClick={() => routeTo(navigate, "")}
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      className="contract-button contract-button--primary"
                      disabled={busy || !form.servicesConfirmed}
                      title={
                        !form.servicesConfirmed
                          ? "Vui lòng tích chọn xác nhận đã kiểm tra cấu hình dịch vụ phòng"
                          : undefined
                      }
                    >
                      {busy ? "Đang lưu…" : "Lưu bản nháp"}
                    </button>
                  </div>
                </div>
              </>
            )}
          </form>
        </>
      )}
      {!loading &&
        (mode === "detail" || mode === "edit") &&
        (detail ? (
          <>
            <header className="ct-page-head">
              <div>
                <span className="contract-eyebrow">CHI TIẾT HỢP ĐỒNG</span>
                <h1>{detail.contractCode}</h1>
                <p>
                  Phòng{" "}
                  <RoomLabel
                    room={detailRoom || { roomNumber: detail.roomNumber }}
                    rows={rows}
                    property={property}
                  />
                </p>
                {mode === "detail" && (
                  <a
                    className="contract-button contract-button--ghost"
                    href="#contract-members"
                  >
                    Xem {detail.tenants?.length || 0} người tham gia
                  </a>
                )}
              </div>
              <Status contract={detail} />
            </header>
            {mode === "edit" ? (
              <section className="ct-card">
                <h2>
                  {detail.status === "Draft"
                    ? "Chỉnh sửa bản nháp"
                    : "Chỉnh sửa hợp đồng trước khi kích hoạt"}
                </h2>
                <p className="ct-member-note">
                  Phòng áp dụng:{" "}
                  <strong>
                    Phòng{" "}
                    <RoomLabel
                      room={detailRoom || { roomNumber: detail.roomNumber }}
                      rows={rows}
                      property={property}
                    />
                  </strong>
                  . Không thể đổi phòng trên hợp đồng đã tạo — nếu chọn nhầm
                  phòng, hãy hủy hợp đồng này và tạo hợp đồng mới.
                </p>
                {!canEditContractTerms(detail) ? (
                  <p className="contract-message contract-message--warning">
                    Không thể chỉnh sửa hợp đồng khi đã có hóa đơn ở trạng thái
                    đã thanh toán hoặc thanh toán một phần, người thuê đã xác
                    nhận, hoặc hợp đồng đã kích hoạt/đóng.
                  </p>
                ) : (
                  editForm && (
                    <>
                      {detail.status !== "Draft" && (
                        <div
                          className="contract-message contract-message--warning"
                          role="status"
                        >
                          {detail.status === "PendingStart" ||
                          detail.status === "PendingOperatorConfirmation"
                            ? "Hợp đồng này đã có người thuê xác nhận nhưng chưa kích hoạt. Khi lưu thay đổi, xác nhận cũ sẽ bị hủy và hợp đồng sẽ quay về bản nháp (hoặc gửi lại phiên bản lời mời mới) để người thuê xác nhận lại."
                            : "Hợp đồng đang chờ người thuê xác nhận. Khi lưu thay đổi, lời mời hiện tại sẽ được thu hồi về bản nháp (hoặc gửi lại phiên bản mới)."}
                        </div>
                      )}
                      <div className="ct-fields">
                        <label>
                          Ngày bắt đầu *
                          <DatePicker
                            value={editForm.startDate}
                            min={today()}
                            onChange={(value) =>
                              setEditForm((current) => ({
                                ...current,
                                startDate: value,
                                endMonth:
                                  current.endMonth < value.slice(0, 7)
                                    ? ""
                                    : current.endMonth,
                              }))
                            }
                          />
                        </label>
                        <label>
                          Tháng kết thúc *
                          <MonthPicker
                            value={editForm.endMonth}
                            min={editForm.startDate.slice(0, 7)}
                            onChange={(value) =>
                              setEditForm((current) => ({
                                ...current,
                                endMonth: value,
                              }))
                            }
                          />
                          {editForm.endMonth && (
                            <small>
                              Hợp đồng kết thúc ngày{" "}
                              {displayDate(endOfMonth(editForm.endMonth))}
                            </small>
                          )}
                        </label>
                        <label>
                          Tiền thuê/tháng *
                          <input
                            type="number"
                            min="0"
                            step="1000"
                            disabled={busy}
                            value={editForm.monthlyRent}
                            onChange={(event) =>
                              setEditForm((current) => ({
                                ...current,
                                monthlyRent: event.target.value,
                              }))
                            }
                          />
                        </label>
                        <label>
                          Tiền cọc *
                          <input
                            type="number"
                            min="0"
                            step="1000"
                            disabled={
                              busy || detail.canEditDepositAmount === false
                            }
                            value={editForm.depositAmount}
                            onChange={(event) =>
                              setEditForm((current) => ({
                                ...current,
                                depositAmount: event.target.value,
                              }))
                            }
                          />
                          {detail.canEditDepositAmount === false ? (
                            <small>
                              Hóa đơn cọc đã có giao dịch tài chính nên không
                              thể thay đổi số tiền cọc.
                            </small>
                          ) : (
                            <small>
                              Hóa đơn cọc chưa có giao dịch sẽ tự động đồng bộ
                              theo số tiền cọc mới.
                            </small>
                          )}
                        </label>
                        <label>
                          Hạn thanh toán
                          <select
                            disabled={busy}
                            value={editForm.paymentDueDay}
                            onChange={(event) =>
                              setEditForm((current) => ({
                                ...current,
                                paymentDueDay: event.target.value,
                              }))
                            }
                          >
                            <option value="">Chưa thiết lập</option>
                            {Array.from(
                              { length: 15 },
                              (_, index) => index + 1,
                            ).map((day) => (
                              <option key={day} value={day}>
                                Ngày {String(day).padStart(2, "0")} hằng tháng
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Hình thức thuê
                          <select
                            disabled={busy}
                            value={editForm.tenancyMode}
                            onChange={(event) =>
                              setEditForm((current) => ({
                                ...current,
                                tenancyMode: event.target.value,
                              }))
                            }
                          >
                            <option value="CoTenancy">
                              Đồng thuê (các thành viên cùng đứng tên)
                            </option>
                            <option value="PrimaryTenantWithFamily">
                              Một người đứng tên &amp; người thân cùng ở
                            </option>
                          </select>
                        </label>
                        <label>
                          Ghi chú
                          <textarea
                            rows={3}
                            maxLength={1000}
                            disabled={busy}
                            value={editForm.note}
                            onChange={(event) =>
                              setEditForm((current) => ({
                                ...current,
                                note: event.target.value,
                              }))
                            }
                          />
                        </label>
                      </div>
                    </>
                  )
                )}
                <div className="ct-form-footer" ref={footerErrorRef}>
                  <button
                    type="button"
                    className="contract-button contract-button--ghost"
                    disabled={busy}
                    onClick={() => {
                      setError("");
                      setConflictingContract(null);
                      routeTo(navigate, "/" + propertyId + "/" + contractId);
                    }}
                  >
                    Hủy thay đổi
                  </button>
                  {canEditContractTerms(detail) && (
                    <div
                      style={{
                        display: "flex",
                        gap: "10px",
                        flexWrap: "wrap",
                      }}
                    >
                      <button
                        type="button"
                        className="contract-button contract-button--secondary"
                        disabled={busy}
                        onClick={() => saveEdit(false)}
                      >
                        {busy ? "Đang lưu…" : "Lưu bản nháp"}
                      </button>
                      <button
                        type="button"
                        className="contract-button contract-button--primary"
                        disabled={busy || !detail.tenants?.length}
                        title={
                          !detail.tenants?.length
                            ? "Cần ít nhất 1 người thuê trước khi gửi lời mời"
                            : undefined
                        }
                        onClick={() => saveEdit(true)}
                      >
                        {busy
                          ? "Đang xử lý…"
                          : detail.status === "Draft"
                            ? "Lưu & Gửi lời mời"
                            : "Lưu & Gửi lại lời mời"}
                      </button>
                    </div>
                  )}
                </div>
              </section>
            ) : (
              <>
                <div className="ct-detail-grid">
                  <section className="ct-card">
                    <div className="ct-card-title">
                      <h2>Thông tin hợp đồng</h2>
                      {canEditContractTerms(detail) && (
                        <button
                          type="button"
                          className="contract-button contract-button--secondary"
                          onClick={() => {
                            setError("");
                            setConflictingContract(null);
                            routeTo(
                              navigate,
                              "/" + propertyId + "/" + contractId + "/edit",
                            );
                          }}
                        >
                          Chỉnh sửa
                        </button>
                      )}
                    </div>
                    <dl className="ct-facts">
                      <div>
                        <dt>Thời hạn</dt>
                        <dd>
                          {displayDate(detail.startDate)} –{" "}
                          {displayDate(detail.endDate)}
                        </dd>
                      </div>
                      <div>
                        <dt>Tiền thuê/tháng</dt>
                        <dd>{money(detail.monthlyRent)}</dd>
                      </div>
                      <div>
                        <dt>Tiền cọc</dt>
                        <dd>{money(detail.depositAmount)}</dd>
                      </div>
                      {Number(detail.depositAmount) > 0 && (
                        <div>
                          <dt>Hóa đơn cọc</dt>
                          <dd>
                            {depositInvoiceLoading ? (
                              "Đang kiểm tra hóa đơn…"
                            ) : depositInvoiceError ? (
                              <button
                                type="button"
                                className="contract-button contract-button--secondary"
                                onClick={() =>
                                  setDepositRevision((value) => value + 1)
                                }
                              >
                                Không tải được hóa đơn · Thử lại
                              </button>
                            ) : depositInvoice ? (
                              <button
                                type="button"
                                className="contract-button contract-button--secondary"
                                onClick={() =>
                                  navigate(
                                    `landlord/billing/${depositInvoice.id}`,
                                  )
                                }
                              >
                                Xem hóa đơn cọc ·{" "}
                                {depositInvoice.status === "Draft"
                                  ? "Bản nháp"
                                  : depositInvoice.status === "Cancelled"
                                    ? "Đã hủy"
                                    : "Đã phát hành"}
                              </button>
                            ) : ["Draft", "Active"].includes(detail.status) ? (
                              <button
                                type="button"
                                className="contract-button contract-button--secondary"
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      "Hợp đồng cũ chưa có hóa đơn cọc. Tạo hóa đơn nháp để kiểm tra trước khi phát hành?",
                                    )
                                  )
                                    createLegacyDeposit();
                                }}
                              >
                                Tạo hóa đơn cọc nháp cho hợp đồng cũ
                              </button>
                            ) : (
                              "Chưa có hóa đơn cọc"
                            )}
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt>Hạn thanh toán</dt>
                        <dd>
                          {detail.paymentDueDay
                            ? "Ngày " + detail.paymentDueDay + " hằng tháng"
                            : "Chưa thiết lập"}
                        </dd>
                      </div>
                      {detail.note && (
                        <div>
                          <dt>Ghi chú</dt>
                          <dd>{detail.note}</dd>
                        </div>
                      )}
                    </dl>
                  </section>
                  <aside className="ct-card">
                    <h2>Trạng thái và thao tác</h2>
                    <Status contract={detail} />
                    {detail.tenantConfirmedAt && (
                      <p className="ct-member-note">
                        {detail.workflow === "Invitation"
                          ? "Người thuê đã xác nhận lời mời"
                          : "Người thuê đại diện đã xác nhận hợp đồng và nội quy"}{" "}
                        lúc{" "}
                        {new Date(detail.tenantConfirmedAt).toLocaleString(
                          "vi-VN",
                        )}
                        .
                      </p>
                    )}
                    <div className="ct-actions">
                      {detail.status === "Draft" && (
                        <>
                          {detail.workflow === "Invitation" &&
                            detail.tenants?.some(
                              (person) => !person.userId,
                            ) && (
                              <p className="ct-member-note" role="alert">
                                Mỗi người được mời cần có tài khoản để tự xác
                                nhận. Hãy liên kết tài khoản trước khi gửi.
                              </p>
                            )}
                          <button
                            type="button"
                            className="contract-button contract-button--primary"
                            disabled={
                              busy ||
                              !detail.tenants?.length ||
                              (detail.workflow === "Invitation" &&
                                detail.tenants.some((person) => !person.userId))
                            }
                            onClick={() =>
                              run(
                                () =>
                                  contractApi.sendOffer(propertyId, contractId),
                                detail.workflow === "Invitation"
                                  ? "Đã gửi lời mời cho những người tham gia hợp đồng."
                                  : "Đã gửi đề nghị hợp đồng cho người thuê đại diện.",
                              )
                            }
                          >
                            {detail.workflow === "Invitation"
                              ? "Gửi lời mời tham gia"
                              : "Gửi đề nghị cho người thuê"}
                          </button>
                          <button
                            type="button"
                            className="contract-button contract-button--danger"
                            disabled={busy}
                            onClick={() => {
                              if (Number(detail.depositHeld) > 0) {
                                setCancelDepositOpen(true);
                                return;
                              }
                              setConfirmToast({
                                title: "Xác nhận hủy bản nháp hợp đồng",
                                message: `Bạn có chắc muốn hủy bản nháp ${detail.contractCode} và hóa đơn cọc chưa có giao dịch (nếu có)? Nếu đã có giao dịch tài chính, hệ thống sẽ chặn để đối soát.`,
                                confirmLabel: "Xác nhận hủy bản nháp",
                                cancelLabel: "Đóng",
                                onConfirm: () =>
                                  run(
                                    () =>
                                      contractApi.cancel(
                                        propertyId,
                                        contractId,
                                      ),
                                    "Đã hủy bản nháp và hóa đơn cọc chưa có giao dịch.",
                                  ),
                              });
                            }}
                          >
                            {Number(detail.depositHeld) > 0
                              ? "Hủy bản nháp & xử lý cọc"
                              : "Hủy bản nháp"}
                          </button>
                        </>
                      )}
                      {detail.status === "PendingTenantConfirmation" && (
                        <>
                          <p className="ct-member-note">
                            {detail.workflow === "Invitation"
                              ? "Đang chờ người thuê xác nhận lời mời. Hợp đồng sẽ được kích hoạt ngay khi có ít nhất một người đồng ý tham gia."
                              : "Đang chờ người thuê đại diện xem và xác nhận đồng ý nội dung hợp đồng cùng nội quy khu trọ."}
                          </p>
                          <button
                            type="button"
                            className="contract-button contract-button--danger"
                            disabled={busy}
                            onClick={() => {
                              if (Number(detail.depositHeld) > 0) {
                                setCancelDepositOpen(true);
                                return;
                              }
                              setConfirmToast({
                                title: "Xác nhận hủy đề nghị hợp đồng",
                                message: `Bạn có chắc muốn hủy đề nghị hợp đồng ${detail.contractCode} đang chờ người thuê xác nhận?`,
                                confirmLabel: "Xác nhận hủy",
                                cancelLabel: "Đóng",
                                onConfirm: () =>
                                  run(
                                    () =>
                                      contractApi.cancel(
                                        propertyId,
                                        contractId,
                                      ),
                                    "Đã hủy đề nghị hợp đồng.",
                                  ),
                              });
                            }}
                          >
                            {Number(detail.depositHeld) > 0
                              ? "Hủy đề nghị & xử lý cọc"
                              : "Hủy đề nghị"}
                          </button>
                        </>
                      )}
                      {detail.status === "PendingOperatorConfirmation" && (
                        <>
                          <button
                            type="button"
                            className="contract-button contract-button--primary"
                            disabled={busy}
                            onClick={() =>
                              run(
                                () =>
                                  contractApi.activate(propertyId, contractId),
                                "Đã đối ký và kích hoạt hợp đồng.",
                              )
                            }
                          >
                            Đối ký &amp; Kích hoạt hợp đồng
                          </button>
                          <button
                            type="button"
                            className="contract-button contract-button--secondary"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  "Gửi lại đề nghị với nội quy hiện hành? Xác nhận trước đó của người thuê sẽ hết hiệu lực và họ cần xác nhận lại.",
                                )
                              )
                                run(
                                  () =>
                                    contractApi.sendOffer(
                                      propertyId,
                                      contractId,
                                    ),
                                  "Đã gửi lại đề nghị để người thuê xác nhận phiên bản nội quy hiện hành.",
                                );
                            }}
                          >
                            Gửi lại đề nghị cho người thuê
                          </button>
                          <button
                            type="button"
                            className="contract-button contract-button--danger"
                            disabled={busy}
                            onClick={() => {
                              if (Number(detail.depositHeld) > 0) {
                                setCancelDepositOpen(true);
                                return;
                              }
                              setConfirmToast({
                                title: "Xác nhận hủy hợp đồng",
                                message: `Bạn có chắc muốn hủy hợp đồng ${detail.contractCode} trước khi kích hoạt?`,
                                confirmLabel: "Xác nhận hủy hợp đồng",
                                cancelLabel: "Đóng",
                                onConfirm: () =>
                                  run(
                                    () =>
                                      contractApi.cancel(
                                        propertyId,
                                        contractId,
                                      ),
                                    "Đã hủy hợp đồng.",
                                  ),
                              });
                            }}
                          >
                            {Number(detail.depositHeld) > 0
                              ? "Hủy hợp đồng & xử lý cọc"
                              : "Hủy hợp đồng"}
                          </button>
                        </>
                      )}
                      {detail.status === "PendingStart" &&
                        detail.workflow === "Invitation" && (
                          <>
                            <p className="ct-member-note" role="status">
                              Đã có người thuê xác nhận tham gia. Hợp đồng tự có
                              hiệu lực từ {displayDate(detail.startDate)}; những
                              người còn lại chỉ được tính là thành viên sau khi
                              tự xác nhận.
                            </p>
                            <button
                              type="button"
                              className="contract-button contract-button--danger"
                              disabled={busy}
                              onClick={() => {
                                if (Number(detail.depositHeld) > 0) {
                                  setCancelDepositOpen(true);
                                  return;
                                }
                                setConfirmToast({
                                  title: "Xác nhận hủy hợp đồng",
                                  message: `Bạn có chắc muốn hủy hợp đồng ${detail.contractCode} đang chờ ngày bắt đầu (${displayDate(detail.startDate)})?`,
                                  confirmLabel: "Xác nhận hủy hợp đồng",
                                  cancelLabel: "Đóng",
                                  onConfirm: () =>
                                    run(
                                      () =>
                                        contractApi.cancel(
                                          propertyId,
                                          contractId,
                                        ),
                                      "Đã hủy hợp đồng.",
                                    ),
                                });
                              }}
                            >
                              {Number(detail.depositHeld) > 0
                                ? "Hủy hợp đồng & xử lý cọc"
                                : "Hủy hợp đồng"}
                            </button>
                          </>
                        )}
                      {detail.status === "PendingCancelSettlement" && (
                        <>
                          <p className="ct-member-note" role="status">
                            Hợp đồng đang chờ hoàn tất xử lý khoản cọc đang giữ
                            ({money(detail.depositHeld)}) trước khi đóng hủy.
                          </p>
                          <button
                            type="button"
                            className="contract-button contract-button--danger"
                            disabled={busy}
                            onClick={() => setCancelDepositOpen(true)}
                          >
                            Tiếp tục xử lý hủy &amp; cọc
                          </button>
                        </>
                      )}
                      {detail.status === "Active" && (
                        <button
                          type="button"
                          className="contract-button contract-button--ghost"
                          disabled={busy}
                          onClick={() => setStartExitOpen(true)}
                        >
                          Bắt đầu kết thúc sớm
                        </button>
                      )}
                    </div>
                  </aside>
                </div>
                {detail.workflow === "Invitation" ? (
                  <ContractDocuments
                    propertyId={propertyId}
                    contractId={contractId}
                    offerVersion={detail.offerVersion}
                    owner
                    canEdit={detail.status === "Draft"}
                  />
                ) : (
                  <LandlordRules
                    propertyId={propertyId}
                    contractId={contractId}
                    detail={detail}
                    navigate={navigate}
                  />
                )}
                {["PendingMoveOut", "PendingSettlement"].includes(
                  detail.status,
                ) && (
                  <EarlyExitFlow
                    propertyId={propertyId}
                    contract={detail}
                    navigate={navigate}
                  />
                )}
                <CancelWithDepositFlow
                  propertyId={propertyId}
                  contract={detail}
                  depositInvoice={depositInvoice}
                  open={cancelDepositOpen}
                  onClose={() => setCancelDepositOpen(false)}
                  onChanged={async () => {
                    setDetail(await contractApi.detail(propertyId, contractId));
                    setDepositRevision((value) => value + 1);
                  }}
                />
                <StartEarlyExitModal
                  open={startExitOpen}
                  busy={busy}
                  contractCode={detail.contractCode}
                  onClose={() => setStartExitOpen(false)}
                  onConfirm={async (reason) => {
                    const ok = await run(
                      () =>
                        contractApi.terminate(propertyId, contractId, reason),
                      "Hợp đồng đã chuyển sang chờ bàn giao.",
                    );
                    if (ok) {
                      setStartExitOpen(false);
                      routeTo(
                        navigate,
                        `/${propertyId}/${contractId}/settlement`,
                      );
                    }
                    return ok;
                  }}
                />
                {(detail.status === "Terminated" ||
                  detail.status === "Cancelled") &&
                  detail.hasSettlement && (
                    <>
                      {Number(detail.outstandingAmount) > 0 && (
                        <section className="ct-card ct-exit-launch">
                          <div>
                            <h2>
                              Công nợ treo sau đóng hợp đồng ·{" "}
                              {money(detail.outstandingAmount)}
                            </h2>
                            <p>
                              Hợp đồng đã kết thúc nhưng vẫn còn hóa đơn chưa
                              thu đủ. Mở trang tất toán để theo dõi và ghi nhận
                              thu hồi nợ.
                            </p>
                          </div>
                          <button
                            type="button"
                            className="contract-button contract-button--secondary"
                            onClick={() =>
                              routeTo(
                                navigate,
                                `/${propertyId}/${contractId}/settlement`,
                              )
                            }
                          >
                            Xem biên bản &amp; Thu hồi nợ →
                          </button>
                        </section>
                      )}
                      <SettlementRefundEvidencePanel
                        propertyId={propertyId}
                        contractId={contractId}
                      />
                    </>
                  )}
                {needsSettlement(detail) && (
                  <div
                    className="contract-message contract-message--warning"
                    role="status"
                  >
                    <strong>Cần đối chiếu tất toán.</strong> Còn nợ{" "}
                    {money(detail.outstandingAmount)} · Cọc đang giữ{" "}
                    {money(detail.depositHeld)}
                    {detail.hasDraftInvoices ? " · Có hóa đơn nháp" : ""}
                    {!detail.hasSettlement ? " · Chưa có bản ghi tất toán" : ""}
                  </div>
                )}
                <section className="ct-card" id="contract-members">
                  <h2>
                    Người tham gia hợp đồng (
                    {detail.workflow === "Invitation"
                      ? detailMemberSummary.officialCount
                      : detail.tenants?.length || 0}
                    )
                    {detail.workflow === "Invitation" &&
                      detailMemberSummary.pendingCount > 0 && (
                        <span className="ct-member-count-sub">
                          · {detailMemberSummary.pendingCount} đang chờ xác nhận
                        </span>
                      )}
                  </h2>
                  <p className="ct-member-note">
                    {detail.workflow === "Invitation"
                      ? "Hợp đồng sẽ được kích hoạt ngay khi có người thuê đồng ý tham gia. Mỗi thành viên còn lại tự xác nhận để được tính là thành viên phòng."
                      : detailFamilyMode
                        ? "Một người đứng tên; người thân chỉ được duyệt cư trú."
                        : "Mỗi người đồng thuê đứng tên và tự chấp thuận nội quy."}
                  </p>
                  <div className="ct-service-review" role="note">
                    <div className="ct-service-review__body">
                      <Info
                        size={16}
                        className="ct-service-review__icon"
                        aria-hidden="true"
                      />
                      <span className="ct-service-review__text">
                        Khi thêm hoặc ghi ngày rời của một người, hãy rà lại số
                        lượng dịch vụ tính theo người hoặc phương tiện. Bạn có
                        thể chỉnh sửa dịch vụ theo hợp đồng ngay tại đây để áp
                        dụng cho các hóa đơn tiếp theo mà không ảnh hưởng hóa
                        đơn đã tạo.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="contract-button contract-button--secondary ct-btn-compact"
                      onClick={() => setServicesModalOpen(true)}
                    >
                      Rà dịch vụ phòng
                    </button>
                  </div>
                  <ContractServicesModal
                    open={servicesModalOpen}
                    propertyId={propertyId}
                    contractId={contractId}
                    roomId={detail.roomId}
                    roomNumber={detail.roomNumber}
                    contractCode={detail.contractCode}
                    onClose={() => setServicesModalOpen(false)}
                    onSaved={(msg) => notify?.(msg)}
                    onOpenRoomBilling={() =>
                      navigate(
                        `landlord/billing/rooms/${propertyId}/${detail.roomId}`,
                      )
                    }
                  />
                  {detail.tenants?.length ? (
                    <ul className="ct-people">
                      {detail.tenants.map((item) => (
                        <li
                          key={item.id}
                          className={`ct-tenant-card ${
                            item.leaveDate ? "is-left" : ""
                          }`}
                        >
                          <div className="ct-tenant-main">
                            <span
                              className="ct-tenant-avatar"
                              aria-hidden="true"
                            >
                              {initials(item.fullName)}
                            </span>
                            <div className="ct-tenant-info">
                              <div className="ct-tenant-title">
                                <strong className="ct-tenant-name">
                                  {item.fullName}
                                </strong>
                                {item.isContactPerson && (
                                  <span
                                    className="ct-contact-badge"
                                    title="Người liên hệ chính của hợp đồng"
                                  >
                                    <Star
                                      size={11}
                                      strokeWidth={2.5}
                                      aria-hidden="true"
                                    />
                                    Người liên hệ
                                  </span>
                                )}
                              </div>
                              <div className="ct-tenant-meta">
                                <span className="ct-tenant-meta__item">
                                  {item.email || "Chưa có email"}
                                </span>
                                <span
                                  className="ct-meta-dot"
                                  aria-hidden="true"
                                >
                                  ·
                                </span>
                                <span className="ct-tenant-meta__item">
                                  Vào ở {displayDate(item.joinDate)}
                                </span>
                                {item.leaveDate && (
                                  <>
                                    <span
                                      className="ct-meta-dot"
                                      aria-hidden="true"
                                    >
                                      ·
                                    </span>
                                    <span className="ct-tenant-meta__item ct-tenant-meta__leave">
                                      Đã rời {displayDate(item.leaveDate)}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="ct-tenant-badges">
                            <span
                              className={`ct-role-badge ct-role-badge--${
                                item.role === "AuthorizedOccupant"
                                  ? "occupant"
                                  : "party"
                              }`}
                            >
                              {item.role === "AuthorizedOccupant"
                                ? "Người cùng ở"
                                : "Người đứng tên"}
                            </span>

                            {detail.workflow === "Invitation" ? (
                              <span
                                className={`ct-approval-badge ct-approval-badge--${item.invitationAcceptedOfferVersion === detail.offerVersion ? "accepted" : "pending"}`}
                              >
                                {item.invitationAcceptedOfferVersion ===
                                detail.offerVersion ? (
                                  <Check size={12} aria-hidden="true" />
                                ) : (
                                  <Clock size={12} aria-hidden="true" />
                                )}
                                {item.invitationAcceptedOfferVersion ===
                                detail.offerVersion
                                  ? "Đã xác nhận tham gia"
                                  : "Chờ tự xác nhận"}
                              </span>
                            ) : item.role === "AuthorizedOccupant" ? (
                              <span
                                className={`ct-approval-badge ct-approval-badge--${
                                  item.residenceApprovedAt
                                    ? "approved"
                                    : "pending"
                                }`}
                              >
                                {item.residenceApprovedAt ? (
                                  <Check
                                    size={12}
                                    strokeWidth={2.5}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Clock
                                    size={12}
                                    strokeWidth={2.5}
                                    aria-hidden="true"
                                  />
                                )}
                                {item.residenceApprovedAt
                                  ? "Được duyệt cư trú"
                                  : "Chờ duyệt cư trú"}
                              </span>
                            ) : (
                              <span
                                className={`ct-approval-badge ct-approval-badge--${
                                  item.hasAcceptedCurrentRules
                                    ? "accepted"
                                    : "pending"
                                }`}
                              >
                                {item.hasAcceptedCurrentRules ? (
                                  <Check
                                    size={12}
                                    strokeWidth={2.5}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Clock
                                    size={12}
                                    strokeWidth={2.5}
                                    aria-hidden="true"
                                  />
                                )}
                                {item.hasAcceptedCurrentRules
                                  ? "Đã chấp thuận nội quy"
                                  : "Chờ chấp thuận nội quy"}
                              </span>
                            )}
                          </div>

                          {(() => {
                            const canCancelPending = canCancelPendingMember(
                              detail,
                              item,
                            );
                            const isPendingInvite = isPendingInvitationMember(
                              detail,
                              item,
                            );
                            const canSetContact =
                              (detail.status === "Draft" ||
                                (detail.status === "Active" &&
                                  detail.workflow !== "Invitation")) &&
                              !item.leaveDate &&
                              !item.isContactPerson &&
                              item.role !== "AuthorizedOccupant";
                            const canLeave =
                              detail.status === "Active" &&
                              !item.leaveDate &&
                              !isPendingInvite &&
                              detailMemberSummary.officialCount > 1;
                            if (
                              !canCancelPending &&
                              !canSetContact &&
                              !canLeave
                            ) {
                              return null;
                            }
                            return (
                              <div className="ct-tenant-actions">
                                {canCancelPending &&
                                  (confirmCancelMemberId === item.id ? (
                                    <span className="ct-cancel-invite-confirm">
                                      <button
                                        type="button"
                                        className="contract-button contract-button--danger ct-btn-compact"
                                        disabled={busy}
                                        onClick={() =>
                                          run(
                                            async () => {
                                              await contractApi.removePendingTenant(
                                                propertyId,
                                                contractId,
                                                item.id,
                                              );
                                              setConfirmCancelMemberId("");
                                            },
                                            detail.status === "Active"
                                              ? "Đã hủy lời mời và xóa người này khỏi danh sách chờ."
                                              : "Đã xóa người thuê khỏi hợp đồng.",
                                          )
                                        }
                                      >
                                        {detail.status === "Active"
                                          ? "Xác nhận hủy"
                                          : "Xác nhận xóa"}
                                      </button>
                                      <button
                                        type="button"
                                        className="contract-button contract-button--ghost ct-btn-compact"
                                        disabled={busy}
                                        onClick={() =>
                                          setConfirmCancelMemberId("")
                                        }
                                      >
                                        Giữ lại
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      className="contract-button contract-button--ghost ct-btn-compact"
                                      disabled={busy}
                                      onClick={() => {
                                        if (
                                          detail.status !== "Active" &&
                                          isSoleActiveMember(detail, item)
                                        ) {
                                          setConfirmCancelMemberId("");
                                          const hasHeldDeposit =
                                            Number(detail.depositHeld) > 0;
                                          setConfirmToast({
                                            title:
                                              "Xóa người thuê duy nhất sẽ hủy hợp đồng",
                                            message: hasHeldDeposit
                                              ? `Hợp đồng ${detail.contractCode} hiện chỉ có duy nhất 1 người thuê (${item.fullName}) và đang giữ cọc ${money(detail.depositHeld)}. Nếu xóa người này nghĩa là hủy hợp đồng và cần xử lý khoản cọc. Bạn có muốn mở quy trình hủy hợp đồng có cọc không?`
                                              : `Hợp đồng ${detail.contractCode} hiện chỉ có duy nhất 1 người thuê (${item.fullName}). Nếu xóa người này nghĩa là hủy hợp đồng${Number(detail.depositAmount) > 0 ? " và hủy hóa đơn cọc chưa có giao dịch (nếu có)" : ""}. Bạn có chắc muốn hủy hợp đồng không?`,
                                            confirmLabel: hasHeldDeposit
                                              ? "Mở xử lý hủy & cọc"
                                              : "Xác nhận hủy hợp đồng",
                                            cancelLabel: "Giữ lại",
                                            onConfirm: () => {
                                              if (hasHeldDeposit) {
                                                setCancelDepositOpen(true);
                                                return;
                                              }
                                              return run(
                                                () =>
                                                  contractApi.cancel(
                                                    propertyId,
                                                    contractId,
                                                  ),
                                                detail.status === "Draft"
                                                  ? "Đã hủy bản nháp hợp đồng."
                                                  : "Đã hủy hợp đồng.",
                                              );
                                            },
                                          });
                                          return;
                                        }
                                        setConfirmCancelMemberId(item.id);
                                      }}
                                    >
                                      {detail.status === "Draft"
                                        ? "Xóa khỏi nháp"
                                        : detail.status === "Active"
                                          ? "Hủy lời mời"
                                          : "Xóa khỏi hợp đồng"}
                                    </button>
                                  ))}
                                {canSetContact && (
                                  <button
                                    type="button"
                                    className="contract-button contract-button--secondary ct-btn-compact"
                                    disabled={busy}
                                    onClick={() =>
                                      run(
                                        () =>
                                          contractApi.setContact(
                                            propertyId,
                                            contractId,
                                            item.id,
                                          ),
                                        "Đã chuyển người liên hệ.",
                                      )
                                    }
                                  >
                                    Đặt làm người liên hệ
                                  </button>
                                )}
                                {canLeave && (
                                  <button
                                    type="button"
                                    className="contract-button contract-button--ghost ct-btn-compact"
                                    disabled={busy}
                                    onClick={() => {
                                      const leaveDate = window.prompt(
                                        "Ngày rời (yyyy-mm-dd)",
                                        today(),
                                      );
                                      if (
                                        leaveDate &&
                                        /^\d{4}-\d{2}-\d{2}$/.test(leaveDate)
                                      )
                                        run(
                                          () =>
                                            contractApi.leave(
                                              propertyId,
                                              contractId,
                                              item.id,
                                              leaveDate,
                                            ),
                                          "Đã ghi ngày rời. Hãy rà lại dịch vụ của phòng nếu số lượng cần đổi.",
                                        );
                                    }}
                                  >
                                    Ghi ngày rời
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="ct-people-empty">
                      <p>
                        Chưa có người thuê. Cần thêm người thuê trước khi kích
                        hoạt.
                      </p>
                    </div>
                  )}
                  {detail.status === "Active" &&
                    detailMemberSummary.officialCount === 1 && (
                      <p className="ct-exit-help">
                        Người thuê cuối cùng rời phòng: dùng “Bắt đầu kết thúc
                        sớm” để bàn giao và quyết toán hợp đồng.
                      </p>
                    )}
                  {["Draft", "Active"].includes(detail.status) && (
                    <div className="ct-add-tenant">
                      <button
                        type="button"
                        className="contract-button contract-button--secondary ct-add-tenant-toggle"
                        aria-expanded={showAddTenant}
                        aria-controls="ct-add-tenant-panel"
                        onClick={() => {
                          setShowAddTenant((value) => !value);
                          setAddTenantStep("select");
                          setTenantSearch("");
                          setExtraTenantId("");
                          setShowDetailLookup(false);
                          setDetailLookupPhone("");
                          setDetailLookupCitizenId("");
                          setDetailLookupError("");
                          setExtraJoinDate(
                            detail.startDate > today()
                              ? detail.startDate
                              : today(),
                          );
                          setExtraTenantRole(
                            detailFamilyMode && detailHasParty
                              ? "AuthorizedOccupant"
                              : "ContractParty",
                          );
                        }}
                      >
                        <Plus size={16} />{" "}
                        {showAddTenant
                          ? "Đóng phần thêm người thuê"
                          : "Thêm người thuê"}
                      </button>
                      {showAddTenant && (
                        <div
                          id="ct-add-tenant-panel"
                          className="ct-add-tenant-panel"
                        >
                          <div className="ct-add-steps" aria-live="polite">
                            <span>
                              {addTenantStep === "select" ? (
                                <strong>Bước 1/2: Chọn người thuê</strong>
                              ) : (
                                "Bước 1/2: Chọn người thuê"
                              )}
                            </span>
                            <span>→</span>
                            <span>
                              {addTenantStep === "confirm" ? (
                                <strong>
                                  Bước 2/2: Xác nhận &amp; gửi yêu cầu
                                </strong>
                              ) : (
                                "Bước 2/2: Xác nhận & gửi yêu cầu"
                              )}
                            </span>
                          </div>

                          {detailAtCapacity && (
                            <p className="ct-member-warning" role="status">
                              Phòng đã đủ sức chứa (
                              {detailMemberSummary.activeSlotCount}/
                              {detailRoom.maxOccupants} người, gồm cả lời mời
                              đang chờ). Hãy hủy lời mời chờ nếu muốn đổi người
                              khác.
                            </p>
                          )}

                          {addTenantStep === "select" ? (
                            <>
                              <div className="ct-add-lookup-row">
                                <span className="ct-member-note">
                                  {detail.workflow === "Invitation"
                                    ? "Người được thêm cần có tài khoản để nhận và tự xác nhận lời mời."
                                    : "Chọn hồ sơ người thuê trong hệ thống để thêm vào hợp đồng."}
                                </span>
                                <button
                                  type="button"
                                  className="contract-button contract-button--ghost ct-btn-compact"
                                  onClick={() => {
                                    setShowDetailLookup((v) => !v);
                                    setDetailLookupError("");
                                  }}
                                >
                                  <Search size={14} aria-hidden="true" />{" "}
                                  {showDetailLookup
                                    ? "Ẩn tra cứu SĐT + CCCD"
                                    : "Tra cứu tài khoản (SĐT + CCCD)"}
                                </button>
                              </div>

                              {showDetailLookup && (
                                <div className="ct-lookup-box">
                                  <div className="ct-lookup-fields">
                                    <label>
                                      Số điện thoại
                                      <input
                                        type="tel"
                                        value={detailLookupPhone}
                                        onChange={(e) =>
                                          setDetailLookupPhone(e.target.value)
                                        }
                                        placeholder="VD: 0987654321"
                                      />
                                    </label>
                                    <label>
                                      Số CCCD
                                      <input
                                        type="text"
                                        value={detailLookupCitizenId}
                                        onChange={(e) =>
                                          setDetailLookupCitizenId(
                                            e.target.value,
                                          )
                                        }
                                        placeholder="Nhập đúng số CCCD"
                                      />
                                    </label>
                                  </div>
                                  {detailLookupError && (
                                    <p className="form-error" role="alert">
                                      {detailLookupError}
                                    </p>
                                  )}
                                  <button
                                    type="button"
                                    className="contract-button contract-button--secondary ct-btn-compact"
                                    disabled={
                                      detailLookupBusy ||
                                      !detailLookupPhone.trim() ||
                                      !detailLookupCitizenId.trim()
                                    }
                                    onClick={handleDetailLookup}
                                  >
                                    {detailLookupBusy
                                      ? "Đang tra cứu…"
                                      : "Tìm & chọn tài khoản"}
                                  </button>
                                </div>
                              )}

                              <label>
                                Tìm trong danh sách bằng tên, email hoặc số điện
                                thoại
                                <input
                                  type="search"
                                  value={tenantSearch}
                                  onChange={(event) => {
                                    setTenantSearch(event.target.value);
                                  }}
                                  placeholder="Nhập tên, email hoặc số điện thoại…"
                                />
                              </label>
                              {detailFamilyMode && (
                                <p className="ct-member-note">
                                  {detailHasParty
                                    ? detail.workflow === "Invitation"
                                      ? "Người đứng tên đã được chọn. Người thêm vào sẽ là người cùng ở và cần tự xác nhận lời mời."
                                      : "Người đứng tên đã được chọn. Người thêm vào sẽ là người thân được duyệt cư trú, không cần tài khoản."
                                    : "Chọn người đứng tên trước. Người này cần tài khoản liên kết."}
                                </p>
                              )}
                              <div className="ct-tenant-list">
                                {!tenantSearch.trim() && !extraTenant ? (
                                  <p className="ct-empty-text">
                                    Nhập thông tin để tìm hoặc dùng “Tra cứu tài
                                    khoản (SĐT + CCCD)” cho khách tự đăng ký.
                                  </p>
                                ) : matchingTenants.length ? (
                                  matchingTenants.map((item) => {
                                    const missingAccount =
                                      detail.workflow === "Invitation" &&
                                      !item.userId;
                                    const inContract = alreadyInContract(item);
                                    return (
                                      <button
                                        key={item.id}
                                        type="button"
                                        className={
                                          extraTenantId === item.id
                                            ? "is-selected"
                                            : ""
                                        }
                                        onClick={() =>
                                          setExtraTenantId(item.id)
                                        }
                                        disabled={inContract || missingAccount}
                                      >
                                        <strong>{item.fullName}</strong>
                                        <span>
                                          {item.email || "Chưa có email"} ·{" "}
                                          {item.phoneNumber || "Chưa có SĐT"} ·{" "}
                                          {item.userId
                                            ? "Có tài khoản"
                                            : "Chưa có tài khoản"}
                                        </span>
                                        <small>
                                          {inContract
                                            ? "Đã trong hợp đồng"
                                            : missingAccount
                                              ? "Cần tài khoản"
                                              : extraTenantId === item.id
                                                ? "Đã chọn"
                                                : "Chọn"}
                                        </small>
                                      </button>
                                    );
                                  })
                                ) : (
                                  <p className="ct-empty-text">
                                    Không tìm thấy người thuê phù hợp trong danh
                                    sách. Hãy thử tra cứu theo SĐT + CCCD.
                                  </p>
                                )}
                              </div>
                              {extraTenant && (
                                <p className="ct-member-note">
                                  Đã chọn:{" "}
                                  <strong>{extraTenant.fullName}</strong> (
                                  {extraTenant.phoneNumber ||
                                    extraTenant.email ||
                                    "Chưa có liên hệ"}
                                  )
                                </p>
                              )}
                              <div className="ct-add-tenant-actions">
                                <label>
                                  Ngày vào ở
                                  <DatePicker
                                    value={extraJoinDate}
                                    min={detail.startDate}
                                    onChange={setExtraJoinDate}
                                  />
                                </label>
                                <button
                                  className="contract-button contract-button--primary"
                                  type="button"
                                  disabled={
                                    busy ||
                                    detailAtCapacity ||
                                    !extraTenant ||
                                    alreadyInContract(extraTenant) ||
                                    (detail.workflow === "Invitation" &&
                                      !extraTenant.userId)
                                  }
                                  onClick={() => setAddTenantStep("confirm")}
                                >
                                  Tiếp tục xác nhận
                                </button>
                              </div>
                            </>
                          ) : (
                            <div className="ct-add-confirm-box">
                              <dl className="ct-add-confirm-summary">
                                <div>
                                  <dt>Người được thêm</dt>
                                  <dd>{extraTenant?.fullName || "—"}</dd>
                                </div>
                                <div>
                                  <dt>Liên hệ</dt>
                                  <dd>
                                    {extraTenant?.phoneNumber ||
                                      extraTenant?.email ||
                                      "—"}
                                  </dd>
                                </div>
                                <div>
                                  <dt>Vai trò</dt>
                                  <dd>
                                    {extraTenantRole === "AuthorizedOccupant"
                                      ? "Người cùng ở"
                                      : "Người đứng tên"}
                                  </dd>
                                </div>
                                <div>
                                  <dt>Ngày vào ở</dt>
                                  <dd>{displayDate(extraJoinDate)}</dd>
                                </div>
                              </dl>
                              <p className="ct-add-confirm-notice" role="note">
                                {detail.workflow === "Invitation" &&
                                detail.status === "Active"
                                  ? "Sau khi xác nhận, hệ thống sẽ tự động gửi yêu cầu tham gia hợp đồng tới tài khoản người này. Người này chỉ chính thức được thêm vào hợp đồng sau khi đồng ý. Trong thời gian chờ, chủ trọ hoặc Manager có thể chủ động hủy lời mời bất cứ lúc nào."
                                  : "Xác nhận thêm người thuê này vào hợp đồng với ngày vào ở và vai trò như trên."}
                              </p>
                              <div className="ct-add-confirm-actions">
                                <button
                                  type="button"
                                  className="contract-button contract-button--ghost"
                                  disabled={busy}
                                  onClick={() => setAddTenantStep("select")}
                                >
                                  Quay lại chỉnh sửa
                                </button>
                                <button
                                  className="contract-button contract-button--primary"
                                  type="button"
                                  disabled={busy || !extraTenant}
                                  onClick={() =>
                                    run(
                                      async () => {
                                        const call = buildAddContractMemberCall(
                                          detail,
                                          extraTenant,
                                          {
                                            joinDate: extraJoinDate,
                                            role: extraTenantRole,
                                          },
                                        );
                                        await contractApi[call.method](
                                          propertyId,
                                          contractId,
                                          call.body,
                                        );
                                        setExtraTenantId("");
                                        setTenantSearch("");
                                        setAddTenantStep("select");
                                        setShowDetailLookup(false);
                                        setShowAddTenant(false);
                                      },
                                      detail.workflow === "Invitation" &&
                                        detail.status === "Active"
                                        ? `Đã gửi yêu cầu tham gia hợp đồng tới ${extraTenant?.fullName}. Người này sẽ chính thức tham gia sau khi đồng ý.`
                                        : extraTenantRole ===
                                            "AuthorizedOccupant"
                                          ? "Đã duyệt người cùng ở. Hãy rà lại dịch vụ của phòng."
                                          : "Đã thêm người đứng tên. Hãy rà lại dịch vụ của phòng.",
                                    )
                                  }
                                >
                                  {detail.workflow === "Invitation" &&
                                  detail.status === "Active"
                                    ? "Xác nhận & gửi yêu cầu"
                                    : "Xác nhận thêm"}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        ) : (
          <div className="contract-empty">
            <strong>Không tìm thấy hợp đồng</strong>
          </div>
        ))}
      {confirmToast && (
        <div
          className="ct-confirm-toast-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setConfirmToast(null);
            }
          }}
        >
          <div
            className={`ct-confirm-toast${confirmToast.tone === "primary" ? " ct-confirm-toast--primary" : ""}`}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ct-confirm-toast-title"
            aria-describedby="ct-confirm-toast-desc"
          >
            <div className="ct-confirm-toast__head">
              <div
                className="ct-confirm-toast__title"
                id="ct-confirm-toast-title"
              >
                {confirmToast.tone === "primary" ? (
                  <Info size={18} aria-hidden="true" />
                ) : (
                  <AlertCircle size={18} aria-hidden="true" />
                )}
                <span>{confirmToast.title}</span>
              </div>
              <button
                type="button"
                className="ct-confirm-toast__close"
                aria-label="Đóng hộp xác nhận"
                disabled={busy}
                onClick={() => setConfirmToast(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <p className="ct-confirm-toast__body" id="ct-confirm-toast-desc">
              {confirmToast.message}
            </p>
            <div className="ct-confirm-toast__actions">
              <button
                type="button"
                className="contract-button contract-button--ghost ct-btn-compact"
                disabled={busy}
                onClick={() => setConfirmToast(null)}
              >
                {confirmToast.cancelLabel || "Hủy"}
              </button>
              <button
                type="button"
                className={`contract-button ${confirmToast.tone === "primary" ? "contract-button--primary" : "contract-button--danger"} ct-btn-compact`}
                disabled={busy}
                onClick={async () => {
                  const action = confirmToast.onConfirm;
                  await action?.();
                  setConfirmToast(null);
                }}
              >
                {busy ? "Đang xử lý…" : confirmToast.confirmLabel || "Xác nhận"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

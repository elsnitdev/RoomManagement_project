import { useEffect, useState } from "react";
import { Button, Field, Heading, Icon } from "./ui";
import { useAuth } from "./contexts/AuthContext";
import { getMyProfile, updateMyProfile } from "./services/api/userApi";
import ChangePasswordCard from "./components/ChangePasswordCard";

function roleLabel(role, fallbackRole) {
  if (role === "Admin" || fallbackRole === "admin") return "Quản trị viên";
  if (role === "Manager") return "Quản lý khu trọ";
  if (role === "Tenant" || fallbackRole === "tenant") return "Người thuê";
  return "Chủ trọ";
}

function initialsOf(name, role) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return role === "Admin" ? "AD" : "ND";
}

function toProfileState(data, fallbackUser) {
  const source = data || fallbackUser || {};
  return {
    fullName: source.fullName ?? "",
    email: source.email ?? "",
    phoneNumber: source.phoneNumber ?? "",
    citizenId: source.citizenId ?? "",
    dateOfBirth: source.dateOfBirth
      ? String(source.dateOfBirth).split("T")[0]
      : "",
    address: source.address ?? "",
  };
}

export default function Profile({ role, notify }) {
  const { user, updateUser } = useAuth();
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [profile, setProfile] = useState(() => toProfileState(null, user));
  const [draft, setDraft] = useState(() => toProfileState(null, user));

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    getMyProfile()
      .then((res) => {
        if (!active || !res?.data) return;
        const next = toProfileState(res.data, user);
        setProfile(next);
        setDraft(next);
        updateUser?.(res.data);
      })
      .catch((err) => {
        if (active) {
          setLoadError(err.message || "Không thể tải hồ sơ cá nhân.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id, updateUser]);

  async function save(event) {
    event.preventDefault();
    if (!editing || saving) return;
    setError("");
    setSaving(true);
    try {
      const payload = {
        fullName: (draft.fullName || "").trim() || null,
        phoneNumber: (draft.phoneNumber || "").trim() || null,
        citizenId: (draft.citizenId || "").trim() || null,
        dateOfBirth: draft.dateOfBirth || null,
        address: (draft.address || "").trim() || null,
      };
      const res = await updateMyProfile(payload);
      const next = toProfileState(res?.data, { ...user, ...payload });
      if (res?.data) updateUser?.(res.data);
      setProfile(next);
      setDraft(next);
      setEditing(false);
      notify?.("Cập nhật thông tin hồ sơ thành công.");
    } catch (err) {
      setError(err.message || "Không thể cập nhật hồ sơ cá nhân.");
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    setDraft(profile);
    setError("");
    setEditing(false);
  }

  const displayName = profile.fullName || user?.userName || "Người dùng";
  const displayEmail = profile.email || user?.email || "Chưa có email";
  const isProfileComplete = Boolean(
    profile.fullName && profile.phoneNumber && profile.address,
  );

  return (
    <>
      <Heading
        eyebrow="THÔNG TIN CÁ NHÂN"
        title="Hồ sơ của tôi"
        description="Xem, cập nhật thông tin cá nhân và quản lý mật khẩu tài khoản."
        action={
          !editing && (
            <Button
              variant="secondary"
              disabled={loading}
              onClick={() => {
                setError("");
                setEditing(true);
              }}
            >
              Chỉnh sửa hồ sơ
            </Button>
          )
        }
      />
      <section className="content-card profile-card">
        <div className="profile-head">
          <span className="profile-avatar">
            {initialsOf(displayName, user?.role)}
          </span>
          <div>
            <h2>{displayName}</h2>
            <p>
              {roleLabel(user?.role, role)} · {displayEmail}
            </p>
          </div>
          {isProfileComplete && (
            <span className="profile-complete">
              <Icon name="check" size={15} /> Hồ sơ đầy đủ
            </span>
          )}
        </div>
        {loading && (
          <p role="status" style={{ margin: "0 0 0.75rem", color: "var(--muted, #5c6f82)" }}>
            Đang tải thông tin hồ sơ...
          </p>
        )}
        {loadError && (
          <p className="form-error" role="alert">
            {loadError}
          </p>
        )}
        <form onSubmit={save} className="form-grid profile-form">
          <Field label="Họ và tên" required>
            <input
              required
              disabled={!editing || saving}
              value={draft.fullName}
              onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
            />
          </Field>
          <Field label="Email">
            <input disabled value={draft.email} readOnly />
          </Field>
          <Field label="Số điện thoại">
            <input
              disabled={!editing || saving}
              value={draft.phoneNumber}
              maxLength={10}
              placeholder="0912345678"
              onChange={(e) =>
                setDraft({ ...draft, phoneNumber: e.target.value })
              }
            />
          </Field>
          <Field label="Số CCCD">
            <input
              disabled={!editing || saving}
              value={draft.citizenId}
              maxLength={12}
              placeholder="12 chữ số"
              onChange={(e) =>
                setDraft({ ...draft, citizenId: e.target.value })
              }
            />
          </Field>
          <Field label="Ngày sinh">
            <input
              disabled={!editing || saving}
              type="date"
              value={draft.dateOfBirth}
              onChange={(e) =>
                setDraft({ ...draft, dateOfBirth: e.target.value })
              }
            />
          </Field>
          <Field label="Địa chỉ thường trú" wide>
            <input
              disabled={!editing || saving}
              value={draft.address}
              onChange={(e) => setDraft({ ...draft, address: e.target.value })}
            />
          </Field>
          {error && (
            <p
              className="form-error"
              role="alert"
              style={{ gridColumn: "1 / -1", margin: 0 }}
            >
              {error}
            </p>
          )}
          {editing && (
            <div className="profile-actions">
              <Button variant="secondary" disabled={saving} onClick={cancel}>
                Hủy
              </Button>
              <button
                className="button button--primary"
                type="submit"
                disabled={saving}
              >
                {saving ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          )}
        </form>
      </section>

      <ChangePasswordCard
        email={profile.email || user?.email}
        mustChangePassword={Boolean(user?.mustChangePassword)}
        notify={notify}
      />
    </>
  );
}

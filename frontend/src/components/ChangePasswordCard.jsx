import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button, Field } from "../ui";
import {
  changePassword,
  requestChangePasswordOtp,
} from "../services/api/authApi";

export default function ChangePasswordCard({
  email,
  mustChangePassword = false,
  notify,
  variant = "default",
}) {
  const [form, setForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [otpCode, setOtpCode] = useState("");
  const [challenge, setChallenge] = useState(null);
  const [clock, setClock] = useState(0);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const expiresAt = challenge?.expiresAt ?? null;
  const secondsUntilResend = challenge
    ? Math.max(0, Math.ceil((challenge.resendAvailableAt - clock) / 1000))
    : 0;
  const secondsRemaining = challenge
    ? Math.max(0, Math.ceil((challenge.expiresAt - clock) / 1000))
    : 0;
  const codeExpired = challenge != null && clock >= challenge.expiresAt;

  useEffect(() => {
    if (expiresAt == null) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now >= expiresAt) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  async function handleSendOtp() {
    setError("");
    setStatusMessage("");
    setSendingOtp(true);
    try {
      const res = await requestChangePasswordOtp();
      const receipt = res?.data;
      const now = Date.now();
      const serverTime = Date.parse(receipt.serverTime);
      setChallenge({
        challengeId: receipt.challengeId,
        maskedEmail: receipt.maskedEmail || email,
        resendAvailableAt:
          now + (Date.parse(receipt.resendAvailableAt) - serverTime),
        expiresAt: now + (Date.parse(receipt.expiresAt) - serverTime),
      });
      setClock(now);
      setOtpCode("");
      setStatusMessage(
        `Đã gửi mã xác minh 6 chữ số đến ${receipt.maskedEmail || email}.`,
      );
    } catch (err) {
      setError(err.message || "Không thể gửi mã OTP. Vui lòng thử lại.");
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setStatusMessage("");

    if (form.newPassword.length < 6) {
      setError("Mật khẩu mới phải có ít nhất 6 ký tự.");
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      setError("Mật khẩu mới và mật khẩu xác nhận chưa khớp.");
      return;
    }
    if (form.currentPassword === form.newPassword) {
      setError("Mật khẩu mới phải khác mật khẩu hiện tại.");
      return;
    }

    if (!mustChangePassword) {
      if (!challenge) {
        setError("Vui lòng bấm gửi mã OTP và nhập mã xác minh từ email.");
        return;
      }
      if (Date.now() >= challenge.expiresAt) {
        setClock(Date.now());
        setError("Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.");
        return;
      }
      if (otpCode.length !== 6) {
        setError("Vui lòng nhập đủ 6 chữ số mã OTP.");
        return;
      }
    }

    setSubmitting(true);
    try {
      await changePassword({
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
        confirmPassword: form.confirmPassword,
        ...(mustChangePassword
          ? {}
          : { challengeId: challenge.challengeId, otpCode }),
      });
      setForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setOtpCode("");
      setChallenge(null);
      setStatusMessage("Đổi mật khẩu thành công.");
      notify?.("Đổi mật khẩu thành công.");
    } catch (err) {
      setError(err.message || "Không thể đổi mật khẩu. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  }

  const hasEmail = Boolean(email && String(email).trim());
  const containerClass =
    variant === "tenant" ? "tn-card tn-profile" : "content-card profile-card";

  return (
    <section
      className={containerClass}
      style={{ marginTop: "1rem" }}
      aria-label="Đổi mật khẩu"
    >
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: "0.75rem",
          marginBottom: "1rem",
          flexWrap: "wrap",
        }}
      >
        <div>
          <span className="eyebrow" style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
            <ShieldCheck size={14} aria-hidden="true" /> BẢO MẬT TÀI KHOẢN
          </span>
          <h2 style={{ margin: "0.2rem 0 0.25rem" }}>Đổi mật khẩu</h2>
          <p style={{ margin: 0, color: "var(--muted, #5c6f82)", fontSize: "0.9rem" }}>
            {hasEmail
              ? `Yêu cầu xác thực mã OTP gửi về email ${email} trước khi cập nhật mật khẩu mới.`
              : "Tài khoản chưa có địa chỉ email. Vui lòng cập nhật email để nhận mã OTP đổi mật khẩu."}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="form-grid profile-form">
        <Field label="Mật khẩu hiện tại" required>
          <input
            required
            type="password"
            autoComplete="current-password"
            value={form.currentPassword}
            disabled={submitting}
            onChange={(e) =>
              setForm((c) => ({ ...c, currentPassword: e.target.value }))
            }
            placeholder="Nhập mật khẩu hiện tại"
          />
        </Field>
        <Field label="Mật khẩu mới" required>
          <input
            required
            type="password"
            minLength={6}
            autoComplete="new-password"
            value={form.newPassword}
            disabled={submitting}
            onChange={(e) =>
              setForm((c) => ({ ...c, newPassword: e.target.value }))
            }
            placeholder="Ít nhất 6 ký tự"
          />
        </Field>
        <Field label="Xác nhận mật khẩu mới" required>
          <input
            required
            type="password"
            minLength={6}
            autoComplete="new-password"
            value={form.confirmPassword}
            disabled={submitting}
            onChange={(e) =>
              setForm((c) => ({ ...c, confirmPassword: e.target.value }))
            }
            placeholder="Nhập lại mật khẩu mới"
          />
        </Field>

        {!mustChangePassword && (
          <Field label="Mã xác minh OTP (Email)" required>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000-000"
                className="auth-verification-code"
                style={{ flex: "1 1 140px", minWidth: "130px" }}
                value={
                  otpCode.length > 3
                    ? `${otpCode.slice(0, 3)}-${otpCode.slice(3)}`
                    : otpCode
                }
                onChange={(e) =>
                  setOtpCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))
                }
                disabled={submitting || !challenge || codeExpired}
                required
              />
              <Button
                type="button"
                variant="secondary"
                disabled={
                  sendingOtp ||
                  submitting ||
                  !hasEmail ||
                  secondsUntilResend > 0
                }
                onClick={handleSendOtp}
              >
                {sendingOtp
                  ? "Đang gửi..."
                  : secondsUntilResend > 0
                    ? `Gửi lại (${secondsUntilResend}s)`
                    : challenge
                      ? "Gửi lại mã"
                      : "Gửi mã OTP"}
              </Button>
            </div>
            {challenge && !codeExpired && (
              <small style={{ display: "block", marginTop: "0.35rem", color: "var(--muted, #5c6f82)" }}>
                Mã có hiệu lực trong {Math.floor(secondsRemaining / 60)}:
                {String(secondsRemaining % 60).padStart(2, "0")}.
              </small>
            )}
            {codeExpired && (
              <small style={{ display: "block", marginTop: "0.35rem", color: "#b45309" }}>
                Mã đã hết hạn. Vui lòng bấm &ldquo;Gửi lại mã&rdquo;.
              </small>
            )}
          </Field>
        )}

        {statusMessage && (
          <p
            role="status"
            style={{
              gridColumn: "1 / -1",
              margin: 0,
              padding: "0.65rem 0.85rem",
              borderRadius: "8px",
              background: "#ecfdf5",
              color: "#065f46",
              fontSize: "0.875rem",
            }}
          >
            {statusMessage}
          </p>
        )}

        {error && (
          <p
            className="form-error"
            role="alert"
            style={{ gridColumn: "1 / -1", margin: 0 }}
          >
            {error}
          </p>
        )}

        <div className="profile-actions" style={{ gridColumn: "1 / -1" }}>
          <button
            className="button button--primary"
            type="submit"
            disabled={
              submitting ||
              (!mustChangePassword && (!challenge || codeExpired || otpCode.length !== 6))
            }
          >
            {submitting ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
          </button>
        </div>
      </form>
    </section>
  );
}

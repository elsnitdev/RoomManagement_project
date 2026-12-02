import { useEffect, useState } from "react";
import { Brand, Button, Field, Icon } from "./ui";
import { useAuth } from "./contexts/AuthContext";
import {
  changePassword,
  registerLandlord,
  registerTenant,
  requestForgotPasswordOtp,
  requestRegistrationEmailCode,
  resetPasswordWithOtp,
} from "./services/api/authApi";

function routeForRole(role) {
  if (role === "Admin") return "admin/overview";
  if (role === "Landlord" || role === "Manager") return "landlord/overview";
  if (role === "Tenant") return "tenant/overview";
  return null;
}

export default function Auth({ route, navigate }) {
  const [login, setLogin] = useState({
    identity: "",
    password: "",
  });
  const [registration, setRegistration] = useState({
    userName: "",
    email: "",
    password: "",
    confirmPassword: "",
    fullName: "",
    phoneNumber: "",
    citizenId: "",
    dateOfBirth: "",
    address: "",
  });
  const [tenantReg, setTenantReg] = useState({
    userName: "",
    fullName: "",
    phoneNumber: "",
    citizenId: "",
    dateOfBirth: "",
    gender: "",
    email: "",
    address: "",
    password: "",
    confirmPassword: "",
  });
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [forgotForm, setForgotForm] = useState({
    email: "",
    otpCode: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [forgotChallenge, setForgotChallenge] = useState(null);
  const [forgotClock, setForgotClock] = useState(0);
  const [forgotNotice, setForgotNotice] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [registrationName, setRegistrationName] = useState("");
  const [verification, setVerification] = useState(null);
  const [verificationClock, setVerificationClock] = useState(0);
  const [emailCode, setEmailCode] = useState("");
  const [verificationNotice, setVerificationNotice] = useState("");
  const [loginNotice, setLoginNotice] = useState("");
  const { user, signIn, signOut, updateUser } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isRegister = route === "register";
  const isTenantRegister = route === "tenant-register";
  const isPending = route === "pending";
  const isVerifyEmail = route === "verify-email";
  const isChangePassword = route === "change-password";
  const isForgotPassword = route === "forgot-password";
  const verificationDeadline = verification?.expiresAt;
  const forgotDeadline = forgotChallenge?.expiresAt;
  const forgotSecondsUntilResend = forgotChallenge
    ? Math.max(
        0,
        Math.ceil((forgotChallenge.resendAvailableAt - forgotClock) / 1000),
      )
    : 0;
  const forgotCodeExpired =
    forgotChallenge != null && forgotClock >= forgotDeadline;
  const secondsUntilResend = verification
    ? Math.max(
        0,
        Math.ceil((verification.resendAvailableAt - verificationClock) / 1000),
      )
    : 0;
  const codeExpired =
    verification != null && verificationClock >= verificationDeadline;

  useEffect(() => {
    if (!isVerifyEmail || verificationDeadline == null) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setVerificationClock(now);
      if (now >= verificationDeadline) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [isVerifyEmail, verificationDeadline]);

  useEffect(() => {
    if (!isForgotPassword || forgotDeadline == null) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setForgotClock(now);
      if (now >= forgotDeadline) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [isForgotPassword, forgotDeadline]);

  const updateLandlord = (key, value) =>
    setRegistration((current) => ({ ...current, [key]: value }));

  const updateTenant = (key, value) =>
    setTenantReg((current) => ({ ...current, [key]: value }));

  async function submitLogin(event) {
    event.preventDefault();
    setLoginNotice("");
    const userNameOrEmail = login.identity.trim();
    if (!userNameOrEmail || !login.password) {
      if (!userNameOrEmail && !login.password) {
        setError("Vui lòng nhập tên đăng nhập, SĐT hoặc email và mật khẩu.");
      } else if (!userNameOrEmail) {
        setError("Vui lòng nhập tên đăng nhập, SĐT hoặc email.");
      } else {
        setError("Vui lòng nhập mật khẩu.");
      }
      return;
    }

    setError("");
    setIsSubmitting(true);
    try {
      const result = await signIn({
        userNameOrEmail,
        password: login.password,
      });

      if (result.user?.mustChangePassword) {
        navigate("change-password");
        return;
      }

      const target = routeForRole(result.user?.role);
      if (target) {
        navigate(target);
      } else {
        signOut();
        setError("Giao diện cho vai trò này chưa được hỗ trợ.");
      }
    } catch (err) {
      setError(err.message || "Đăng nhập thất bại. Vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitRegistrationDetails(event, role) {
    event.preventDefault();
    const form = role === "Landlord" ? registration : tenantReg;
    if (form.password !== form.confirmPassword) {
      setError("Mật khẩu xác nhận chưa khớp.");
      return;
    }
    setError("");
    setIsSubmitting(true);
    try {
      const email = form.email.trim();
      const result = await requestRegistrationEmailCode({ email, role });
      setEmailChallenge(email, role, result.data);
      setLoginNotice("");
      setVerificationNotice("");
      navigate("verify-email");
    } catch (err) {
      setError(err.message || "Không thể gửi mã xác minh. Vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function setEmailChallenge(email, role, receipt) {
    const now = Date.now();
    const serverTime = Date.parse(receipt.serverTime);
    setVerification({
      email,
      role,
      challengeId: receipt.challengeId,
      resendAvailableAt:
        now + (Date.parse(receipt.resendAvailableAt) - serverTime),
      expiresAt: now + (Date.parse(receipt.expiresAt) - serverTime),
    });
    setVerificationClock(now);
    setEmailCode("");
  }

  function clearEmailVerification() {
    setVerification(null);
    setEmailCode("");
    setVerificationNotice("");
    setError("");
  }

  async function submitEmailVerification(event) {
    event.preventDefault();
    if (Date.now() >= verification.expiresAt) {
      setVerificationClock(Date.now());
      return;
    }
    setError("");
    setVerificationNotice("");
    setIsSubmitting(true);
    try {
      const { email, role, challengeId } = verification;
      const landlord = role === "Landlord";
      const form = landlord ? registration : tenantReg;
      if (form.email.trim() !== email) {
        clearEmailVerification();
        navigate(landlord ? "register" : "tenant-register");
        setError("Email đã thay đổi. Vui lòng gửi mã đến địa chỉ mới.");
        return;
      }
      const register = landlord ? registerLandlord : registerTenant;
      await register({
        ...form,
        email: form.email.trim(),
        userName: form.userName.trim() || null,
        fullName: form.fullName.trim(),
        phoneNumber: form.phoneNumber.trim(),
        citizenId: form.citizenId.trim(),
        address: form.address.trim(),
        challengeId,
        code: emailCode,
      });
      clearEmailVerification();
      if (landlord) {
        setRegistrationName(form.fullName.trim());
        setRegistration((current) => ({
          ...current,
          password: "",
          confirmPassword: "",
        }));
        navigate("pending");
      } else {
        setTenantReg((current) => ({
          ...current,
          password: "",
          confirmPassword: "",
        }));
        setLogin({ identity: email, password: "" });
        setLoginNotice("Tạo tài khoản thành công. Bạn có thể đăng nhập.");
        navigate("login");
      }
    } catch (err) {
      setError(err.message || "Không thể xác minh email. Vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function resendEmailCode() {
    setError("");
    setVerificationNotice("");
    setIsSubmitting(true);
    try {
      const { email, role } = verification;
      const result = await requestRegistrationEmailCode({ email, role });
      setEmailChallenge(email, role, result.data);
      setVerificationNotice(
        "Đã gửi mã mới. Vui lòng kiểm tra hộp thư của bạn.",
      );
    } catch (err) {
      setError(err.message || "Không thể gửi mã mới. Vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitForgotPasswordRequest(event) {
    event.preventDefault();
    const email = forgotForm.email.trim();
    if (!email) {
      setError("Vui lòng nhập địa chỉ email đăng ký.");
      return;
    }
    setError("");
    setForgotNotice("");
    setIsSubmitting(true);
    try {
      const result = await requestForgotPasswordOtp(email);
      const receipt = result?.data;
      const now = Date.now();
      const serverTime = Date.parse(receipt.serverTime);
      setForgotChallenge({
        email,
        maskedEmail: receipt.maskedEmail || email,
        challengeId: receipt.challengeId,
        resendAvailableAt:
          now + (Date.parse(receipt.resendAvailableAt) - serverTime),
        expiresAt: now + (Date.parse(receipt.expiresAt) - serverTime),
      });
      setForgotClock(now);
      setForgotForm((current) => ({ ...current, otpCode: "" }));
      setForgotNotice(
        result?.message ||
          "Nếu email tồn tại trong hệ thống, mã xác minh đã được gửi đến hộp thư của bạn.",
      );
    } catch (err) {
      setError(err.message || "Không thể gửi mã xác minh. Vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function resendForgotPasswordCode() {
    if (!forgotChallenge?.email) return;
    setError("");
    setForgotNotice("");
    setIsSubmitting(true);
    try {
      const result = await requestForgotPasswordOtp(forgotChallenge.email);
      const receipt = result?.data;
      const now = Date.now();
      const serverTime = Date.parse(receipt.serverTime);
      setForgotChallenge({
        email: forgotChallenge.email,
        maskedEmail: receipt.maskedEmail || forgotChallenge.email,
        challengeId: receipt.challengeId,
        resendAvailableAt:
          now + (Date.parse(receipt.resendAvailableAt) - serverTime),
        expiresAt: now + (Date.parse(receipt.expiresAt) - serverTime),
      });
      setForgotClock(now);
      setForgotForm((current) => ({ ...current, otpCode: "" }));
      setForgotNotice("Đã gửi mã mới. Vui lòng kiểm tra hộp thư của bạn.");
    } catch (err) {
      setError(err.message || "Không thể gửi lại mã. Vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitForgotPasswordReset(event) {
    event.preventDefault();
    if (!forgotChallenge) return;
    if (Date.now() >= forgotChallenge.expiresAt) {
      setForgotClock(Date.now());
      return;
    }
    if (forgotForm.newPassword.length < 6) {
      setError("Mật khẩu mới phải có ít nhất 6 ký tự.");
      return;
    }
    if (forgotForm.newPassword !== forgotForm.confirmPassword) {
      setError("Mật khẩu mới và mật khẩu xác nhận chưa khớp.");
      return;
    }
    if (forgotForm.otpCode.length !== 6) {
      setError("Vui lòng nhập đủ 6 chữ số mã OTP.");
      return;
    }
    setError("");
    setForgotNotice("");
    setIsSubmitting(true);
    try {
      await resetPasswordWithOtp({
        email: forgotChallenge.email,
        challengeId: forgotChallenge.challengeId,
        otpCode: forgotForm.otpCode,
        newPassword: forgotForm.newPassword,
        confirmPassword: forgotForm.confirmPassword,
      });
      const resetEmail = forgotChallenge.email;
      setForgotChallenge(null);
      setForgotForm({
        email: "",
        otpCode: "",
        newPassword: "",
        confirmPassword: "",
      });
      setLogin({ identity: resetEmail, password: "" });
      setLoginNotice(
        "Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.",
      );
      navigate("login");
    } catch (err) {
      setError(
        err.message ||
          "Không thể đặt lại mật khẩu. Vui lòng kiểm tra lại mã xác minh.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitChangePassword(event) {
    event.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setError("Mật khẩu mới và mật khẩu xác nhận chưa khớp.");
      return;
    }
    setError("");
    setIsSubmitting(true);
    try {
      const response = await changePassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
        confirmPassword: passwordForm.confirmPassword,
      });
      const updatedUser = response?.data || { mustChangePassword: false };
      updateUser({ ...updatedUser, mustChangePassword: false });
      const target =
        routeForRole(updatedUser.role || user?.role) || "landlord/overview";
      navigate(target);
    } catch (err) {
      setError(
        err.message ||
          "Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu tạm.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className={`auth-page ${isRegister || isTenantRegister ? "auth-page--register" : ""}`}
    >
      <div className="auth-visual">
        <div className="auth-visual-inner">
          <Brand />
          <div className="auth-message">
            <span className="eyebrow eyebrow--light">
              MỘT NƠI CHO MỌI CÔNG VIỆC
            </span>
            <h1>
              Quản lý phòng trọ
              <br />
              <em>nhẹ nhàng hơn mỗi ngày.</em>
            </h1>
            <p>
              Theo dõi phòng, người thuê, hợp đồng và dòng tiền trong một giao
              diện rõ ràng, dễ dùng.
            </p>
          </div>
          <span className="visual-foot">
            Đơn giản để bắt đầu. Thuận tiện để phát triển.
          </span>
        </div>
      </div>
      <main className="auth-main">
        <div className="auth-mobile-brand">
          <Brand />
        </div>

        {isForgotPassword ? (
          <div className="auth-card">
            <button
              className="text-back"
              type="button"
              onClick={() => {
                setError("");
                setForgotNotice("");
                setForgotChallenge(null);
                navigate("login");
              }}
            >
              ← Quay lại đăng nhập
            </button>
            <span className="eyebrow">KHÔI PHỤC TÀI KHOẢN</span>
            <h2>Quên mật khẩu</h2>
            {!forgotChallenge ? (
              <>
                <p className="auth-subtitle">
                  Nhập email đã đăng ký để nhận mã OTP 6 chữ số xác thực đặt lại
                  mật khẩu mới.
                </p>
                <form onSubmit={submitForgotPasswordRequest}>
                  <Field label="Email đăng ký" required>
                    <input
                      required
                      type="email"
                      autoComplete="email"
                      maxLength={256}
                      value={forgotForm.email}
                      onChange={(e) =>
                        setForgotForm((c) => ({ ...c, email: e.target.value }))
                      }
                      placeholder="ban@email.com"
                    />
                  </Field>
                  {error && (
                    <p className="form-error" role="alert">
                      {error}
                    </p>
                  )}
                  <button
                    className="button button--primary full-width auth-submit"
                    type="submit"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? "Đang gửi mã..." : "Gửi mã xác minh OTP"}
                  </button>
                </form>
              </>
            ) : (
              <>
                <p className="auth-subtitle auth-verification-instructions">
                  Nhập mã 6 chữ số đã gửi đến{" "}
                  <strong>{forgotChallenge.maskedEmail}</strong> và đặt mật khẩu
                  mới.
                </p>
                <form onSubmit={submitForgotPasswordReset}>
                  <Field label="Mã xác minh OTP" required>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{3}-[0-9]{3}"
                      title="Mã xác minh gồm 6 chữ số, ví dụ 333-333"
                      placeholder="000-000"
                      className="auth-verification-code"
                      value={
                        forgotForm.otpCode.length > 3
                          ? `${forgotForm.otpCode.slice(0, 3)}-${forgotForm.otpCode.slice(3)}`
                          : forgotForm.otpCode
                      }
                      onChange={(event) =>
                        setForgotForm((c) => ({
                          ...c,
                          otpCode: event.target.value
                            .replace(/[^0-9]/g, "")
                            .slice(0, 6),
                        }))
                      }
                      disabled={isSubmitting || forgotCodeExpired}
                      required
                    />
                  </Field>
                  <Field label="Mật khẩu mới" required>
                    <input
                      required
                      type="password"
                      minLength={6}
                      autoComplete="new-password"
                      value={forgotForm.newPassword}
                      onChange={(e) =>
                        setForgotForm((c) => ({
                          ...c,
                          newPassword: e.target.value,
                        }))
                      }
                      disabled={isSubmitting || forgotCodeExpired}
                      placeholder="Ít nhất 6 ký tự"
                    />
                  </Field>
                  <Field label="Xác nhận mật khẩu mới" required>
                    <input
                      required
                      type="password"
                      minLength={6}
                      autoComplete="new-password"
                      value={forgotForm.confirmPassword}
                      onChange={(e) =>
                        setForgotForm((c) => ({
                          ...c,
                          confirmPassword: e.target.value,
                        }))
                      }
                      disabled={isSubmitting || forgotCodeExpired}
                      placeholder="Nhập lại mật khẩu mới"
                    />
                  </Field>
                  {forgotNotice && <p role="status">{forgotNotice}</p>}
                  {forgotCodeExpired && (
                    <p role="status">Mã đã hết hạn. Vui lòng gửi lại mã.</p>
                  )}
                  {error && (
                    <p className="form-error" role="alert">
                      {error}
                    </p>
                  )}
                  <button
                    className="button button--primary full-width auth-submit"
                    type="submit"
                    disabled={isSubmitting || forgotCodeExpired}
                  >
                    {isSubmitting ? "Đang cập nhật..." : "Đặt lại mật khẩu"}
                  </button>
                </form>
                <div className="auth-register auth-verification-actions">
                  <button
                    type="button"
                    onClick={resendForgotPasswordCode}
                    disabled={isSubmitting || forgotSecondsUntilResend > 0}
                  >
                    {forgotSecondsUntilResend > 0
                      ? `Gửi lại mã (${forgotSecondsUntilResend}s)`
                      : "Gửi lại mã"}
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setForgotChallenge(null);
                      setForgotNotice("");
                      setError("");
                    }}
                  >
                    Đổi email
                  </button>
                </div>
              </>
            )}
          </div>
        ) : isChangePassword ? (
          <div className="auth-card">
            <span className="eyebrow">BẢO MẬT LẦN ĐĂNG NHẬP ĐẦU</span>
            <h2>Đổi mật khẩu tạm</h2>
            <p className="auth-subtitle">
              Tài khoản Quản lý khu trọ cần đổi sang mật khẩu tự chọn trước khi
              truy cập các chức năng nghiệp vụ.
            </p>
            <form onSubmit={submitChangePassword}>
              <Field label="Mật khẩu tạm hiện tại" required>
                <input
                  required
                  type="password"
                  autoComplete="current-password"
                  value={passwordForm.currentPassword}
                  onChange={(e) =>
                    setPasswordForm((c) => ({
                      ...c,
                      currentPassword: e.target.value,
                    }))
                  }
                  placeholder="Nhập mật khẩu tạm được chủ trọ cấp"
                />
              </Field>
              <Field label="Mật khẩu mới" required>
                <input
                  required
                  type="password"
                  minLength={6}
                  autoComplete="new-password"
                  value={passwordForm.newPassword}
                  onChange={(e) =>
                    setPasswordForm((c) => ({
                      ...c,
                      newPassword: e.target.value,
                    }))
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
                  value={passwordForm.confirmPassword}
                  onChange={(e) =>
                    setPasswordForm((c) => ({
                      ...c,
                      confirmPassword: e.target.value,
                    }))
                  }
                  placeholder="Nhập lại mật khẩu mới"
                />
              </Field>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button
                className="button button--primary full-width auth-submit"
                type="submit"
                disabled={isSubmitting}
              >
                {isSubmitting
                  ? "Đang cập nhật..."
                  : "Lưu mật khẩu mới và tiếp tục"}
              </button>
            </form>
            <p className="auth-register">
              <button
                type="button"
                onClick={() => {
                  signOut();
                  setError("");
                  navigate("login");
                }}
              >
                Đăng xuất và dùng tài khoản khác
              </button>
            </p>
          </div>
        ) : isVerifyEmail && verification ? (
          <div className="auth-card">
            <h2>Xác minh email</h2>
            <p className="auth-subtitle auth-verification-instructions">
              Nhập mã 6 chữ số đã gửi đến <strong>{verification.email}</strong>.
            </p>
            <form onSubmit={submitEmailVerification}>
              <Field label="Mã xác minh" required>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{3}-[0-9]{3}"
                  title="Mã xác minh gồm 6 chữ số, ví dụ 333-333"
                  placeholder="000-000"
                  className="auth-verification-code"
                  value={
                    emailCode.length > 3
                      ? `${emailCode.slice(0, 3)}-${emailCode.slice(3)}`
                      : emailCode
                  }
                  onChange={(event) =>
                    setEmailCode(
                      event.target.value.replace(/[^0-9]/g, "").slice(0, 6),
                    )
                  }
                  disabled={isSubmitting || codeExpired}
                  required
                />
              </Field>
              {verificationNotice && <p role="status">{verificationNotice}</p>}
              {codeExpired && (
                <p role="status">Mã đã hết hạn. Vui lòng gửi lại mã.</p>
              )}
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button
                className="button button--primary full-width auth-submit"
                type="submit"
                disabled={isSubmitting || codeExpired}
              >
                {isSubmitting ? "Đang xử lý..." : "Xác minh và tạo tài khoản"}
              </button>
            </form>
            <div className="auth-register auth-verification-actions">
              <button
                type="button"
                onClick={resendEmailCode}
                disabled={isSubmitting || secondsUntilResend > 0}
              >
                {secondsUntilResend > 0
                  ? `Gửi lại mã (${secondsUntilResend}s)`
                  : "Gửi lại mã"}
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  const registrationRoute =
                    verification.role === "Landlord"
                      ? "register"
                      : "tenant-register";
                  clearEmailVerification();
                  navigate(registrationRoute);
                }}
              >
                Sửa email
              </button>
            </div>
          </div>
        ) : isVerifyEmail ? (
          <div className="auth-card">
            <h2>Tiếp tục đăng ký</h2>
            <p className="auth-subtitle">
              Điền thông tin đăng ký để nhận mã xác minh email.
            </p>
            <Button className="full-width" onClick={() => navigate("login")}>
              Về trang đăng nhập
            </Button>
          </div>
        ) : isPending ? (
          <div className="auth-card pending-card">
            <span className="pending-symbol">
              <Icon name="clock" size={33} />
            </span>
            <span className="eyebrow">ĐĂNG KÝ THÀNH CÔNG</span>
            <h2>Hồ sơ đang chờ duyệt</h2>
            <p>
              Chào {registrationName || "bạn"}, email đăng ký chủ trọ đã được
              xác minh. Sau khi quản trị viên phê duyệt, bạn có thể đăng nhập để
              quản lý khu trọ.
            </p>
            <Button
              className="full-width"
              onClick={() => navigate("login")}
              icon="arrow"
            >
              Về trang đăng nhập
            </Button>
          </div>
        ) : isTenantRegister ? (
          <div className="auth-card auth-card--wide">
            <button
              className="text-back"
              type="button"
              onClick={() => {
                setError("");
                navigate("login");
              }}
            >
              ← Quay lại đăng nhập
            </button>
            <span className="eyebrow">DÀNH CHO NGƯỜI THUÊ</span>
            <h2>Tự đăng ký tài khoản người thuê</h2>
            <p className="auth-subtitle">
              Tạo tài khoản người thuê và xác minh email để đăng nhập.
            </p>
            <div className="notice" role="status">
              <Icon name="alert" size={18} />
              <span>
                Sau khi xác minh email, bạn có thể đăng nhập và nhận đề nghị hợp
                đồng. Thông tin SĐT và CCCD tự khai có trạng thái{" "}
                <strong>Chưa xác minh</strong>.
              </span>
            </div>
            <form
              onSubmit={(event) => submitRegistrationDetails(event, "Tenant")}
            >
              <div className="form-section-title">
                Thông tin định danh & liên hệ
              </div>
              <div className="form-grid">
                <Field label="Họ và tên" required>
                  <input
                    required
                    autoComplete="name"
                    value={tenantReg.fullName}
                    onChange={(e) => updateTenant("fullName", e.target.value)}
                    placeholder="Nguyễn Thị Bình"
                  />
                </Field>
                <Field label="Số điện thoại" required>
                  <input
                    required
                    inputMode="tel"
                    autoComplete="tel"
                    pattern="0[0-9]{9}"
                    maxLength={10}
                    value={tenantReg.phoneNumber}
                    onChange={(e) =>
                      updateTenant("phoneNumber", e.target.value)
                    }
                    placeholder="0912345678"
                  />
                </Field>
                <Field label="Số CCCD" required>
                  <input
                    required
                    inputMode="numeric"
                    pattern="[0-9]{12}"
                    maxLength={12}
                    title="CCCD gồm 12 chữ số"
                    value={tenantReg.citizenId}
                    onChange={(e) => updateTenant("citizenId", e.target.value)}
                    placeholder="12 chữ số"
                  />
                </Field>
                <Field label="Ngày sinh" required>
                  <input
                    required
                    type="date"
                    value={tenantReg.dateOfBirth}
                    onChange={(e) =>
                      updateTenant("dateOfBirth", e.target.value)
                    }
                  />
                </Field>
                <Field label="Giới tính">
                  <select
                    value={tenantReg.gender}
                    onChange={(e) => updateTenant("gender", e.target.value)}
                  >
                    <option value="">Chọn giới tính (không bắt buộc)</option>
                    <option value="Male">Nam</option>
                    <option value="Female">Nữ</option>
                    <option value="Other">Khác</option>
                  </select>
                </Field>
                <Field label="Email" required>
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    maxLength={256}
                    value={tenantReg.email}
                    onChange={(e) => updateTenant("email", e.target.value)}
                    placeholder="ban@email.com"
                  />
                </Field>
                <Field label="Địa chỉ thường trú" required wide>
                  <input
                    required
                    autoComplete="street-address"
                    value={tenantReg.address}
                    onChange={(e) => updateTenant("address", e.target.value)}
                    placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố"
                  />
                </Field>
              </div>

              <div className="form-section-title section-gap">
                Tài khoản đăng nhập
              </div>
              <div className="form-grid">
                <Field label="Tên đăng nhập (không bắt buộc)" wide>
                  <input
                    minLength={3}
                    maxLength={50}
                    autoComplete="username"
                    value={tenantReg.userName}
                    onChange={(e) => updateTenant("userName", e.target.value)}
                    placeholder="Để trống nếu muốn đăng nhập bằng SĐT"
                  />
                </Field>
                <Field label="Mật khẩu" required>
                  <input
                    required
                    type="password"
                    autoComplete="new-password"
                    minLength={6}
                    value={tenantReg.password}
                    onChange={(e) => updateTenant("password", e.target.value)}
                    placeholder="Ít nhất 6 ký tự"
                  />
                </Field>
                <Field label="Nhập lại mật khẩu" required>
                  <input
                    required
                    type="password"
                    autoComplete="new-password"
                    minLength={6}
                    value={tenantReg.confirmPassword}
                    onChange={(e) =>
                      updateTenant("confirmPassword", e.target.value)
                    }
                    placeholder="Nhập lại mật khẩu"
                  />
                </Field>
              </div>

              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button
                className="button button--primary full-width auth-submit"
                type="submit"
                disabled={isSubmitting}
              >
                {isSubmitting ? "Đang gửi mã..." : "Gửi mã xác minh"}
              </button>
            </form>
          </div>
        ) : isRegister ? (
          <div className="auth-card auth-card--wide">
            <button
              className="text-back"
              type="button"
              onClick={() => {
                setError("");
                navigate("login");
              }}
            >
              ← Quay lại đăng nhập
            </button>
            <span className="eyebrow">BẮT ĐẦU CÙNG NHÀ TRỌ XANH</span>
            <h2>Đăng ký chủ trọ</h2>
            <p className="auth-subtitle">
              Điền thông tin và xác minh email để gửi hồ sơ xét duyệt.
            </p>
            <form
              onSubmit={(event) => submitRegistrationDetails(event, "Landlord")}
            >
              <div className="form-section-title">Thông tin tài khoản</div>
              <div className="form-grid">
                <Field label="Tên đăng nhập" required>
                  <input
                    required
                    minLength="3"
                    maxLength="50"
                    autoComplete="username"
                    value={registration.userName}
                    onChange={(e) => updateLandlord("userName", e.target.value)}
                    placeholder="Ví dụ: nguyenvanan"
                  />
                </Field>
                <Field label="Email" required>
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    value={registration.email}
                    onChange={(e) => updateLandlord("email", e.target.value)}
                    placeholder="ban@email.com"
                  />
                </Field>
                <Field label="Mật khẩu" required>
                  <input
                    required
                    type="password"
                    minLength="6"
                    autoComplete="new-password"
                    value={registration.password}
                    onChange={(e) => updateLandlord("password", e.target.value)}
                    placeholder="Ít nhất 6 ký tự"
                  />
                </Field>
                <Field label="Xác nhận mật khẩu" required>
                  <input
                    required
                    type="password"
                    autoComplete="new-password"
                    value={registration.confirmPassword}
                    onChange={(e) =>
                      updateLandlord("confirmPassword", e.target.value)
                    }
                    placeholder="Nhập lại mật khẩu"
                  />
                </Field>
              </div>
              <div className="form-section-title section-gap">
                Thông tin cá nhân
              </div>
              <div className="form-grid">
                <Field label="Họ và tên" required>
                  <input
                    required
                    autoComplete="name"
                    value={registration.fullName}
                    onChange={(e) => updateLandlord("fullName", e.target.value)}
                    placeholder="Nguyễn Văn An"
                  />
                </Field>
                <Field label="Số điện thoại" required>
                  <input
                    required
                    inputMode="tel"
                    autoComplete="tel"
                    value={registration.phoneNumber}
                    onChange={(e) =>
                      updateLandlord("phoneNumber", e.target.value)
                    }
                    placeholder="09xx xxx xxx"
                  />
                </Field>
                <Field label="Số CCCD" required>
                  <input
                    required
                    inputMode="numeric"
                    pattern="[0-9]{12}"
                    title="CCCD gồm 12 chữ số"
                    value={registration.citizenId}
                    onChange={(e) =>
                      updateLandlord("citizenId", e.target.value)
                    }
                    placeholder="12 chữ số"
                  />
                </Field>
                <Field label="Ngày sinh" required>
                  <input
                    required
                    type="date"
                    value={registration.dateOfBirth}
                    onChange={(e) =>
                      updateLandlord("dateOfBirth", e.target.value)
                    }
                  />
                </Field>
                <Field label="Địa chỉ thường trú" required wide>
                  <input
                    required
                    autoComplete="street-address"
                    value={registration.address}
                    onChange={(e) => updateLandlord("address", e.target.value)}
                    placeholder="Số nhà, đường, phường, quận/huyện, tỉnh/thành"
                  />
                </Field>
              </div>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button
                className="button button--primary full-width auth-submit"
                type="submit"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  "Đang gửi mã..."
                ) : (
                  <>
                    Gửi mã xác minh <Icon name="arrow" size={17} />
                  </>
                )}
              </button>
              <p className="form-footnote">
                Hồ sơ cần xác minh email trước khi quản trị viên xét duyệt.
              </p>
            </form>
          </div>
        ) : (
          <div className="auth-card">
            <span className="eyebrow">CHÀO MỪNG TRỞ LẠI</span>
            <h2>Đăng nhập</h2>
            <p className="auth-subtitle">
              Dành cho Chủ trọ, Quản lý khu trọ, Người thuê và Quản trị viên.
            </p>
            {loginNotice && <p role="status">{loginNotice}</p>}
            <form onSubmit={submitLogin}>
              <Field label="Số điện thoại, tên đăng nhập hoặc email" required>
                <input
                  required
                  autoComplete="username"
                  value={login.identity}
                  onChange={(e) =>
                    setLogin({ ...login, identity: e.target.value })
                  }
                  placeholder="Nhập SĐT, tên đăng nhập hoặc email"
                />
              </Field>
              <Field label="Mật khẩu" required>
                <div className="password-field">
                  <input
                    required
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={login.password}
                    onChange={(e) =>
                      setLogin({ ...login, password: e.target.value })
                    }
                    placeholder="Nhập mật khẩu"
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  >
                    <Icon name={showPassword ? "eyeOff" : "eye"} size={19} />
                  </button>
                </div>
              </Field>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button
                className="button button--primary full-width auth-submit"
                type="submit"
                disabled={isSubmitting}
              >
                {isSubmitting ? "Đang đăng nhập..." : "Đăng nhập"}
              </button>
            </form>
            <p className="auth-register">
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setLoginNotice("");
                  setForgotNotice("");
                  setForgotChallenge(null);
                  navigate("forgot-password");
                }}
              >
                Quên mật khẩu?
              </button>
            </p>
            <p className="auth-register">
              Là người thuê?{" "}
              <button
                type="button"
                onClick={() => {
                  setError("");
                  navigate("tenant-register");
                }}
              >
                Tạo tài khoản người thuê
              </button>
            </p>
            <p className="auth-register">
              Chưa có tài khoản?{" "}
              <button
                type="button"
                onClick={() => {
                  setError("");
                  navigate("register");
                }}
              >
                Đăng ký làm chủ trọ
              </button>
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

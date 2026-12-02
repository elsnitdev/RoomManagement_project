using System.ComponentModel.DataAnnotations;

namespace RoomManagement.API.Contracts.Auth;

public sealed class ForgotPasswordRequest
{
    [Required(ErrorMessage = "Vui lòng nhập email đăng ký.")]
    [EmailAddress(ErrorMessage = "Email không đúng định dạng.")]
    [StringLength(256, ErrorMessage = "Email không được vượt quá 256 ký tự.")]
    public string Email { get; set; } = string.Empty;
}

public sealed class ResetPasswordWithOtpRequest
{
    [Required(ErrorMessage = "Vui lòng nhập email đăng ký.")]
    [EmailAddress(ErrorMessage = "Email không đúng định dạng.")]
    [StringLength(256, ErrorMessage = "Email không được vượt quá 256 ký tự.")]
    public string Email { get; set; } = string.Empty;

    [Required(ErrorMessage = "Thiếu phiên xác minh OTP.")]
    public Guid ChallengeId { get; set; }

    [Required(ErrorMessage = "Vui lòng nhập mã xác minh OTP.")]
    public string OtpCode { get; set; } = string.Empty;

    [Required(ErrorMessage = "Vui lòng nhập mật khẩu mới.")]
    [MinLength(6, ErrorMessage = "Mật khẩu mới phải có ít nhất 6 ký tự.")]
    public string NewPassword { get; set; } = string.Empty;

    [Required(ErrorMessage = "Vui lòng xác nhận mật khẩu mới.")]
    public string ConfirmPassword { get; set; } = string.Empty;
}

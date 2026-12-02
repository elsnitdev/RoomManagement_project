using System.ComponentModel.DataAnnotations;

namespace RoomManagement.API.Contracts.Auth;

public sealed class ChangePasswordRequest
{
    [Required(ErrorMessage = "Vui lòng nhập mật khẩu hiện tại.")]
    public string CurrentPassword { get; set; } = string.Empty;

    [Required(ErrorMessage = "Vui lòng nhập mật khẩu mới.")]
    [MinLength(6, ErrorMessage = "Mật khẩu mới phải có ít nhất 6 ký tự.")]
    public string NewPassword { get; set; } = string.Empty;

    [Required(ErrorMessage = "Vui lòng xác nhận mật khẩu mới.")]
    public string ConfirmPassword { get; set; } = string.Empty;

    /// <summary>Bắt buộc khi MustChangePassword = false; bỏ qua khi đổi mật khẩu tạm lần đầu.</summary>
    public Guid? ChallengeId { get; set; }

    /// <summary>Mã OTP 6 chữ số gửi qua email (bắt buộc khi MustChangePassword = false).</summary>
    public string? OtpCode { get; set; }
}

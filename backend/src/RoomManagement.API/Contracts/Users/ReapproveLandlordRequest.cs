using System.ComponentModel.DataAnnotations;

namespace RoomManagement.API.Contracts.Users;

/// <summary>
/// Yêu cầu Admin gửi lên khi chủ động cấp phép lại quyền chủ trọ cho tài khoản đã bị từ chối.
/// </summary>
public sealed class ReapproveLandlordRequest
{
    /// <summary>Lý do cấp phép lại (bắt buộc, tối đa 500 ký tự).</summary>
    [Required(ErrorMessage = "Vui lòng nhập lý do cấp phép lại.")]
    [StringLength(500, ErrorMessage = "Lý do cấp phép lại không được vượt quá 500 ký tự.")]
    public string Reason { get; init; } = string.Empty;
}

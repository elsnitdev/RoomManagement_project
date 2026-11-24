using RoomManagement.Domain.Constants;

namespace RoomManagement.Domain.Entities;

public sealed class AppUser
{
    public string Id { get; set; } = null!;
    public string UserName { get; set; } = null!;
    public string NormalizedUserName { get; set; } = null!;
    public string? Email { get; set; }
    public string? NormalizedEmail { get; set; }
    public bool RequiresEmailVerification { get; set; }
    public DateTime? EmailVerifiedAt { get; set; }
    public string? EmailOtpHash { get; set; }
    public DateTime? EmailOtpIssuedAt { get; set; }
    public int EmailOtpAttempts { get; set; }
    public string PasswordHash { get; set; } = null!;
    public string Role { get; set; } = null!;
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }

    /// <summary>ID của Chủ trọ sở hữu tài khoản Manager (null nếu không phải Manager).</summary>
    public string? LandlordUserId { get; set; }

    /// <summary>Bắt buộc đổi mật khẩu tạm ở lần đăng nhập đầu trước khi dùng API nghiệp vụ.</summary>
    public bool MustChangePassword { get; set; }

    /// <summary>Thời điểm tài khoản bị xóa mềm (null nếu chưa xóa).</summary>
    public DateTime? DeletedAt { get; set; }

    // ---------------------------------------------------------------------
    // THÔNG TIN CÁ NHÂN (PROFILE)
    // Tất cả đều cho phép null vì tài khoản do Admin tạo hộ ban đầu chưa có các
    // thông tin này. Người dùng sẽ bị yêu cầu điền bổ sung ở lần đăng nhập đầu.
    // ---------------------------------------------------------------------

    /// <summary>Họ và tên đầy đủ.</summary>
    public string? FullName { get; set; }

    /// <summary>Số điện thoại liên hệ.</summary>
    public string? PhoneNumber { get; set; }
    public string? LandlordCode { get; set; }

    /// <summary>Số Căn cước công dân (duy nhất trong hệ thống).</summary>
    public string? CitizenId { get; set; }

    /// <summary>Ngày sinh.</summary>
    public DateOnly? DateOfBirth { get; set; }

    /// <summary>Địa chỉ thường trú.</summary>
    public string? Address { get; set; }

    // ---------------------------------------------------------------------
    // THÔNG TIN XÉT DUYỆT
    // ---------------------------------------------------------------------

    /// <summary>
    /// Trạng thái duyệt (xem <see cref="ApprovalStatuses"/>).
    /// Mặc định là Approved để tài khoản do Admin tạo dùng được ngay;
    /// chỉ luồng chủ trọ tự đăng ký mới gán Pending.
    /// </summary>
    public string ApprovalStatus { get; set; } = ApprovalStatuses.Approved;

    /// <summary>Lý do Admin từ chối (chỉ có giá trị khi bị từ chối).</summary>
    public string? RejectionReason { get; set; }

    /// <summary>Thời điểm Admin duyệt hoặc từ chối (giờ UTC).</summary>
    public DateTime? ReviewedAt { get; set; }

    /// <summary>Trạng thái xác minh danh tính SĐT/CCCD (mặc định Unverified với người thuê tự khai).</summary>
    public string IdentityVerificationStatus { get; set; } = IdentityVerificationStatuses.Unverified;

    /// <summary>Thời điểm hoàn tất xác minh danh tính (null nếu chưa xác minh).</summary>
    public DateTime? IdentityVerifiedAt { get; set; }
    public byte[] ReviewVersion { get; set; } = [];
}

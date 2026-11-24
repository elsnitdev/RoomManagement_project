using Microsoft.AspNetCore.Identity;
using RoomManagement.Business.Exceptions;
using RoomManagement.Business.Interfaces;
using RoomManagement.Domain;
using RoomManagement.Domain.Constants;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Business.Services;

public sealed class RegistrationEmailVerificationService(
    IUserStore users, IPasswordHasher<AppUser> hasher, IEmailOtpSender sender, TimeProvider clock)
{
    private const int MaxAttempts = 5;

    public async Task<bool> ResendAsync(string email, string password, CancellationToken ct)
    {
        var user = await GetPendingUserAsync(email, password, ct);
        return await IssueCodeAsync(user, ct);
    }

    public async Task<string> VerifyAsync(string email, string password, string code, CancellationToken ct)
    {
        var user = await GetPendingUserAsync(email, password, ct);
        var now = clock.GetUtcNow().UtcDateTime;
        if (user.EmailOtpHash is null || user.EmailOtpIssuedAt is not { } issuedAt ||
            issuedAt + RegistrationEmailOtpPolicy.Lifetime <= now || user.EmailOtpAttempts >= MaxAttempts)
            throw new AppValidationException("Mã xác minh đã hết hạn hoặc hết lượt thử. Vui lòng yêu cầu mã mới.", "EMAIL_OTP_EXPIRED");

        var valid = hasher.VerifyHashedPassword(user, user.EmailOtpHash, code) != PasswordVerificationResult.Failed;
        if (valid)
        {
            user.EmailVerifiedAt = now;
            user.EmailOtpHash = null;
            user.EmailOtpIssuedAt = null;
            user.EmailOtpAttempts = 0;
            if (user.Role == UserRoles.Tenant)
            {
                user.ApprovalStatus = ApprovalStatuses.Approved;
                user.IsActive = true;
            }
        }
        else
        {
            user.EmailOtpAttempts++;
        }

        await SaveAsync(ct);
        if (!valid)
            throw new AppValidationException("Mã xác minh không đúng.", "EMAIL_OTP_INVALID");
        return user.Role;
    }

    private async Task<bool> IssueCodeAsync(AppUser user, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        if (user.EmailOtpIssuedAt is { } issuedAt && issuedAt + RegistrationEmailOtpPolicy.ResendDelay > now)
            throw RegistrationEmailOtpPolicy.Cooldown();

        var code = RegistrationEmailOtpPolicy.GenerateCode(user, user.EmailOtpHash, hasher);
        user.EmailOtpHash = hasher.HashPassword(user, code);
        user.EmailOtpIssuedAt = now;
        user.EmailOtpAttempts = 0;
        await SaveAsync(ct);
        return await sender.SendAsync(user.Email!, code, RegistrationEmailOtpPolicy.Lifetime, ct);
    }

    private async Task<AppUser> GetPendingUserAsync(string email, string password, CancellationToken ct)
    {
        var user = await users.FindByNormalizedEmailAsync(email.Trim().ToUpperInvariant(), ct);
        if (!CanVerify(user) ||
            hasher.VerifyHashedPassword(user!, user!.PasswordHash, password) == PasswordVerificationResult.Failed)
            throw new AppValidationException("Thông tin đăng ký không hợp lệ hoặc hồ sơ không còn chờ xác minh email.", "EMAIL_VERIFICATION_UNAVAILABLE");
        return user!;
    }

    private static bool CanVerify(AppUser? user) =>
        user is { Role: UserRoles.Landlord or UserRoles.Tenant, ApprovalStatus: ApprovalStatuses.Pending, DeletedAt: null,
            RequiresEmailVerification: true, EmailVerifiedAt: null, Email: not null };

    private async Task SaveAsync(CancellationToken ct)
    {
        if (!await users.TrySaveEmailVerificationAsync(ct))
            throw new AppConflictException("Hồ sơ vừa thay đổi. Vui lòng thử lại.", "EMAIL_VERIFICATION_CHANGED");
    }
}
